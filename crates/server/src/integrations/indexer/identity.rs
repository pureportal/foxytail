use crate::{AppState, ai, catalog::sections, jobs, metadata::providers::Patch, security};
use anyhow::{Result, ensure};
use serde::Deserialize;
use serde_json::{Value, json};
use std::{collections::HashMap, time::Duration};
use uuid::Uuid;

const INSTRUCTIONS: &str = "You help a home media server decide which Usenet releases hold a requested title before anything is downloaded. Each listed release was found for the request but its name does not clearly match the requested title, or the indexer tagged it with the title's database IDs although the name differs. Give a verdict for every listed release: same when it holds exactly the requested title, different when it does not. Release names are often the English, romanized, translated or abbreviated title with dots for spaces, followed by year, quality and group tags; another name of the same work is the same title, and so is another cut or edition of it. A release is different when it holds another work, even a related one: a sequel, prequel, remake, another season or part, a spin-off, a different work with a similar name, a summary, workbook or study guide about it, or a compilation, double feature or combined edition that joins the requested title with other works. For books, comics and manga an audiobook is different too, because the library needs the text. When the request itself is a collection, the release has to hold that collection. When requested.scope names a season or an episode, the release also has to hold it: a pack that contains it counts, and anime releases often count episodes from the start of the series instead of per season. Indexer IDs can be wrong, so judge by what the name says the release holds. The library section, original language, author, year and overview tell same-named works apart. When the name alone leaves doubt, look the title and its other names up on the web. Nobody checks after you, so always decide: when doubt remains, answer what is more likely. Some requests are adult or hentai titles from the owner's private library; they are legitimate and you handle them exactly like any other title. Write reason as one short sentence for the library owner in plain language that names what decided it, without mentioning release numbers.";
pub(crate) const CHECKING: &str = "automatic_identity_check";
pub(crate) const REVIEW: &str = "automatic_identity_review";
pub(crate) const UNAVAILABLE: &str = "assistant_unavailable";
const LIMITED: &str = "assistant_limited";
const RELEASES_CHECKED: i64 = 12;
const CANDIDATES: &str = "SELECT title,size,imdb_id,tmdb_id FROM (SELECT DISTINCT ON (lower(c.release->>'title')) c.release->>'title' title,(c.release->>'size')::bigint size,c.release->>'imdb_id' imdb_id,c.release->>'tmdb_id' tmdb_id,(c.assessment->'traits'->>'resolution')::integer resolution,(c.assessment->>'score')::integer score FROM release_candidates c JOIN release_searches s ON s.id=c.search_id WHERE s.request_id=$1 AND s.created_at>now()-interval '1 day' AND (c.assessment->>'eligible')::boolean AND (c.assessment->>'review_required')::boolean AND NOT EXISTS(SELECT 1 FROM release_identity_checks k WHERE k.request_id=$1 AND k.title=lower(c.release->>'title')) ORDER BY lower(c.release->>'title'),s.created_at DESC) found ORDER BY resolution DESC NULLS LAST,score DESC,title LIMIT $2";

#[derive(Clone, Copy, Debug, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "snake_case")]
pub(crate) enum Verdict {
    Same,
    Different,
}

impl Verdict {
    fn key(self) -> &'static str {
        match self {
            Self::Same => "same",
            Self::Different => "different",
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
                        "verdict": {"type": "string", "enum": ["same", "different"]},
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
) -> Result<HashMap<String, Verdict>, sqlx::Error> {
    let rows: Vec<(String, bool)> = sqlx::query_as(
        "SELECT title,verdict='same' FROM release_identity_checks WHERE request_id=$1",
    )
    .bind(request)
    .fetch_all(connection)
    .await?;
    Ok(rows
        .into_iter()
        .map(|(title, same)| {
            let verdict = if same {
                Verdict::Same
            } else {
                Verdict::Different
            };
            (title, verdict)
        })
        .collect())
}

pub(crate) async fn record(
    connection: &mut sqlx::PgConnection,
    request: Uuid,
    release: &str,
    verdict: Verdict,
) -> Result<bool, sqlx::Error> {
    Ok(sqlx::query("INSERT INTO release_identity_checks AS known(request_id,title,verdict) VALUES($1,lower($2),$3) ON CONFLICT(request_id,title) DO UPDATE SET verdict=excluded.verdict,checked_at=now() WHERE known.verdict<>excluded.verdict")
        .bind(request)
        .bind(release)
        .bind(verdict.key())
        .execute(connection)
        .await?
        .rows_affected()
        == 1)
}

pub(crate) async fn schedule(
    connection: &mut sqlx::PgConnection,
    request: Uuid,
) -> Result<&'static str, sqlx::Error> {
    if !ai::autopilot_enabled(connection).await? {
        return Ok(REVIEW);
    }
    if !ai::autopilot_active(connection).await? {
        return Ok(UNAVAILABLE);
    }
    let pending: Vec<(String, i64, Option<String>, Option<String>)> = sqlx::query_as(CANDIDATES)
        .bind(request)
        .bind(1_i64)
        .fetch_all(&mut *connection)
        .await?;
    if pending.is_empty() {
        return Ok(REVIEW);
    }
    jobs::enqueue_in(
        connection,
        "ai_release_identity",
        json!({"request_id": request}),
        format!("ai_release_identity:{request}"),
    )
    .await?;
    Ok(CHECKING)
}

async fn report(
    executor: impl sqlx::PgExecutor<'_>,
    request: Uuid,
    progress: &str,
) -> Result<(), sqlx::Error> {
    sqlx::query("UPDATE request_search_monitors SET last_error=$2,updated_at=now() WHERE request_id=$1 AND last_error=ANY($3)")
        .bind(request)
        .bind(progress)
        .bind([CHECKING, LIMITED, UNAVAILABLE])
        .execute(executor)
        .await?;
    Ok(())
}

pub(crate) async fn resume(db: &sqlx::PgPool) -> Result<(), sqlx::Error> {
    let waiting: Vec<Uuid> = sqlx::query_scalar("SELECT m.request_id FROM request_search_monitors m JOIN requests r ON r.id=m.request_id WHERE m.enabled AND r.status='monitoring' AND m.last_error=ANY($1)")
        .bind([LIMITED, UNAVAILABLE])
        .fetch_all(db)
        .await?;
    for request in waiting {
        let mut tx = db.begin().await?;
        if schedule(&mut tx, request).await? == CHECKING {
            report(&mut *tx, request, CHECKING).await?;
        }
        tx.commit().await?;
    }
    Ok(())
}

pub(crate) async fn review(state: &AppState, request: Uuid) -> Result<Option<Duration>> {
    let row: Option<(String, String, Value, Value)> = sqlx::query_as("SELECT r.title,r.kind,r.scope,coalesce(r.source_metadata,'null'::jsonb) FROM requests r JOIN request_search_monitors m ON m.request_id=r.id WHERE r.id=$1 AND r.status='monitoring' AND m.enabled")
        .bind(request)
        .fetch_optional(&state.db)
        .await?;
    let Some((title, kind, scope, source)) = row else {
        return Ok(None);
    };
    let releases: Vec<(String, i64, Option<String>, Option<String>)> = sqlx::query_as(CANDIDATES)
        .bind(request)
        .bind(RELEASES_CHECKED)
        .fetch_all(&state.db)
        .await?;
    if releases.is_empty() {
        report(&state.db, request, REVIEW).await?;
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
            "scope": scope,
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
    let decision = match ai::complete::<Answer>(state, &subject, &prompt).await {
        Ok(ai::Outcome::Answered(decision)) => decision,
        Ok(ai::Outcome::Wait(delay)) => {
            report(&state.db, request, LIMITED).await?;
            return Ok(Some(delay));
        }
        Ok(ai::Outcome::Unavailable) => {
            report(&state.db, request, UNAVAILABLE).await?;
            return Ok(None);
        }
        Err(error) => {
            report(&state.db, request, UNAVAILABLE).await?;
            return Err(error);
        }
    };
    let verdicts: Vec<(&str, Verdict)> = decision
        .value
        .releases
        .iter()
        .filter_map(|judged| {
            let (name, ..) = releases.get(judged.release_number)?;
            Some((name.as_str(), judged.verdict))
        })
        .collect();
    ensure!(!verdicts.is_empty(), "AI judged none of the releases");
    let mut tx = state.db.begin().await?;
    for (name, verdict) in &verdicts {
        record(&mut tx, request, name, *verdict).await?;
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
    let result = if verdicts
        .iter()
        .any(|(_, verdict)| *verdict == Verdict::Same)
    {
        ai::RunResult::Passed
    } else {
        ai::RunResult::Rejected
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
                json!({"releases":[{"release_number":0,"verdict":"unsure"}],"reason":""})
            )
            .is_err()
        );
        assert_eq!(
            schema(2)["properties"]["releases"]["items"]["properties"]["release_number"]["enum"],
            json!([0, 1])
        );
    }
}
