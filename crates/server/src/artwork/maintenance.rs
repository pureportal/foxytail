use super::{cleanup, writer::Writer};
use crate::{AppState, jobs};
use anyhow::Result;
use std::time::Duration;

pub async fn enqueue_due(state: &AppState) -> Result<bool> {
    let mut tx = state.db.begin().await?;
    let due: Option<bool> = sqlx::query_scalar("UPDATE artwork_storage SET maintenance_requested_at=now() WHERE id AND maintenance_requested_at<now()-interval '10 minutes' RETURNING true").fetch_optional(&mut *tx).await?;
    if due.is_none() {
        tx.commit().await?;
        return Ok(false);
    }
    jobs::enqueue_in(
        &mut tx,
        "artwork_maintenance",
        serde_json::json!({}),
        "artwork:maintenance".into(),
    )
    .await?;
    tx.commit().await?;
    Ok(true)
}

pub(crate) async fn maintain(state: &AppState) -> Result<()> {
    let writer = Writer::acquire(state).await?;
    let result = cleanup::sweep(state).await;
    writer.release().await?;
    result
}

pub(crate) async fn run(state: &AppState) -> Result<()> {
    let mut timer = tokio::time::interval(Duration::from_secs(60));
    timer.set_missed_tick_behavior(tokio::time::MissedTickBehavior::Delay);
    loop {
        timer.tick().await;
        if enqueue_due(state).await.is_err() {
            tracing::warn!(
                error_code = "artwork_schedule_unavailable",
                "Artwork cleanup scheduling failed"
            );
        }
    }
}
