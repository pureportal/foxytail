mod assistant;
pub(crate) use assistant::review;

use crate::{AppState, ai, integrations::indexer::monitor, jobs};
use anyhow::Result;
use serde_json::json;
use sqlx::{Connection, PgConnection};
use std::time::Duration;
use uuid::Uuid;

const SWEEP_INTERVAL: Duration = Duration::from_secs(15 * 60);
const SWEEP_BATCH: i64 = 20;
const FIRST_WAIT_HOURS: i64 = 2;
const WAIT_STEP_HOURS: i64 = 2;
const LONGEST_WAIT_HOURS: i64 = 48;
const AI_GUARD_HOURS: i64 = 1;
const RETRYABLE_REASONS: [&str; 7] = [
    "download_failed",
    "download_missing",
    "download_submission_failed",
    "download_submission_rejected",
    "submission_expired",
    "automatic_acquisition_failed",
    "automatic_search_incomplete",
];

const IMPORT_REASONS: [&str; 2] = ["import_failed", "import_storage_full"];
const IMPORT_ATTEMPTS: i32 = 2;

fn quoted(reasons: &[&str]) -> String {
    reasons
        .iter()
        .map(|reason| format!("'{reason}'"))
        .collect::<Vec<_>>()
        .join(",")
}

fn searchable() -> String {
    format!(
        "r.reason IN ({}) AND EXISTS(SELECT 1 FROM request_search_monitors m WHERE m.request_id=r.id AND m.enabled AND m.automatic_library_id IS NOT NULL)",
        quoted(&RETRYABLE_REASONS)
    )
}

fn eligible() -> String {
    format!(
        "r.status='needs_attention' AND (({}) OR r.reason IN ({}))",
        searchable(),
        quoted(&IMPORT_REASONS)
    )
}

pub(crate) fn retry_at_sql() -> String {
    format!(
        "(SELECT x.next_attempt_at FROM request_recoveries x WHERE x.request_id=r.id AND {})",
        eligible()
    )
}

pub(crate) fn wait_hours(attempts: i32) -> i64 {
    (FIRST_WAIT_HOURS + WAIT_STEP_HOURS * i64::from(attempts.max(0))).min(LONGEST_WAIT_HOURS)
}

pub(crate) async fn schedule(state: &AppState) -> Result<()> {
    jobs::enqueue(
        state,
        "request_recovery",
        json!({}),
        "request_recovery:sweep".into(),
    )
    .await
    .map_err(|_| anyhow::anyhow!("Request recovery scheduling failed"))?;
    Ok(())
}

pub(crate) async fn sweep(state: &AppState) -> Result<Option<Duration>> {
    monitor::automate_unmonitored(state)
        .await
        .map_err(|error| anyhow::anyhow!(error.1))?;
    let mut connection = state.db.acquire().await?;
    sqlx::query("DELETE FROM request_recoveries x USING requests r WHERE r.id=x.request_id AND r.status IN ('available','cancelled','rejected')")
        .execute(&mut *connection)
        .await?;
    sqlx::query(sqlx::AssertSqlSafe(format!(
        "INSERT INTO request_recoveries(request_id,next_attempt_at) SELECT r.id,now()+make_interval(hours=>$1) FROM requests r WHERE {} ON CONFLICT(request_id) DO NOTHING",
        eligible()
    )))
    .bind(wait_hours(0) as i32)
    .execute(&mut *connection)
    .await?;
    let due: Vec<(Uuid, i32, String)> = sqlx::query_as(sqlx::AssertSqlSafe(format!(
        "SELECT r.id,x.attempts,r.reason FROM request_recoveries x JOIN requests r ON r.id=x.request_id WHERE x.next_attempt_at<=now() AND {} ORDER BY x.next_attempt_at,r.id LIMIT $1",
        eligible()
    )))
    .bind(SWEEP_BATCH)
    .fetch_all(&mut *connection)
    .await?;
    let deliberate = !due.is_empty() && ai::autopilot_active(&mut connection).await?;
    for (request, attempts, reason) in due {
        if IMPORT_REASONS.contains(&reason.as_str())
            && (reason == "import_storage_full" || attempts < IMPORT_ATTEMPTS)
        {
            retry_import(&mut connection, request, attempts).await?;
        } else if deliberate && attempts > 0 {
            let mut tx = connection.begin().await?;
            jobs::enqueue_in(
                &mut tx,
                "ai_request_recovery",
                json!({"request_id": request}),
                format!("ai_request_recovery:{request}:{attempts}"),
            )
            .await?;
            wait(&mut tx, request, AI_GUARD_HOURS).await?;
            tx.commit().await?;
        } else if !retry(&mut connection, request).await? {
            wait(&mut connection, request, LONGEST_WAIT_HOURS).await?;
        }
    }
    Ok(Some(SWEEP_INTERVAL))
}

pub(crate) async fn wait(connection: &mut PgConnection, request: Uuid, hours: i64) -> Result<()> {
    sqlx::query("UPDATE request_recoveries SET next_attempt_at=now()+make_interval(hours=>$2),updated_at=now() WHERE request_id=$1")
        .bind(request)
        .bind(hours as i32)
        .execute(connection)
        .await?;
    Ok(())
}

async fn retry_import(connection: &mut PgConnection, request: Uuid, attempts: i32) -> Result<()> {
    let mut tx = connection.begin().await?;
    let queued = crate::acquisition_import::requeue(&mut tx, request)
        .await
        .map_err(|error| anyhow::anyhow!(error.1))?;
    let attempts = attempts.saturating_add(1);
    let hours = if queued {
        wait_hours(attempts)
    } else {
        LONGEST_WAIT_HOURS
    };
    sqlx::query("UPDATE request_recoveries SET attempts=$2,next_attempt_at=now()+make_interval(hours=>$3),updated_at=now() WHERE request_id=$1")
        .bind(request)
        .bind(attempts)
        .bind(hours as i32)
        .execute(&mut *tx)
        .await?;
    tx.commit().await?;
    Ok(())
}

pub(crate) async fn retry(connection: &mut PgConnection, request: Uuid) -> Result<bool> {
    let mut tx = connection.begin().await?;
    let eligible: Option<i32> = sqlx::query_scalar(sqlx::AssertSqlSafe(format!(
        "SELECT x.attempts FROM requests r JOIN request_recoveries x ON x.request_id=r.id WHERE r.id=$1 AND r.status='needs_attention' AND {} FOR UPDATE OF r,x",
        searchable()
    )))
    .bind(request)
    .fetch_optional(&mut *tx)
    .await?;
    let Some(attempts) = eligible else {
        return Ok(false);
    };
    monitor::search_now(&mut tx, request).await?;
    super::record_change(&mut tx, request, "monitoring", Some("automatic_retry")).await?;
    super::coverage::refresh_in(&mut tx, request)
        .await
        .map_err(|error| anyhow::anyhow!(error.1))?;
    let attempts = attempts.saturating_add(1);
    sqlx::query("UPDATE request_recoveries SET attempts=$2,next_attempt_at=now()+make_interval(hours=>$3),updated_at=now() WHERE request_id=$1")
        .bind(request)
        .bind(attempts)
        .bind(wait_hours(attempts) as i32)
        .execute(&mut *tx)
        .await?;
    tx.commit().await?;
    Ok(true)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn retries_wait_two_hours_longer_each_time_up_to_two_days() {
        assert_eq!(wait_hours(0), 2);
        assert_eq!(wait_hours(1), 4);
        assert_eq!(wait_hours(5), 12);
        assert_eq!(wait_hours(23), 48);
        assert_eq!(wait_hours(200), 48);
    }

    #[test]
    fn import_review_gates_are_never_retried_automatically() {
        for gate in [
            "import_identity_review",
            "import_scope_unresolved",
            "automatic_identity_review",
            "automatic_confirmation_required",
        ] {
            assert!(!RETRYABLE_REASONS.contains(&gate), "{gate}");
        }
    }
}
