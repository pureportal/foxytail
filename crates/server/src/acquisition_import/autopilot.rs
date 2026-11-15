use super::{
    claims::FileClaims,
    identity::{ImportChoice, ImportConfirmation},
    review::manifest_hash,
};
use crate::{
    AppState, ai,
    catalog::sections::{self, Section},
    metadata::providers::Patch,
    requests::scope::RequestScope,
    security,
    wanted::models::ReleasePreferences,
};
use anyhow::Result;
use serde::Deserialize;
use serde_json::{Value, json};
use std::time::Duration;
use uuid::Uuid;

const INSTRUCTIONS: &str = "You check downloads for a self-hosted movie library before they are added to it. Decide two things. First, whether the downloaded files contain the requested movie. The library section tells you what kind of movie was requested (for example an anime movie rather than a live-action film with the same name). File names often use translated, abbreviated or differently written titles (for example Alien³ and Alien 3), and a longer or shorter runtime can be another cut of the same movie. Fake uploads exist: files named after a movie that is not out on digital or disc yet, or whose embedded title, runtime or name points to another movie, are not the requested movie. When the names alone leave doubt or the movie is recent, look up its release status, other titles, cuts and runtimes on the web. Answer \"different\" only when the files clearly hold another movie, a fake, a sample, a trailer or unrelated content. Answer \"unsure\" when the evidence is not enough. Choose the file that holds the movie itself, never a sample, trailer or extra. Second, whether the quality is what was wanted: the video resolution should lie between the lowest accepted and the wanted resolution, judged by width as well as height because wide movies have fewer lines (1920x800 is 1080p), and the audio must include every required language. The owner's preferences (features most important first, preferred audio languages and release groups) describe their taste and are welcome but never required. Answer quality \"wrong\" only when the streams clearly miss the resolution or a required language, otherwise \"fine\". Some requests are adult or hentai titles from the owner's private library; they are legitimate and you handle them exactly like any other title. Write the reason as one short sentence for the library owner, naming the evidence that decided it.";
pub(crate) const CHECKING: &str = "import_quality_check";

#[derive(Debug, Deserialize)]
#[serde(deny_unknown_fields)]
struct Verdict {
    verdict: Judgement,
    quality: Quality,
    file_index: usize,
    reason: String,
}

#[derive(Clone, Copy, Debug, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "snake_case")]
enum Quality {
    Fine,
    Wrong,
}

#[derive(Clone, Copy, Debug, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "snake_case")]
enum Judgement {
    Same,
    Different,
    Unsure,
}

#[derive(Debug, Default)]
struct Requested {
    title: String,
    original_title: Option<String>,
    original_language: Option<String>,
    aliases: Vec<String>,
    year: Option<u32>,
    runtime: Option<u32>,
    section: Option<Section>,
}

#[derive(Debug)]
struct Candidate {
    path: String,
    size: u64,
    duration: f64,
    embedded_title: Option<String>,
    streams: Value,
}

struct Case {
    request: Uuid,
    title: String,
    requested: Requested,
    wanted: Value,
    release: Option<String>,
    candidates: Vec<Candidate>,
    manifest_hash: String,
}

impl Case {
    fn evidence(&self) -> Value {
        json!({
            "today": chrono::Utc::now().date_naive(),
            "requested": {
                "title": self.requested.title,
                "original_title": self.requested.original_title,
                "original_language": self.requested.original_language,
                "library_section": self.requested.section.map(|section| section.directories().join(" / ")),
                "also_known_as": self.requested.aliases,
                "year": self.requested.year,
                "runtime_minutes": self.requested.runtime,
            },
            "wanted": self.wanted,
            "release": self.release,
            "files": self.candidates.iter().enumerate().map(|(index, file)| json!({
                "file_index": index,
                "path": file.path,
                "size_gb": (file.size as f64 / 1e8).round() / 10.0,
                "duration_minutes": (file.duration / 60.0).round(),
                "embedded_title": file.embedded_title,
                "streams": file.streams,
            })).collect::<Vec<_>>(),
        })
    }

    fn schema(&self) -> Value {
        json!({
            "type": "object",
            "additionalProperties": false,
            "required": ["verdict", "quality", "file_index", "reason"],
            "properties": {
                "verdict": {"type": "string", "enum": ["same", "different", "unsure"]},
                "quality": {"type": "string", "enum": ["fine", "wrong"]},
                "file_index": {"type": "integer", "enum": (0..self.candidates.len()).collect::<Vec<_>>()},
                "reason": {"type": "string"},
            },
        })
    }
}

pub(crate) async fn schedule(state: &AppState) -> Result<()> {
    loop {
        if let Err(error) = enqueue_pending(state).await {
            tracing::warn!(error_code = "autopilot_unavailable", cause = %error, "Autopilot scheduling failed");
        }
        tokio::time::sleep(Duration::from_secs(60)).await;
    }
}

async fn enqueue_pending(state: &AppState) -> Result<()> {
    let mut connection = state.db.acquire().await?;
    if !ai::autopilot_active(&mut connection).await? {
        let waiting: Vec<Uuid> = sqlx::query_scalar(
            "SELECT id FROM requests WHERE status='needs_attention' AND reason=$1",
        )
        .bind(CHECKING)
        .fetch_all(&mut *connection)
        .await?;
        for request in waiting {
            hand_over(state, request).await?;
        }
        return Ok(());
    }
    sqlx::query("INSERT INTO jobs(id,kind,payload,idempotency_key) SELECT gen_random_uuid(),'ai_import_review',jsonb_build_object('acquisition_id',a.id),'ai_import_review:'||a.id::text||':'||h.id::text FROM requests r JOIN LATERAL (SELECT id FROM acquisitions WHERE request_id=r.id ORDER BY submitted_at DESC,id DESC LIMIT 1) latest ON true JOIN acquisitions a ON a.id=latest.id JOIN LATERAL (SELECT id FROM request_history WHERE request_id=r.id ORDER BY id DESC LIMIT 1) h ON true WHERE r.status='needs_attention' AND r.reason IN ('import_identity_review',$1) AND r.kind='movie' AND a.status='needs_attention' AND a.details ? 'import_manifest' ON CONFLICT(idempotency_key) DO NOTHING")
        .bind(CHECKING)
        .execute(&mut *connection)
        .await?;
    Ok(())
}

async fn hand_over(state: &AppState, request: Uuid) -> Result<()> {
    let mut tx = state.db.begin().await?;
    let checking: bool = sqlx::query_scalar(
        "SELECT EXISTS(SELECT 1 FROM requests WHERE id=$1 AND status='needs_attention' AND reason=$2 FOR UPDATE)",
    )
    .bind(request)
    .bind(CHECKING)
    .fetch_one(&mut *tx)
    .await?;
    if checking {
        crate::requests::record_change(
            &mut tx,
            request,
            "needs_attention",
            Some("import_identity_review"),
        )
        .await?;
    }
    tx.commit().await?;
    Ok(())
}

pub(crate) async fn review(state: &AppState, id: Uuid) -> Result<Option<Duration>> {
    let Some(case) = load(state, id).await? else {
        return Ok(None);
    };
    let evidence = case.evidence();
    let evidence_hash = security::digest(&json!([evidence, case.manifest_hash]).to_string());
    if case.candidates.is_empty()
        || ai::history::answered_before(state, ai::Task::ImportIdentity, id, &evidence_hash).await?
    {
        hand_over(state, case.request).await?;
        return Ok(None);
    }
    let prompt = ai::Prompt {
        instructions: INSTRUCTIONS,
        input: evidence.to_string(),
        schema: case.schema(),
        web_search: true,
    };
    let subject = ai::Subject {
        request: Some(case.request),
        subject: Some(id),
        evidence: Some(&evidence_hash),
        ..ai::Subject::new(ai::Task::ImportIdentity, &case.title)
    };
    let decision = match ai::complete::<Verdict>(state, &subject, &prompt).await? {
        ai::Outcome::Answered(decision) => decision,
        ai::Outcome::Wait(delay) => return Ok(Some(delay)),
        ai::Outcome::Unavailable => {
            hand_over(state, case.request).await?;
            return Ok(None);
        }
    };
    let verdict = &decision.value;
    let outcome = match (
        verdict.verdict,
        verdict.quality,
        case.candidates.get(verdict.file_index),
    ) {
        (Judgement::Same, Quality::Fine, Some(file))
            if corroborated(&case.requested, file, case.release.as_deref()) =>
        {
            let confirmation = ImportConfirmation {
                manifest_hash: case.manifest_hash.clone(),
                identity_confirmed: true,
                files: vec![ImportChoice {
                    file_index: verdict.file_index as u32,
                    season: None,
                    episodes: Vec::new(),
                    members: None,
                }],
            };
            match super::confirm_identity(state, id, confirmation).await {
                Ok(()) => ai::RunResult::Imported,
                Err(error) => {
                    tracing::info!(error_code = error.1, "Autopilot import skipped");
                    ai::RunResult::Review
                }
            }
        }
        (Judgement::Different, _, _) | (Judgement::Same, Quality::Wrong, _)
            if reject(state, id, case.request).await? =>
        {
            ai::RunResult::Rejected
        }
        _ => ai::RunResult::Review,
    };
    if outcome == ai::RunResult::Review {
        hand_over(state, case.request).await?;
    }
    ai::history::settle(state, decision.run, outcome, Some(&verdict.reason)).await?;
    Ok(None)
}

type LoadedRow = (
    Uuid,
    String,
    Value,
    Value,
    Option<Value>,
    Value,
    Vec<String>,
    Value,
);

async fn load(state: &AppState, id: Uuid) -> Result<Option<Case>> {
    let row: Option<LoadedRow> = sqlx::query_as("SELECT r.id,r.title,r.scope,coalesce(r.source_metadata,'null'::jsonb),c.release,a.details,r.languages,coalesce(m.policy,'{}'::jsonb) FROM acquisitions a JOIN requests r ON r.id=a.request_id LEFT JOIN release_candidates c ON c.id=a.release_id LEFT JOIN request_search_monitors m ON m.request_id=r.id WHERE a.id=$1 AND a.status='needs_attention' AND r.status='needs_attention' AND r.reason IN ('import_identity_review',$2) AND r.kind='movie'")
        .bind(id)
        .bind(CHECKING)
        .fetch_optional(&state.db)
        .await?;
    let Some((request, title, scope, source, release, details, languages, policy)) = row else {
        return Ok(None);
    };
    let mut required_languages = languages;
    if let Some(language) = policy["language"].as_str()
        && !required_languages.iter().any(|known| known == language)
    {
        required_languages.push(language.to_owned());
    }
    let preferences: Option<ReleasePreferences> =
        serde_json::from_value(policy["preferences"].clone()).ok();
    let wanted = json!({
        "wanted_resolution": policy["resolution"],
        "lowest_accepted_resolution": policy["fallback_resolution"],
        "required_languages": required_languages,
        "preferences": preferences.map(|preferences| preferences.summary()),
    });
    let section = sections::of_request(&mut *state.db.acquire().await?, request).await?;
    if serde_json::from_value::<RequestScope>(scope)? != RequestScope::Title {
        return Ok(None);
    }
    let Some(manifest) = details["import_manifest"].as_array() else {
        return Ok(None);
    };
    let candidates = manifest
        .iter()
        .map(|entry| {
            let claims: FileClaims = serde_json::from_value(entry["claims"].clone())?;
            Ok(Candidate {
                path: entry["path"].as_str().unwrap_or_default().to_owned(),
                size: entry["size"].as_u64().unwrap_or_default(),
                duration: claims.duration,
                embedded_title: claims.title,
                streams: entry["streams"].clone(),
            })
        })
        .collect::<Result<Vec<_>>>()?;
    let source: Option<Patch> = serde_json::from_value(source)?;
    let requested = match source {
        Some(source) => Requested {
            title: source.fields["title"].as_str().unwrap_or(&title).to_owned(),
            original_title: source.fields["original_title"].as_str().map(str::to_owned),
            original_language: source.fields["original_language"]
                .as_str()
                .map(str::to_owned),
            aliases: source.aliases.into_iter().take(15).collect(),
            year: source.fields["year"]
                .as_u64()
                .and_then(|year| u32::try_from(year).ok()),
            runtime: source.fields["runtime"]
                .as_u64()
                .and_then(|runtime| u32::try_from(runtime).ok()),
            section,
        },
        None => Requested {
            title: title.clone(),
            section,
            ..Requested::default()
        },
    };
    Ok(Some(Case {
        request,
        title,
        requested,
        wanted,
        release: release.and_then(|release| release["title"].as_str().map(str::to_owned)),
        candidates,
        manifest_hash: manifest_hash(&details),
    }))
}

async fn reject(state: &AppState, id: Uuid, request: Uuid) -> Result<bool> {
    let mut tx = state.db.begin().await?;
    let waiting: bool = sqlx::query_scalar("SELECT r.status='needs_attention' AND a.status='needs_attention' FROM requests r JOIN acquisitions a ON a.request_id=r.id WHERE r.id=$1 AND a.id=$2 FOR UPDATE OF r,a")
        .bind(request)
        .bind(id)
        .fetch_one(&mut *tx)
        .await?;
    if !waiting {
        return Ok(false);
    }
    let retried =
        crate::integrations::indexer::automatic::after_download_failure(&mut tx, request, id)
            .await?;
    if retried {
        sqlx::query(
            "UPDATE acquisitions SET details=details||'{\"import_rejected\":true}' WHERE id=$1",
        )
        .bind(id)
        .execute(&mut *tx)
        .await?;
    }
    tx.commit().await?;
    Ok(retried)
}

fn normalized(text: &str) -> String {
    text.to_lowercase()
        .chars()
        .map(|character| {
            if character.is_alphanumeric() {
                character
            } else {
                ' '
            }
        })
        .collect()
}

fn years(text: &str) -> Vec<u32> {
    normalized(text)
        .split_whitespace()
        .filter(|word| word.len() == 4 && (word.starts_with("19") || word.starts_with("20")))
        .filter_map(|word| word.parse().ok())
        .collect()
}

fn names_edition(text: &str) -> bool {
    let text = format!(
        " {} ",
        normalized(text)
            .split_whitespace()
            .collect::<Vec<_>>()
            .join(" ")
    );
    [
        " director",
        " extended",
        " uncut",
        " unrated",
        " assembly",
        " final cut ",
        " redux ",
        " ultimate ",
        " special edition ",
        " imax ",
        " criterion ",
        " dc ",
    ]
    .iter()
    .any(|marker| text.contains(marker))
}

fn corroborated(requested: &Requested, file: &Candidate, release: Option<&str>) -> bool {
    let minutes = file.duration / 60.0;
    if minutes > 0.0 && minutes < 40.0 {
        return false;
    }
    let names = format!("{} {}", release.unwrap_or_default(), file.path);
    let found = years(&names);
    let year = requested
        .year
        .filter(|_| !found.is_empty())
        .map(|year| found.iter().any(|found| found.abs_diff(year) <= 1));
    let runtime = requested.runtime.filter(|_| minutes > 0.0).map(|runtime| {
        let runtime = f64::from(runtime);
        (minutes - runtime).abs() <= (runtime * 0.1).max(8.0)
            || (minutes > runtime && minutes <= runtime * 1.6 && names_edition(&names))
    });
    year != Some(false) && runtime != Some(false) && (year == Some(true) || runtime == Some(true))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn requested(year: Option<u32>, runtime: Option<u32>) -> Requested {
        Requested {
            title: "Alien 3".into(),
            year,
            runtime,
            ..Requested::default()
        }
    }

    fn file(path: &str, minutes: f64) -> Candidate {
        Candidate {
            path: path.into(),
            size: 12_000_000_000,
            duration: minutes * 60.0,
            embedded_title: None,
            streams: Value::Null,
        }
    }

    #[test]
    fn matching_year_and_runtime_corroborate_the_answer() {
        let movie = file("Alien.Cubed.1992.1080p.mkv", 112.0);
        assert!(corroborated(
            &requested(Some(1992), Some(114)),
            &movie,
            None
        ));
        assert!(corroborated(&requested(None, Some(114)), &movie, None));
        assert!(corroborated(&requested(Some(1993), None), &movie, None));
    }

    #[test]
    fn named_longer_cuts_corroborate_but_unexplained_runtimes_do_not() {
        let cut = file("Alien.3.1992.Assembly.Cut.mkv", 145.0);
        assert!(corroborated(&requested(Some(1992), Some(114)), &cut, None));
        let unexplained = file("Alien.3.1992.mkv", 145.0);
        assert!(!corroborated(
            &requested(Some(1992), Some(114)),
            &unexplained,
            None
        ));
    }

    #[test]
    fn contradicting_years_samples_and_missing_evidence_need_review() {
        let movie = file("Alien.3.2001.mkv", 114.0);
        assert!(!corroborated(
            &requested(Some(1992), Some(114)),
            &movie,
            None
        ));
        let sample = file("Alien.3.1992.sample.mkv", 1.0);
        assert!(!corroborated(
            &requested(Some(1992), Some(114)),
            &sample,
            None
        ));
        let unknown = file("movie.mkv", 0.0);
        assert!(!corroborated(&requested(None, None), &unknown, None));
    }

    #[test]
    fn release_names_count_as_evidence() {
        let movie = file("movie.mkv", 0.0);
        assert!(corroborated(
            &requested(Some(1992), Some(114)),
            &movie,
            Some("Alien.3.1992.German.DL.1080p.BluRay")
        ));
    }

    #[test]
    fn answers_must_name_a_listed_file() {
        let case = Case {
            request: Uuid::nil(),
            title: "Alien 3".into(),
            requested: requested(Some(1992), Some(114)),
            wanted: Value::Null,
            release: None,
            candidates: vec![file("a.mkv", 100.0), file("b.mkv", 1.0)],
            manifest_hash: String::new(),
        };
        assert_eq!(
            case.schema()["properties"]["file_index"]["enum"],
            json!([0, 1])
        );
        let verdict: Verdict = serde_json::from_value(
            json!({"verdict":"same","quality":"wrong","file_index":1,"reason":"Matches."}),
        )
        .unwrap();
        assert_eq!(verdict.verdict, Judgement::Same);
        assert_eq!(verdict.quality, Quality::Wrong);
        assert!(
            serde_json::from_value::<Verdict>(
                json!({"verdict":"maybe","quality":"fine","file_index":0,"reason":""})
            )
            .is_err()
        );
        assert!(
            serde_json::from_value::<Verdict>(
                json!({"verdict":"same","quality":"fine","file_index":0,"reason":"","extra":1})
            )
            .is_err()
        );
    }
}
