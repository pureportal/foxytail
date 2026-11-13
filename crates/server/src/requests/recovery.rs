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

fn eligible() -> String {
    let reasons = RETRYABLE_REASONS
        .iter()
        .map(|reason| format!("'{reason}'"))
        .collect::<Vec<_>>()
        .join(",");
    format!(
        "r.status='needs_attention' AND r.reason IN ({reasons}) AND EXISTS(SELECT 1 FROM request_search_monitors m WHERE m.request_id=r.id AND m.enabled AND m.automatic_library_id IS NOT NULL)"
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
    let due: Vec<(Uuid, i32)> = sqlx::query_as(sqlx::AssertSqlSafe(format!(
        "SELECT r.id,x.attempts FROM request_recoveries x JOIN requests r ON r.id=x.request_id WHERE x.next_attempt_at<=now() AND {} ORDER BY x.next_attempt_at,r.id LIMIT $1",
        eligible()
    )))
    .bind(SWEEP_BATCH)
    .fetch_all(&mut *connection)
    .await?;
    let deliberate = !due.is_empty() && ai::autopilot_active(&mut connection).await?;
    for (request, attempts) in due {
        if deliberate && attempts > 0 {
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
        } else {
            retry(&mut connection, request).await?;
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

pub(crate) async fn retry(connection: &mut PgConnection, request: Uuid) -> Result<bool> {
    let mut tx = connection.begin().await?;
    let eligible: Option<i32> = sqlx::query_scalar(sqlx::AssertSqlSafe(format!(
        "SELECT x.attempts FROM requests r JOIN request_recoveries x ON x.request_id=r.id WHERE r.id=$1 AND {} FOR UPDATE OF r,x",
        eligible()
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
