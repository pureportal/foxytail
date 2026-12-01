use crate::{AppState, jobs, media::file_revision};
use anyhow::{Context, Result, ensure};
use serde_json::{Value, json};
use sha2::{Digest, Sha256};
use sqlx::{FromRow, PgConnection};
use std::{
    collections::HashMap,
    path::{Path, PathBuf},
};
use tokio::io::AsyncReadExt;
use uuid::Uuid;

pub(crate) const MAX_BYTES: u64 = 8 * 1024 * 1024;

pub(crate) mod webvtt;

#[derive(FromRow)]
pub(crate) struct Record {
    pub id: Uuid,
    pub file_id: Uuid,
    pub path: String,
    pub size: i64,
    pub file_revision: String,
    pub fingerprint: String,
    pub codec: String,
    pub metadata: Value,
}

pub(crate) struct Scanned {
    path: String,
    size: i64,
    file_revision: String,
    fingerprint: String,
    codec: &'static str,
    metadata: Value,
}

pub(crate) fn codec(path: &Path) -> Option<&'static str> {
    match path.extension()?.to_str()?.to_ascii_lowercase().as_str() {
        "srt" => Some("subrip"),
        "vtt" => Some("webvtt"),
        "ass" => Some("ass"),
        "ssa" => Some("ssa"),
        _ => None,
    }
}

pub(crate) fn group(media: &[PathBuf], captions: Vec<PathBuf>) -> HashMap<PathBuf, Vec<PathBuf>> {
    let mut names: HashMap<(PathBuf, String), Vec<PathBuf>> = HashMap::new();
    for path in media {
        if let (Some(parent), Some(stem)) =
            (path.parent(), path.file_stem().and_then(|v| v.to_str()))
        {
            names
                .entry((parent.into(), stem.into()))
                .or_default()
                .push(path.clone());
        }
    }
    let mut result: HashMap<PathBuf, Vec<PathBuf>> = HashMap::new();
    for path in captions {
        let Some(parent) = path.parent() else {
            continue;
        };
        let Some(mut stem) = path.file_stem().and_then(|v| v.to_str()) else {
            continue;
        };
        loop {
            if let Some(files) = names.get(&(parent.into(), stem.into())) {
                for file in files {
                    result.entry(file.clone()).or_default().push(path.clone());
                }
                break;
            }
            let Some((prefix, _)) = stem.rsplit_once('.') else {
                break;
            };
            stem = prefix;
        }
    }
    for paths in result.values_mut() {
        paths.sort();
    }
    result
}

async fn digest(path: &Path) -> Result<(String, Vec<u8>)> {
    let mut bytes = Vec::new();
    let (file, snapshot) = file_revision::open(path).await?;
    let mut limited = file.take(MAX_BYTES + 1);
    limited.read_to_end(&mut bytes).await?;
    ensure!(
        !bytes.is_empty() && bytes.len() as u64 <= MAX_BYTES,
        "Subtitle size exceeds limit"
    );
    ensure!(
        file_revision::from_file(&limited.into_inner()).await? == snapshot,
        "Subtitle changed during read"
    );
    Ok((hex::encode(Sha256::digest(&bytes)), bytes))
}

fn styled_events(bytes: &[u8]) -> bool {
    std::str::from_utf8(bytes).is_ok_and(|text| {
        let text = text.to_ascii_lowercase();
        text.contains("[events]") && text.contains("dialogue:")
    })
}

pub(crate) async fn import_fingerprint(
    state: &AppState,
    path: &Path,
    caption_codec: &str,
) -> Result<String> {
    let (hash, bytes) = digest(path).await?;
    std::str::from_utf8(&bytes)?;
    match caption_codec {
        "webvtt" => {
            let parsed = webvtt::shift(&bytes, 0)?;
            ensure!(
                parsed.windows(3).any(|value| value == b"-->"),
                "Empty subtitle"
            );
        }
        "subrip" => {
            let probe = jobs::probe(state, path).await?;
            let streams = probe["streams"].as_array().context("Invalid subtitle")?;
            ensure!(
                streams.len() == 1
                    && streams[0]["codec_type"] == "subtitle"
                    && streams[0]["codec_name"] == "subrip",
                "Invalid SubRip subtitle"
            );
        }
        "ass" | "ssa" => {
            ensure!(styled_events(&bytes), "Invalid styled subtitle");
            let probe = jobs::probe(state, path).await?;
            let streams = probe["streams"].as_array().context("Invalid subtitle")?;
            ensure!(
                streams.len() == 1
                    && streams[0]["codec_type"] == "subtitle"
                    && matches!(streams[0]["codec_name"].as_str(), Some("ass" | "ssa")),
                "Invalid styled subtitle"
            );
        }
        _ => anyhow::bail!("Unsupported imported subtitle"),
    }
    ensure!(
        jobs::fingerprint(path).await? == hash,
        "Subtitle changed during inspection"
    );
    Ok(hash)
}

pub(crate) async fn inspect(
    state: &AppState,
    file: Uuid,
    root: &Path,
    media: &Path,
    paths: &[PathBuf],
) -> Result<Vec<Scanned>> {
    if paths.len() > 32 {
        tracing::warn!(
            error_code = "subtitle_limit_exceeded",
            "Subtitles excluded from scan"
        );
        return Ok(Vec::new());
    }
    if paths.is_empty() {
        return Ok(Vec::new());
    }
    let existing: Vec<Record> = sqlx::query_as("SELECT id,file_id,path,size,file_revision,fingerprint,codec,metadata FROM media_subtitles WHERE file_id=$1 AND available")
        .bind(file).fetch_all(&state.db).await?;
    let existing: HashMap<String, Record> = existing
        .into_iter()
        .map(|row| (row.path.clone(), row))
        .collect();
    let stem = media
        .file_stem()
        .and_then(|s| s.to_str())
        .context("Invalid media filename")?;
    let mut result = Vec::new();
    for path in paths {
        match read_caption(root, path, stem, &existing).await {
            Ok(caption) => result.push(caption),
            Err(_) => tracing::warn!(
                error_code = "invalid_subtitle_file",
                "Subtitle excluded from scan"
            ),
        }
    }
    Ok(result)
}

async fn read_caption(
    root: &Path,
    path: &Path,
    stem: &str,
    existing: &HashMap<String, Record>,
) -> Result<Scanned> {
    let path = jobs::safe_path(root, path).await?;
    let snapshot = file_revision::capture(&path).await?;
    ensure!(
        snapshot.size > 0 && snapshot.size <= MAX_BYTES as i64,
        "Invalid subtitle size"
    );
    let size = snapshot.size;
    let path_text = path.to_str().context("Invalid subtitle path")?.to_owned();
    let caption_codec = codec(&path).unwrap();
    let (fingerprint, selectable) = if let Some(old) = existing
        .get(&path_text)
        .filter(|old| old.size == size && old.file_revision == snapshot.revision)
    {
        (old.fingerprint.clone(), old.metadata["selectable"] == true)
    } else {
        let (hash, bytes) = digest(&path).await?;
        ensure!(bytes.len() as i64 == size, "Subtitle changed during scan");
        let selectable = match caption_codec {
            "webvtt" => webvtt::shift(&bytes, 0).is_ok(),
            "subrip" => std::str::from_utf8(&bytes).is_ok(),
            "ass" | "ssa" => styled_events(&bytes),
            _ => false,
        };
        (hash, selectable)
    };
    let filename = path
        .file_name()
        .and_then(|s| s.to_str())
        .context("Invalid subtitle filename")?;
    let suffix = path
        .file_stem()
        .and_then(|s| s.to_str())
        .unwrap()
        .strip_prefix(stem)
        .unwrap()
        .trim_start_matches('.');
    ensure!(
        file_revision::capture(&path).await? == snapshot,
        "Subtitle changed during scan"
    );
    Ok(Scanned {
        path: path_text,
        size,
        file_revision: snapshot.revision,
        fingerprint,
        codec: caption_codec,
        metadata: caption_metadata(filename, suffix, selectable),
    })
}

fn caption_metadata(filename: &str, suffix: &str, selectable: bool) -> Value {
    let parts: Vec<_> = suffix.split('.').filter(|part| !part.is_empty()).collect();
    let language = parts
        .first()
        .filter(|value| !value.eq_ignore_ascii_case("sdh") && value.len() <= 32)
        .and_then(|value| crate::languages::language_tag(value))
        .or_else(|| {
            parts
                .iter()
                .find_map(|part| crate::languages::named_language(part))
                .map(str::to_owned)
        });
    let flag = |value: &str| parts.iter().any(|part| part.eq_ignore_ascii_case(value));
    let forced = ["forced", "erzwungen", "foreign", "signs"]
        .into_iter()
        .any(flag);
    let hearing_impaired = flag("sdh")
        || flag("cc")
        || parts
            .iter()
            .skip(1)
            .any(|part| part.eq_ignore_ascii_case("hi"));
    json!({"title":filename,"language":language,"default":flag("default"),"forced":forced,"hearing_impaired":hearing_impaired,"selectable":selectable})
}

pub(crate) async fn persist(
    connection: &mut PgConnection,
    file: Uuid,
    subtitles: Vec<Scanned>,
) -> Result<()> {
    let paths: Vec<_> = subtitles.iter().map(|row| row.path.clone()).collect();
    for row in subtitles {
        sqlx::query("INSERT INTO media_subtitles(id,file_id,path,size,file_revision,fingerprint,codec,metadata) VALUES($1,$2,$3,$4,$5,$6,$7,$8) ON CONFLICT(file_id,path) DO UPDATE SET size=$4,file_revision=$5,fingerprint=$6,codec=$7,metadata=$8,available=true")
            .bind(Uuid::new_v4()).bind(file).bind(row.path).bind(row.size).bind(row.file_revision).bind(row.fingerprint).bind(row.codec).bind(row.metadata).execute(&mut *connection).await?;
    }
    sqlx::query("UPDATE media_subtitles SET available=false WHERE file_id=$1 AND available AND NOT(path=ANY($2))").bind(file).bind(paths).execute(connection).await?;
    Ok(())
}

pub(crate) async fn selected(
    state: &AppState,
    file: Uuid,
    subtitle: Uuid,
) -> Result<Option<Record>, sqlx::Error> {
    sqlx::query_as("SELECT id,file_id,path,size,file_revision,fingerprint,codec,metadata FROM media_subtitles WHERE id=$1 AND file_id=$2 AND available").bind(subtitle).bind(file).fetch_optional(&state.db).await
}

pub(crate) async fn validate(record: &Record, media: &Path) -> Result<PathBuf> {
    let parent = media.parent().context("Invalid media parent")?;
    let path = jobs::safe_path(parent, Path::new(&record.path)).await?;
    ensure!(
        path.parent() == Some(parent),
        "Subtitle outside source directory"
    );
    let (file, snapshot) = file_revision::open(&path).await?;
    ensure!(snapshot.size == record.size, "Subtitle changed");
    let mut file = file.take(MAX_BYTES + 1);
    let mut hash = Sha256::new();
    let mut length = 0;
    let mut buffer = vec![0_u8; 16 * 1024];
    loop {
        let count = file.read(&mut buffer).await?;
        if count == 0 {
            break;
        }
        hash.update(&buffer[..count]);
        length += count as u64;
    }
    ensure!(
        hex::encode(hash.finalize()) == record.fingerprint && length == record.size as u64,
        "Subtitle changed"
    );
    ensure!(
        file_revision::from_file(&file.into_inner()).await? == snapshot,
        "Subtitle changed"
    );
    Ok(path)
}

pub(crate) async fn session_source(
    state: &AppState,
    id: Uuid,
    file: Uuid,
    media: &Path,
) -> Result<Option<PathBuf>> {
    let selection: Option<(Uuid,String)> = sqlx::query_as("SELECT subtitle_file_id,subtitle_fingerprint FROM playback_sessions WHERE id=$1 AND subtitle_file_id IS NOT NULL").bind(id).fetch_optional(&state.db).await?;
    let Some((subtitle, hash)) = selection else {
        return Ok(None);
    };
    let row = selected(state, file, subtitle)
        .await?
        .context("Subtitle unavailable")?;
    ensure!(row.fingerprint == hash, "Subtitle changed");
    Ok(Some(validate(&row, media).await?))
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn caption_names_describe_language_and_role() {
        let described = |suffix: &str| caption_metadata("Film.srt", suffix, true);
        let forced = described("en.forced");
        assert_eq!(forced["language"], "en");
        assert_eq!(forced["forced"], true);
        let german = described("German.SDH");
        assert_eq!(german["language"], "de");
        assert_eq!(german["hearing_impaired"], true);
        assert_eq!(described("Deutsch.Erzwungen")["forced"], true);
        assert_eq!(described("ger")["language"], "de");
        assert_eq!(described("sdh")["language"], Value::Null);
        assert_eq!(described("Part")["language"], Value::Null);
        assert_eq!(described("en.hi")["hearing_impaired"], true);
    }

    #[test]
    fn sidecars_bind_to_the_longest_known_stem_and_all_file_versions() {
        let media = vec![
            "movies/Film.mp4".into(),
            "movies/Film.mkv".into(),
            "movies/Film.Part.mp4".into(),
        ];
        let grouped = group(
            &media,
            vec![
                "movies/Film.en.forced.srt".into(),
                "movies/Film.Part.sdh.vtt".into(),
                "other/Film.srt".into(),
                "movies/Another.srt".into(),
            ],
        );
        assert_eq!(
            grouped[&media[0]],
            vec![PathBuf::from("movies/Film.en.forced.srt")]
        );
        assert_eq!(grouped[&media[0]], grouped[&media[1]]);
        assert_eq!(
            grouped[&media[2]],
            vec![PathBuf::from("movies/Film.Part.sdh.vtt")]
        );
        assert_eq!(grouped.len(), 3);
    }
}
