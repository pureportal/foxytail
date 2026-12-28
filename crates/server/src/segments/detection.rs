use super::{
    fingerprint::{self, FRAMES_PER_SECOND, Frame, SAMPLE_RATE},
    matching::{self, Excerpt, REQUIRED_AGREEMENT},
};
use crate::{AppState, error::ApiResult};
use anyhow::{Context, Result, ensure};
use serde_json::json;
use std::{collections::HashSet, ops::Range, path::Path, process::Stdio, time::Duration};
use uuid::Uuid;

const JOB: &str = "segment_detection";
const NEW_FILES: usize = 8;
const COMPARED_FILES: usize = 4;
const DECODE_TIMEOUT: Duration = Duration::from_secs(900);
const PENDING: &str =
    "(s.file_id IS NULL OR s.fingerprint<>f.fingerprint OR COALESCE(s.retry_at<now(),false))";

struct Part {
    share: f64,
    seconds: f64,
    lengths: Range<f64>,
}

const OPENING: Part = Part {
    share: 0.4,
    seconds: 600.,
    lengths: 10.0..150.0,
};
const CLOSING: Part = Part {
    share: 0.3,
    seconds: 450.,
    lengths: 15.0..420.0,
};

impl Part {
    fn searched(&self, duration: f64) -> f64 {
        (duration * self.share).min(self.seconds)
    }

    fn recurring(&self, excerpts: &[Excerpt]) -> Vec<Option<Range<f64>>> {
        let frames = |seconds: f64| (seconds * FRAMES_PER_SECOND) as usize;
        let lengths = frames(self.lengths.start)..frames(self.lengths.end);
        matching::recurring_parts(excerpts, &lengths)
            .into_iter()
            .map(|range| {
                range.map(|range| {
                    range.start as f64 / FRAMES_PER_SECOND..range.end as f64 / FRAMES_PER_SECOND
                })
            })
            .collect()
    }
}

#[derive(Clone, sqlx::FromRow)]
struct EpisodeFile {
    id: Uuid,
    item_id: Uuid,
    path: String,
    fingerprint: String,
    duration: Option<String>,
    pending: bool,
}

impl EpisodeFile {
    fn duration(&self) -> Option<f64> {
        self.duration
            .as_deref()?
            .parse()
            .ok()
            .filter(|duration: &f64| duration.is_finite() && *duration > 0.)
    }
}

struct Decoded {
    file: EpisodeFile,
    opening: Excerpt,
    closing: Excerpt,
    closing_start: f64,
}

pub(crate) async fn schedule(state: &AppState) -> ApiResult<()> {
    crate::jobs::enqueue(state, JOB, json!({}), JOB.into()).await?;
    Ok(())
}

pub(crate) async fn step(state: &AppState) -> Result<Option<Duration>> {
    let Some(files) = next_season(state).await? else {
        return Ok(None);
    };
    let group = comparison_group(files);
    let episodes: HashSet<Uuid> = group.iter().map(|file| file.item_id).collect();
    if episodes.len() <= REQUIRED_AGREEMENT {
        for file in &group {
            save(state, file, None, None).await?;
        }
        return Ok(Some(Duration::ZERO));
    }
    let mut decoded = Vec::with_capacity(group.len());
    for file in group {
        match decode(state, &file).await {
            Ok(excerpts) => decoded.push(excerpts),
            Err(error) => {
                tracing::warn!(error_code = "segment_audio_unavailable", file_id = %file.id, cause = %error, "Episode audio could not be compared");
                postpone(state, &file).await?;
            }
        }
    }
    let results = tokio::task::spawn_blocking(move || compare(decoded)).await?;
    for (file, intro, credits) in results {
        save(state, &file, intro, credits).await?;
    }
    Ok(Some(Duration::from_secs(1)))
}

async fn next_season(state: &AppState) -> Result<Option<Vec<EpisodeFile>>> {
    let season = format!(
        "SELECT e.series_id,e.season_id FROM tv_episodes e JOIN tv_episode_items ei ON ei.episode_id=e.id JOIN items i ON i.id=ei.item_id JOIN media_files f ON f.item_id=i.id AND f.available LEFT JOIN media_segments s ON s.file_id=f.id LEFT JOIN (SELECT we.series_id,max(p.updated_at) AS watched_at FROM progress p JOIN tv_episode_items wi ON wi.item_id=p.item_id JOIN tv_episodes we ON we.id=wi.episode_id GROUP BY we.series_id) recent ON recent.series_id=e.series_id WHERE {PENDING} GROUP BY e.series_id,e.season_id ORDER BY max(recent.watched_at) DESC NULLS LAST,max(i.created_at) DESC,e.series_id,e.season_id LIMIT 1"
    );
    let season: Option<(Uuid, Option<Uuid>)> = sqlx::query_as(sqlx::AssertSqlSafe(season))
        .fetch_optional(&state.db)
        .await?;
    let Some((series_id, season_id)) = season else {
        return Ok(None);
    };
    let files = format!(
        "SELECT f.id,f.item_id,f.path,f.fingerprint,f.probe->'format'->>'duration' AS duration,{PENDING} AS pending FROM (SELECT ei.item_id,min(COALESCE(e.number,e.absolute_number)) AS position FROM tv_episodes e JOIN tv_episode_items ei ON ei.episode_id=e.id WHERE e.series_id=$1 AND e.season_id IS NOT DISTINCT FROM $2 GROUP BY ei.item_id) episode JOIN media_files f ON f.item_id=episode.item_id AND f.available LEFT JOIN media_segments s ON s.file_id=f.id ORDER BY episode.position,f.id"
    );
    let files = sqlx::query_as(sqlx::AssertSqlSafe(files))
        .bind(series_id)
        .bind(season_id)
        .fetch_all(&state.db)
        .await?;
    Ok(Some(files))
}

fn comparison_group(files: Vec<EpisodeFile>) -> Vec<EpisodeFile> {
    let first = files.iter().position(|file| file.pending).unwrap_or(0);
    let (new, mut known): (Vec<_>, Vec<_>) = files
        .into_iter()
        .enumerate()
        .partition(|(_, file)| file.pending);
    known.sort_by_key(|(position, _)| position.abs_diff(first));
    let mut group: Vec<_> = new.into_iter().take(NEW_FILES).collect();
    let missing = COMPARED_FILES.saturating_sub(group.len());
    group.extend(known.into_iter().take(missing));
    group.into_iter().map(|(_, file)| file).collect()
}

async fn decode(state: &AppState, file: &EpisodeFile) -> Result<Decoded> {
    let duration = file.duration().context("Unknown duration")?;
    let path = crate::catalog::roots::resolve_library(&state.config, Path::new(&file.path)).await?;
    let closing = CLOSING.searched(duration);
    let closing_start = duration - closing;
    let excerpt = |frames| Excerpt {
        item: file.item_id,
        frames,
    };
    Ok(Decoded {
        opening: excerpt(audio(state, &path, 0., OPENING.searched(duration)).await?),
        closing: excerpt(audio(state, &path, closing_start, closing).await?),
        closing_start,
        file: file.clone(),
    })
}

async fn audio(state: &AppState, path: &Path, start: f64, seconds: f64) -> Result<Vec<Frame>> {
    let output = tokio::time::timeout(
        DECODE_TIMEOUT,
        tokio::process::Command::new(&state.config.ffmpeg)
            .kill_on_drop(true)
            .args(["-hide_banner", "-loglevel", "error", "-nostdin"])
            .args(["-threads", "1"])
            .args(crate::media::input::ARGUMENTS)
            .args(["-ss", &format!("{start:.3}")])
            .args(["-t", &format!("{seconds:.3}")])
            .arg("-i")
            .arg(path)
            .args(["-map", "0:a:0", "-ac", "1"])
            .args(["-ar", &SAMPLE_RATE.to_string()])
            .args(["-f", "s16le", "pipe:1"])
            .stdin(Stdio::null())
            .output(),
    )
    .await??;
    ensure!(output.status.success(), "Audio could not be decoded");
    let frames = tokio::task::spawn_blocking(move || {
        let samples: Vec<i16> = output
            .stdout
            .as_chunks::<2>()
            .0
            .iter()
            .map(|pair| i16::from_le_bytes(*pair))
            .collect();
        fingerprint::frames(&samples)
    })
    .await?;
    Ok(frames)
}

type Found = (EpisodeFile, Option<Range<f64>>, Option<Range<f64>>);

fn compare(decoded: Vec<Decoded>) -> Vec<Found> {
    let mut files = Vec::with_capacity(decoded.len());
    let mut openings = Vec::with_capacity(decoded.len());
    let mut closings = Vec::with_capacity(decoded.len());
    for episode in decoded {
        files.push((episode.file, episode.closing_start));
        openings.push(episode.opening);
        closings.push(episode.closing);
    }
    files
        .into_iter()
        .zip(OPENING.recurring(&openings))
        .zip(CLOSING.recurring(&closings))
        .map(|(((file, offset), intro), credits)| {
            let credits = credits.map(|range| offset + range.start..offset + range.end);
            (file, intro, credits)
        })
        .collect()
}

async fn save(
    state: &AppState,
    file: &EpisodeFile,
    intro: Option<Range<f64>>,
    credits: Option<Range<f64>>,
) -> Result<()> {
    let intro = intro.map(|range| (range.start, range.end)).unzip();
    let credits = credits.map(|range| (range.start, range.end)).unzip();
    sqlx::query("INSERT INTO media_segments AS s(file_id,fingerprint,intro_start,intro_end,credits_start,credits_end) SELECT id,$2,$3,$4,$5,$6 FROM media_files WHERE id=$1 ON CONFLICT(file_id) DO UPDATE SET fingerprint=$2,intro_start=CASE WHEN $7 THEN $3 ELSE COALESCE(s.intro_start,$3) END,intro_end=CASE WHEN $7 THEN $4 ELSE COALESCE(s.intro_end,$4) END,credits_start=CASE WHEN $7 THEN $5 ELSE COALESCE(s.credits_start,$5) END,credits_end=CASE WHEN $7 THEN $6 ELSE COALESCE(s.credits_end,$6) END,corrected=false,retry_at=NULL WHERE NOT s.corrected OR s.fingerprint<>$2")
        .bind(file.id)
        .bind(&file.fingerprint)
        .bind(intro.0)
        .bind(intro.1)
        .bind(credits.0)
        .bind(credits.1)
        .bind(file.pending)
        .execute(&state.db)
        .await?;
    Ok(())
}

async fn postpone(state: &AppState, file: &EpisodeFile) -> Result<()> {
    if !file.pending {
        return Ok(());
    }
    sqlx::query("INSERT INTO media_segments AS s(file_id,fingerprint,retry_at) SELECT id,$2,now()+interval '1 day' FROM media_files WHERE id=$1 ON CONFLICT(file_id) DO UPDATE SET fingerprint=$2,intro_start=NULL,intro_end=NULL,credits_start=NULL,credits_end=NULL,corrected=false,retry_at=now()+interval '1 day' WHERE NOT s.corrected OR s.fingerprint<>$2")
        .bind(file.id)
        .bind(&file.fingerprint)
        .execute(&state.db)
        .await?;
    Ok(())
}
