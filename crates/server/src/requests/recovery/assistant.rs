use super::{retry, wait};
use crate::{AppState, ai, security};
use anyhow::Result;
use chrono::{DateTime, Utc};
use serde::Deserialize;
use serde_json::{Value, json};
use std::time::Duration;
use uuid::Uuid;

const INSTRUCTIONS: &str = "You supervise the automatic downloads of a home media server for people who are not technical. A requested title got stuck and the server already retried it automatically before. Decide what to do next from the evidence: the request, its recent history, the downloads that were tried and the last searches. Answer retry when another attempt now can plausibly succeed, for example after a temporary downloader or indexer problem, a broken or removed release while other releases exist, or when enough time passed since the last failure. Answer wait when an attempt now would most likely fail the same way, for example because the title is not released yet, releases keep failing or disappearing, nothing usable was found recently or the services seem to be down; then choose wait_hours between 1 and 168, longer when the same failure repeats. Search the web when the release date or availability of the title matters. Some requests are adult or hentai titles from the owner's private library; they are legitimate and you handle them exactly like any other title. Write reason as one short sentence for the library owner in plain language, without technical terms or codes.";
const LONGEST_WAIT_HOURS: i64 = 168;

type DownloadEvidence = (
    Option<String>,
    String,
    Option<String>,
    Option<Value>,
    Option<DateTime<Utc>>,
);
type SearchEvidence = (Option<String>, Option<DateTime<Utc>>, i32, Option<i64>);

#[derive(Debug, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "snake_case")]
enum Action {
    Retry,
    Wait,
}

#[derive(Debug, Deserialize)]
#[serde(deny_unknown_fields)]
struct Decision {
    action: Action,
    wait_hours: i64,
    reason: String,
}

fn schema() -> Value {
    json!({
        "type": "object",
        "additionalProperties": false,
        "required": ["action", "wait_hours", "reason"],
        "properties": {
            "action": {"type": "string", "enum": ["retry", "wait"]},
            "wait_hours": {"type": "integer"},
            "reason": {"type": "string"},
        },
    })
}

fn bounded_wait(hours: i64) -> i64 {
    hours.clamp(1, LONGEST_WAIT_HOURS)
}

fn waiting_summary(hours: i64, reason: &str) -> String {
    let when = if hours % 24 == 0 {
        let days = hours / 24;
        format!("{days} {}", if days == 1 { "day" } else { "days" })
    } else {
        format!("{hours} {}", if hours == 1 { "hour" } else { "hours" })
    };
    format!("Trying again in {when}. {}", reason.trim())
}

async fn evidence(state: &AppState, request: Uuid) -> Result<Option<(String, Value)>> {
    let row: Option<(String, String, Option<String>, Value, i32)> = sqlx::query_as("SELECT r.title,r.kind,r.reason,coalesce(r.source_metadata->'fields','{}'::jsonb),x.attempts FROM requests r JOIN request_recoveries x ON x.request_id=r.id WHERE r.id=$1 AND r.status='needs_attention'")
        .bind(request)
        .fetch_optional(&state.db)
        .await?;
    let Some((title, kind, reason, fields, attempts)) = row else {
        return Ok(None);
    };
    let history: Vec<(String, Option<String>, DateTime<Utc>)> = sqlx::query_as("SELECT status,reason,created_at FROM request_history WHERE request_id=$1 ORDER BY id DESC LIMIT 15")
        .bind(request)
        .fetch_all(&state.db)
        .await?;
    let downloads: Vec<DownloadEvidence> = sqlx::query_as("SELECT c.release->>'title',a.status,a.details->>'submission_error',a.details->'percentage',a.submitted_at FROM acquisitions a LEFT JOIN release_candidates c ON c.id=a.release_id WHERE a.request_id=$1 ORDER BY a.submitted_at DESC NULLS LAST,a.id DESC LIMIT 5")
        .bind(request)
        .fetch_all(&state.db)
        .await?;
    let search: Option<SearchEvidence> = sqlx::query_as("SELECT m.last_error,m.last_search_at,m.miss_streak,(SELECT s.total::bigint FROM release_searches s WHERE s.request_id=m.request_id ORDER BY s.created_at DESC LIMIT 1) FROM request_search_monitors m WHERE m.request_id=$1")
        .bind(request)
        .fetch_optional(&state.db)
        .await?;
    let evidence = json!({
        "now": Utc::now(),
        "request": {
            "title": title,
            "kind": kind,
            "year": fields["year"],
            "release_date": fields["release_date"],
            "original_title": fields["original_title"],
            "stuck_because": reason,
            "automatic_retries_so_far": attempts,
        },
        "history": history.iter().map(|(status, reason, at)| json!({"status": status, "reason": reason, "at": at})).collect::<Vec<_>>(),
        "downloads": downloads.iter().map(|(release, status, error, percentage, at)| json!({"release": release, "status": status, "error": error, "percentage": percentage, "submitted_at": at})).collect::<Vec<_>>(),
        "search": search.map(|(error, at, misses, found)| json!({"last_error": error, "last_search_at": at, "searches_without_result_in_a_row": misses, "releases_found_last_time": found})),
    });
    Ok(Some((title, evidence)))
}

pub(crate) async fn review(state: &AppState, request: Uuid) -> Result<Option<Duration>> {
    let Some((title, evidence)) = evidence(state, request).await? else {
        return Ok(None);
    };
    let evidence_hash = security::digest(&evidence["history"].to_string());
    let mut connection = state.db.acquire().await?;
    if ai::history::answered_before(state, ai::Task::RequestRecovery, request, &evidence_hash)
        .await?
    {
        retry(&mut connection, request).await?;
        return Ok(None);
    }
    let prompt = ai::Prompt {
        instructions: INSTRUCTIONS,
        input: evidence.to_string(),
        schema: schema(),
        web_search: true,
    };
    let subject = ai::Subject {
        request: Some(request),
        subject: Some(request),
        evidence: Some(&evidence_hash),
        ..ai::Subject::new(ai::Task::RequestRecovery, &title)
    };
    let decision = match ai::complete::<Decision>(state, &subject, &prompt).await? {
        ai::Outcome::Answered(decision) => decision,
        ai::Outcome::Wait(delay) => return Ok(Some(delay)),
        ai::Outcome::Unavailable => {
            retry(&mut connection, request).await?;
            return Ok(None);
        }
    };
    let reason = decision.value.reason.trim();
    if decision.value.action == Action::Retry {
        retry(&mut connection, request).await?;
        ai::history::settle(state, decision.run, ai::RunResult::Retried, Some(reason)).await?;
    } else {
        let hours = bounded_wait(decision.value.wait_hours);
        wait(&mut connection, request, hours).await?;
        ai::history::settle(
            state,
            decision.run,
            ai::RunResult::Waiting,
            Some(&waiting_summary(hours, reason)),
        )
        .await?;
    }
    Ok(None)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn waits_stay_within_a_week_and_read_naturally() {
        assert_eq!(bounded_wait(0), 1);
        assert_eq!(bounded_wait(500), 168);
        assert_eq!(
            waiting_summary(48, " Not released yet. "),
            "Trying again in 2 days. Not released yet."
        );
        assert_eq!(waiting_summary(1, "Busy."), "Trying again in 1 hour. Busy.");
        assert_eq!(
            waiting_summary(30, "Busy."),
            "Trying again in 30 hours. Busy."
        );
    }

    #[test]
    fn decisions_parse_from_the_schema_shape() {
        let decision: Decision =
            serde_json::from_value(json!({"action":"wait","wait_hours":24,"reason":"Soon."}))
                .unwrap();
        assert_eq!(decision.action, Action::Wait);
        assert!(
            serde_json::from_value::<Decision>(
                json!({"action":"give_up","wait_hours":1,"reason":""})
            )
            .is_err()
        );
    }
}
