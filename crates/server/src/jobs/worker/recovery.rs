use super::{CONTROL_TIMEOUT, control_query};
use anyhow::{Context, Result};
use std::future::Future;

async fn recover(domain: &'static str, operation: impl Future<Output = Result<()>>) -> Result<()> {
    let result = tokio::time::timeout(CONTROL_TIMEOUT, operation)
        .await
        .context("Worker domain recovery timed out")
        .and_then(|result| result);
    if result.is_err() {
        tracing::warn!(
            domain,
            error_code = "worker_recovery_unavailable",
            "Worker recovery deferred"
        );
    }
    result
}

pub(super) async fn run(connection: &mut sqlx::PgConnection) -> Result<bool> {
    let exhausted = format!(
        "UPDATE jobs SET state=CASE WHEN reschedule_requested THEN 'queued' ELSE 'failed' END,attempts=CASE WHEN reschedule_requested THEN 0 ELSE attempts END,available_at=CASE WHEN reschedule_requested THEN now() ELSE available_at END,lease_owner=NULL,lease_until=NULL,error_code=CASE WHEN reschedule_requested THEN NULL ELSE 'attempts_exhausted' END,reschedule_requested=false WHERE id IN (SELECT id FROM jobs WHERE kind IN ({}) AND attempts>=5 AND state='running' AND lease_until<now() ORDER BY lease_until,id FOR UPDATE SKIP LOCKED LIMIT 100)",
        super::retry::terminal_list()
    );
    control_query(sqlx::query(sqlx::AssertSqlSafe(exhausted)).execute(&mut *connection)).await?;

    let provider = recover("provider", async {
        Ok(crate::provider_operations::fail_exhausted(connection).await?)
    })
    .await;
    let submissions = recover(
        "submissions",
        crate::integrations::submissions::fail_exhausted(connection),
    )
    .await;
    let automatic = recover(
        "automatic",
        crate::integrations::indexer::automatic::fail_exhausted(connection),
    )
    .await;
    let playback = recover(
        "playback",
        crate::playback::cache::fail_exhausted(connection),
    )
    .await;
    provider?;
    submissions?;
    automatic?;
    playback?;
    Ok(false)
}
