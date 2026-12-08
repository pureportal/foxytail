use super::{JOB_KEY, finish};
use crate::AppState;
use anyhow::Result;
use serde_json::json;
use std::time::Duration;

pub(crate) async fn wake(state: &AppState) -> Result<()> {
    crate::jobs::enqueue(state, "storage_balance", json!({}), JOB_KEY.into())
        .await
        .map_err(|error| anyhow::anyhow!(error.1))?;
    Ok(())
}

pub async fn tick(state: &AppState) -> Result<()> {
    sqlx::query("UPDATE storage_balance SET next_run_at=storage_balance_window(now(),timezone,days,start_minute,duration_minutes) WHERE enabled AND next_run_at+make_interval(mins=>duration_minutes)<=now()")
        .execute(&state.db)
        .await?;
    if crate::billing::entitled(state, crate::billing::STORAGE_BALANCING) {
        sqlx::query("UPDATE storage_balance SET run_started_at=now(),run_until=next_run_at+make_interval(mins=>duration_minutes),run_finished_at=NULL,run_outcome=NULL,run_moved_bytes=0,run_moves=0,next_run_at=storage_balance_window(next_run_at+make_interval(mins=>duration_minutes),timezone,days,start_minute,duration_minutes) WHERE enabled AND next_run_at<=now() AND (run_started_at IS NULL OR run_finished_at IS NOT NULL)")
            .execute(&state.db)
            .await?;
    }
    let (active, unfinished, job): (bool, bool, Option<String>) = sqlx::query_as("SELECT coalesce((SELECT run_started_at IS NOT NULL AND run_finished_at IS NULL FROM storage_balance WHERE id),false),EXISTS(SELECT 1 FROM storage_moves WHERE state IN ('copying','publishing','cleanup')),(SELECT state FROM jobs WHERE idempotency_key=$1)")
        .bind(JOB_KEY)
        .fetch_one(&state.db)
        .await?;
    let failed = job.as_deref() == Some("failed");
    if active && failed {
        finish(state, "failed").await?;
    }
    if ((active && !failed) || unfinished) && !matches!(job.as_deref(), Some("queued" | "running"))
    {
        wake(state).await?;
    }
    Ok(())
}

pub(crate) async fn run(state: &AppState) -> Result<()> {
    let mut timer = tokio::time::interval(Duration::from_secs(30));
    timer.set_missed_tick_behavior(tokio::time::MissedTickBehavior::Delay);
    loop {
        timer.tick().await;
        if tick(state).await.is_err() {
            tracing::warn!(
                error_code = "storage_balance_schedule_unavailable",
                "Storage balance scheduling failed"
            );
        }
    }
}
