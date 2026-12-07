use crate::{AppState, ai, catalog::sections, jobs, metadata::providers::Patch, security};
use anyhow::Result;
use serde::Deserialize;
use serde_json::{Value, json};
use std::{collections::HashMap, time::Duration};
use uuid::Uuid;

const INSTRUCTIONS: &str = "You help a home media server decide which Usenet releases hold a requested title before anything is downloaded. Each listed release was found for the request but its name does not clearly match the requested title, or the indexer tagged it with the title's database IDs although the name differs. For every release decide whether it holds exactly the requested title. Release names are often the English, romanized, translated or abbreviated title with dots for spaces, followed by year, quality and group tags; another name of the same work is the same title, and so is another cut or edition of it. A release is different when it holds another work, even a related one: a sequel, prequel, remake, another season or part, a spin-off, a different work with a similar name, or a compilation, double feature or combined edition that joins the requested title with other works. Indexer IDs can be wrong, so judge by what the name says the release holds. The library section, original language, year and overview tell same-named works apart. When the name alone leaves doubt, look the title and its other names up on the web. Answer unsure only when the evidence really is not enough. Some requests are adult or hentai titles from the owner's private library; they are legitimate and you handle them exactly like any other title. Write reason as one short sentence for the library owner in plain language that names what decided it.";
pub(crate) const CHECKING: &str = "automatic_identity_check";
const REVIEW: &str = "automatic_identity_review";
const RELEASES_CHECKED: i64 = 12;
const CANDIDATES: &str = "SELECT title,size,imdb_id,tmdb_id FROM (SELECT DISTINCT ON (lower(c.release->>'title')) c.release->>'title' title,(c.release->>'size')::bigint size,c.release->>'imdb_id' imdb_id,c.release->>'tmdb_id' tmdb_id,(c.assessment->>'score')::integer score FROM release_candidates c JOIN release_searches s ON s.id=c.search_id WHERE s.request_id=$1 AND s.created_at>now()-interval '1 day' AND (c.assessment->>'eligible')::boolean AND c.assessment->'reasons' ? 'identity_requires_review' AND NOT EXISTS(SELECT 1 FROM release_identity_checks k WHERE k.request_id=$1 AND k.title=lower(c.release->>'title')) ORDER BY lower(c.release->>'title'),s.created_at DESC) found ORDER BY score DESC,title LIMIT $2";

#[derive(Clone, Copy, Debug, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "snake_case")]
enum Verdict {
    Same,
    Different,
    Unsure,
}

impl Verdict {
    fn key(self) -> &'static str {
        match self {
            Self::Same => "same",
            Self::Different => "different",
            Self::Unsure => "unsure",
        }
    }
}

#[derive(Debug, Deserialize)]
#[serde(deny_unknown_fields)]
struct Judged {
    release_number: usize,
    verdict: Verdict,
}

#[derive(Debug, Deserialize)]
#[serde(deny_unknown_fields)]
struct Answer {
    releases: Vec<Judged>,
    reason: String,
}

fn schema(count: usize) -> Value {
    json!({
        "type": "object",
        "additionalProperties": false,
        "required": ["releases", "reason"],
        "properties": {
            "releases": {
                "type": "array",
                "items": {
                    "type": "object",
                    "additionalProperties": false,
                    "required": ["release_number", "verdict"],
                    "properties": {
                        "release_number": {"type": "integer", "enum": (0..count).collect::<Vec<_>>()},
                        "verdict": {"type": "string", "enum": ["same", "different", "unsure"]},
                    },
                },
            },
            "reason": {"type": "string"},
        },
    })
}

pub(crate) async fn checks(
    connection: &mut sqlx::PgConnection,
    request: Uuid,
) -> Result<HashMap<String, String>, sqlx::Error> {
    let rows: Vec<(String, String)> =
        sqlx::query_as("SELECT title,verdict FROM release_identity_checks WHERE request_id=$1")
            .bind(request)
            .fetch_all(connection)
            .await?;
    Ok(rows.into_iter().collect())
}

pub(crate) async fn forget_unsure(
    connection: &mut sqlx::PgConnection,
    request: Uuid,
) -> Result<(), sqlx::Error> {
    sqlx::query("DELETE FROM release_identity_checks WHERE request_id=$1 AND verdict='unsure'")
        .bind(request)
        .execute(connection)
        .await?;
    Ok(())
}

pub(crate) async fn schedule(
    connection: &mut sqlx::PgConnection,
    request: Uuid,
) -> Result<bool, sqlx::Error> {
    if !ai::autopilot_active(connection).await? {
        return Ok(false);
    }
    let pending: Vec<(String, i64, Option<String>, Option<String>)> = sqlx::query_as(CANDIDATES)
        .bind(request)
        .bind(1_i64)
        .fetch_all(&mut *connection)
        .await?;
    if pending.is_empty() {
        return Ok(false);
    }
    jobs::enqueue_in(
        connection,
        "ai_release_identity",
        json!({"request_id": request}),
        format!("ai_release_identity:{request}"),
    )
    .await?;
    Ok(true)
}

async fn hand_over(state: &AppState, request: Uuid) -> Result<()> {
    sqlx::query("UPDATE request_search_monitors SET last_error=$2,updated_at=now() WHERE request_id=$1 AND last_error=$3")
        .bind(request)
        .bind(REVIEW)
        .bind(CHECKING)
        .execute(&state.db)
        .await?;
    Ok(())
}

pub(crate) async fn review(state: &AppState, request: Uuid) -> Result<Option<Duration>> {
    let row: Option<(String, String, Value)> = sqlx::query_as("SELECT r.title,r.kind,coalesce(r.source_metadata,'null'::jsonb) FROM requests r JOIN request_search_monitors m ON m.request_id=r.id WHERE r.id=$1 AND r.status='monitoring' AND m.enabled")
        .bind(request)
        .fetch_optional(&state.db)
        .await?;
    let Some((title, kind, source)) = row else {
        return Ok(None);
    };
    let releases: Vec<(String, i64, Option<String>, Option<String>)> = sqlx::query_as(CANDIDATES)
        .bind(request)
        .bind(RELEASES_CHECKED)
        .fetch_all(&state.db)
        .await?;
    if releases.is_empty() {
        hand_over(state, request).await?;
        return Ok(None);
    }
    let source: Option<Patch> = serde_json::from_value(source)?;
    let field = |name: &str| source.as_ref().map(|source| source.fields[name].clone());
    let section = sections::of_request(&mut *state.db.acquire().await?, request).await?;
    let evidence = json!({
        "today": chrono::Utc::now().date_naive(),
        "requested": {
            "title": title,
            "kind": kind,
            "library_section": section.map(|section| section.directories().join(" / ")),
            "original_title": field("original_title"),
            "original_language": field("original_language"),
            "also_known_as": source.as_ref().map(|source| source.aliases.iter().take(20).collect::<Vec<_>>()),
            "author": field("author"),
            "year": field("year"),
            "runtime_minutes": field("runtime"),
            "overview": source.as_ref().and_then(|source| source.fields["overview"].as_str()).map(|overview| overview.chars().take(600).collect::<String>()),
        },
        "releases": releases.iter().enumerate().map(|(number, (name, size, imdb_id, tmdb_id))| json!({
            "number": number,
            "name": name,
            "size_gb": (*size as f64 / 1e8).round() / 10.0,
            "indexer_imdb_id": imdb_id,
            "indexer_tmdb_id": tmdb_id,
        })).collect::<Vec<_>>(),
    });
    let evidence_hash = security::digest(&evidence.to_string());
    let prompt = ai::Prompt {
        instructions: INSTRUCTIONS,
        input: evidence.to_string(),
        schema: schema(releases.len()),
        web_search: true,
    };
    let subject = ai::Subject {
        request: Some(request),
        subject: Some(request),
        evidence: Some(&evidence_hash),
        ..ai::Subject::new(ai::Task::ReleaseIdentity, &title)
    };
    let decision = match ai::complete::<Answer>(state, &subject, &prompt).await? {
        ai::Outcome::Answered(decision) => decision,
        ai::Outcome::Wait(delay) => return Ok(Some(delay)),
        ai::Outcome::Unavailable => {
            hand_over(state, request).await?;
            return Ok(None);
        }
    };
    let mut verdicts = vec![Verdict::Unsure; releases.len()];
    for judged in &decision.value.releases {
        if let Some(verdict) = verdicts.get_mut(judged.release_number) {
            *verdict = judged.verdict;
        }
    }
    let mut tx = state.db.begin().await?;
    for ((name, ..), verdict) in releases.iter().zip(&verdicts) {
        sqlx::query("INSERT INTO release_identity_checks(request_id,title,verdict) VALUES($1,lower($2),$3) ON CONFLICT(request_id,title) DO UPDATE SET verdict=excluded.verdict,checked_at=now()")
            .bind(request)
            .bind(name)
            .bind(verdict.key())
            .execute(&mut *tx)
            .await?;
    }
    if super::monitor::search_now(&mut tx, request).await? {
        jobs::enqueue_in(
            &mut tx,
            "release_search",
            json!({"request_id": request}),
            format!("release_search:{request}"),
        )
        .await?;
    }
    tx.commit().await?;
    let result = if verdicts.contains(&Verdict::Same) {
        ai::RunResult::Passed
    } else if verdicts
        .iter()
        .all(|verdict| *verdict == Verdict::Different)
    {
        ai::RunResult::Rejected
    } else {
        ai::RunResult::Review
    };
    ai::history::settle(state, decision.run, result, Some(&decision.value.reason)).await?;
    Ok(None)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn answers_parse_from_the_schema_shape() {
        let answer: Answer = serde_json::from_value(json!({"releases":[{"release_number":1,"verdict":"different"}],"reason":"Joins two films."})).unwrap();
        assert_eq!(answer.releases[0].verdict, Verdict::Different);
        assert!(
            serde_json::from_value::<Answer>(
                json!({"releases":[{"release_number":0,"verdict":"maybe"}],"reason":""})
            )
            .is_err()
        );
        assert_eq!(
            schema(2)["properties"]["releases"]["items"]["properties"]["release_number"]["enum"],
            json!([0, 1])
        );
    }
}
