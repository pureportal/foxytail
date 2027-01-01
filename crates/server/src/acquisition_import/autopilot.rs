mod episodes;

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
use episodes::Episodes;
use serde::Deserialize;
use serde_json::{Value, json};
use std::time::Duration;
use uuid::Uuid;

const MOVIE_IDENTITY: &str = "You check downloads for a self-hosted movie library before they are added to it. Decide two things. First, whether the downloaded files contain the requested movie. The library section tells you what kind of movie was requested (for example an anime movie rather than a live-action film with the same name). File names often use translated, abbreviated or differently written titles (for example Alien³ and Alien 3), and a longer or shorter runtime can be another cut of the same movie. A file that joins the requested movie with other movies, such as a double feature, a collection or a combined edition of several films, is not the requested movie. Fake uploads exist: files named after a movie that is not out on digital or disc yet, or whose embedded title, runtime or name points to another movie, are not the requested movie. When the names alone leave doubt or the movie is recent, look up its release status, other titles, cuts and runtimes on the web. Answer \"different\" only when the files clearly hold another movie, several movies joined together, a fake, a sample, a trailer or unrelated content. Decide for what the evidence points to and answer \"unsure\" only when it points neither way, because the owner then has to check the files. Choose the file that holds the movie itself, never a sample, trailer or extra.";
const QUALITY: &str = "Second, whether the quality is what was wanted: the video resolution should lie between the lowest accepted and the wanted resolution, judged by width as well as height because wide movies have fewer lines (1920x800 is 1080p), and the audio must include every required language. The owner's preferences (features most important first, preferred audio languages and release groups) describe their taste and are welcome but never required. Answer quality \"wrong\" only when the streams clearly miss the resolution or a required language, otherwise \"fine\". When chosen_by_owner is true, the library owner picked this release themselves and accepted its quality, so answer quality \"fine\" and only judge whether it is the requested title. Some requests are adult or hentai titles from the owner's private library; they are legitimate and you handle them exactly like any other title. Write the reason as one short sentence for the library owner, naming the evidence that decided it.";
const CHECKED_KINDS: [&str; 3] = ["movie", "series", "anime"];
pub(crate) const CHECKING: &str = "import_quality_check";

#[derive(Debug, Deserialize)]
#[serde(deny_unknown_fields)]
struct MovieAnswer {
    verdict: Judgement,
    quality: Quality,
    file_index: usize,
    reason: String,
}

struct Verdict {
    judgement: Judgement,
    quality: Quality,
    files: Vec<ImportChoice>,
    reason: String,
}

impl From<MovieAnswer> for Verdict {
    fn from(answer: MovieAnswer) -> Self {
        Self {
            judgement: answer.verdict,
            quality: answer.quality,
            files: vec![ImportChoice {
                file_index: answer.file_index as u32,
                season: None,
                episodes: Vec::new(),
                members: None,
            }],
            reason: answer.reason,
        }
    }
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

#[derive(Debug, PartialEq, Eq)]
enum Plan {
    Import,
    Reject,
    Review,
}

fn plan(verdict: &Verdict, chosen_by_owner: bool) -> Plan {
    match (verdict.judgement, verdict.quality) {
        (Judgement::Same, Quality::Fine) => Plan::Import,
        (Judgement::Same, Quality::Wrong) if chosen_by_owner => Plan::Import,
        (Judgement::Different, _) | (Judgement::Same, Quality::Wrong) if !chosen_by_owner => {
            Plan::Reject
        }
        _ => Plan::Review,
    }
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
    chosen_by_owner: bool,
    candidates: Vec<Candidate>,
    episodes: Option<Episodes>,
    manifest_hash: String,
}

impl Case {
    fn instructions(&self) -> String {
        let identity = match self.episodes {
            Some(_) => episodes::IDENTITY,
            None => MOVIE_IDENTITY,
        };
        format!("{identity} {QUALITY}")
    }

    fn has_nothing_to_match(&self) -> bool {
        self.candidates.is_empty() || self.episodes.as_ref().is_some_and(Episodes::is_empty)
    }

    fn evidence(&self) -> Value {
        let mut evidence = json!({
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
            "chosen_by_owner": self.chosen_by_owner,
            "files": self.candidates.iter().enumerate().map(|(index, file)| json!({
                "file_index": index,
                "path": file.path,
                "size_gb": (file.size as f64 / 1e8).round() / 10.0,
                "duration_minutes": (file.duration / 60.0).round(),
                "embedded_title": file.embedded_title,
                "streams": file.streams,
            })).collect::<Vec<_>>(),
        });
        if let Some(episodes) = &self.episodes {
            evidence["episodes_requested"] = episodes.evidence();
        }
        evidence
    }

    fn schema(&self) -> Value {
        let (chosen, chosen_schema) = match self.episodes {
            Some(_) => ("files", episodes::schema()),
            None => (
                "file_index",
                json!({"type": "integer", "enum": (0..self.candidates.len()).collect::<Vec<_>>()}),
            ),
        };
        json!({
            "type": "object",
            "additionalProperties": false,
            "required": ["verdict", "quality", chosen, "reason"],
            "properties": {
                "verdict": {"type": "string", "enum": ["same", "different", "unsure"]},
                "quality": {"type": "string", "enum": ["fine", "wrong"]},
                chosen: chosen_schema,
                "reason": {"type": "string"},
            },
        })
    }

    async fn ask(
        &self,
        state: &AppState,
        subject: &ai::Subject<'_>,
        prompt: &ai::Prompt<'_>,
    ) -> Result<ai::Outcome<Verdict>> {
        Ok(match &self.episodes {
            Some(episodes) => ai::complete::<episodes::Answer>(state, subject, prompt)
                .await?
                .map(|answer| episodes.verdict(answer, self.candidates.len())),
            None => ai::complete::<MovieAnswer>(state, subject, prompt)
                .await?
                .map(Verdict::from),
        })
    }
}

pub(crate) async fn schedule(state: &AppState) -> Result<()> {
    if let Err(error) = resume(&state.db).await {
        tracing::warn!(error_code = "autopilot_unavailable", cause = %error, "Held imports not checked again");
    }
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
    sqlx::query("INSERT INTO jobs(id,kind,payload,idempotency_key) SELECT gen_random_uuid(),'ai_import_review',jsonb_build_object('acquisition_id',a.id),'ai_import_review:'||a.id::text||':'||h.id::text FROM requests r JOIN LATERAL (SELECT id FROM acquisitions WHERE request_id=r.id ORDER BY submitted_at DESC,id DESC LIMIT 1) latest ON true JOIN acquisitions a ON a.id=latest.id JOIN LATERAL (SELECT id FROM request_history WHERE request_id=r.id ORDER BY id DESC LIMIT 1) h ON true WHERE r.status='needs_attention' AND r.reason IN ('import_identity_review',$1) AND r.kind=ANY($2) AND a.status='needs_attention' AND a.details ? 'import_manifest' ON CONFLICT(idempotency_key) DO NOTHING")
        .bind(CHECKING)
        .bind(CHECKED_KINDS)
        .execute(&mut *connection)
        .await?;
    Ok(())
}

pub(crate) async fn resume(db: &sqlx::PgPool) -> Result<(), sqlx::Error> {
    let mut connection = db.acquire().await?;
    if !ai::autopilot_active(&mut connection).await? {
        return Ok(());
    }
    sqlx::query("UPDATE jobs j SET state='queued',attempts=0,available_at=now() FROM requests r JOIN acquisitions a ON a.request_id=r.id WHERE r.status='needs_attention' AND r.reason='import_identity_review' AND a.status='needs_attention' AND j.state IN ('done','failed') AND j.idempotency_key='ai_import_review:'||a.id::text||':'||(SELECT max(h.id) FROM request_history h WHERE h.request_id=r.id)::text")
        .execute(&mut *connection)
        .await?;
    Ok(())
}

pub(super) async fn takes_over(
    connection: &mut sqlx::PgConnection,
    acquisition: Uuid,
) -> Result<bool, sqlx::Error> {
    let undecided: bool = sqlx::query_scalar("SELECT EXISTS(SELECT 1 FROM acquisitions a JOIN requests r ON r.id=a.request_id WHERE a.id=$1 AND r.kind=ANY($2) AND NOT a.details ? 'import_confirmation')")
        .bind(acquisition)
        .bind(CHECKED_KINDS)
        .fetch_one(&mut *connection)
        .await?;
    Ok(undecided && ai::autopilot_active(connection).await?)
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
    if case.has_nothing_to_match()
        || ai::history::answered_before(state, ai::Task::ImportIdentity, id, &evidence_hash).await?
    {
        hand_over(state, case.request).await?;
        return Ok(None);
    }
    let instructions = case.instructions();
    let prompt = ai::Prompt {
        instructions: &instructions,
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
    let decision = match case.ask(state, &subject, &prompt).await? {
        ai::Outcome::Answered(decision) => decision,
        ai::Outcome::Wait(delay) => return Ok(Some(delay)),
        ai::Outcome::Unavailable => {
            hand_over(state, case.request).await?;
            return Ok(None);
        }
    };
    let verdict = decision.value;
    let outcome = match plan(&verdict, case.chosen_by_owner) {
        Plan::Import => {
            let confirmation = ImportConfirmation {
                manifest_hash: case.manifest_hash.clone(),
                identity_confirmed: true,
                files: verdict.files,
            };
            match super::confirm_identity(state, id, confirmation).await {
                Ok(()) => ai::RunResult::Imported,
                Err(error) => {
                    tracing::info!(error_code = error.1, "Autopilot import skipped");
                    ai::RunResult::Review
                }
            }
        }
        Plan::Reject if reject(state, id, case.request).await? => ai::RunResult::Rejected,
        Plan::Reject | Plan::Review => ai::RunResult::Review,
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
    String,
    Value,
    Value,
    Option<Value>,
    Value,
    Vec<String>,
    Value,
    bool,
);

async fn load(state: &AppState, id: Uuid) -> Result<Option<Case>> {
    let row: Option<LoadedRow> = sqlx::query_as("SELECT r.id,r.title,r.kind,r.scope,coalesce(r.source_metadata,'null'::jsonb),c.release,a.details,r.languages,coalesce(m.policy,'{}'::jsonb),a.release_id IS NOT NULL AND NOT EXISTS(SELECT 1 FROM automatic_acquisitions automatic WHERE automatic.acquisition_id=a.id) FROM acquisitions a JOIN requests r ON r.id=a.request_id LEFT JOIN release_candidates c ON c.id=a.release_id LEFT JOIN request_search_monitors m ON m.request_id=r.id WHERE a.id=$1 AND a.status='needs_attention' AND r.status='needs_attention' AND r.reason IN ('import_identity_review',$2) AND r.kind=ANY($3)")
        .bind(id)
        .bind(CHECKING)
        .bind(CHECKED_KINDS)
        .fetch_optional(&state.db)
        .await?;
    let Some((
        request,
        title,
        kind,
        scope,
        source,
        release,
        details,
        languages,
        policy,
        chosen_by_owner,
    )) = row
    else {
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
    let episodes = if kind == "movie" {
        None
    } else {
        let absolute = matches!(
            serde_json::from_value(scope)?,
            RequestScope::AbsoluteEpisode { .. }
        ) || source
            .as_ref()
            .is_some_and(|source| source.provider == "anilist");
        Some(Episodes::load(state, request, absolute).await?)
    };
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
        chosen_by_owner,
        candidates,
        episodes,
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
        super::discard(&mut tx, id).await?;
    }
    tx.commit().await?;
    Ok(retried)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn file(path: &str) -> Candidate {
        Candidate {
            path: path.into(),
            size: 12_000_000_000,
            duration: 6_000.0,
            embedded_title: None,
            streams: Value::Null,
        }
    }

    #[test]
    fn owner_picked_releases_keep_their_quality_and_are_never_thrown_away() {
        let verdict = |judgement: &str, quality: &str| -> Verdict {
            serde_json::from_value::<MovieAnswer>(
                json!({"verdict":judgement,"quality":quality,"file_index":0,"reason":"r"}),
            )
            .unwrap()
            .into()
        };
        assert_eq!(plan(&verdict("same", "fine"), false), Plan::Import);
        assert_eq!(plan(&verdict("same", "wrong"), false), Plan::Reject);
        assert_eq!(plan(&verdict("different", "fine"), false), Plan::Reject);
        assert_eq!(plan(&verdict("unsure", "fine"), false), Plan::Review);
        assert_eq!(plan(&verdict("same", "wrong"), true), Plan::Import);
        assert_eq!(plan(&verdict("same", "fine"), true), Plan::Import);
        assert_eq!(plan(&verdict("different", "fine"), true), Plan::Review);
        assert_eq!(plan(&verdict("unsure", "wrong"), true), Plan::Review);
    }

    #[test]
    fn answers_must_name_a_listed_file() {
        let case = Case {
            request: Uuid::nil(),
            title: "Alien 3".into(),
            requested: Requested::default(),
            wanted: Value::Null,
            release: None,
            chosen_by_owner: false,
            candidates: vec![file("a.mkv"), file("b.mkv")],
            episodes: None,
            manifest_hash: String::new(),
        };
        assert_eq!(
            case.schema()["properties"]["file_index"]["enum"],
            json!([0, 1])
        );
        let answer: MovieAnswer = serde_json::from_value(
            json!({"verdict":"same","quality":"wrong","file_index":1,"reason":"Matches."}),
        )
        .unwrap();
        assert_eq!(answer.verdict, Judgement::Same);
        assert_eq!(answer.quality, Quality::Wrong);
        assert!(
            serde_json::from_value::<MovieAnswer>(
                json!({"verdict":"maybe","quality":"fine","file_index":0,"reason":""})
            )
            .is_err()
        );
        assert!(
            serde_json::from_value::<MovieAnswer>(
                json!({"verdict":"same","quality":"fine","file_index":0,"reason":"","extra":1})
            )
            .is_err()
        );
    }
}
