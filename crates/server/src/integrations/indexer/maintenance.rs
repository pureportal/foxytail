use crate::{AppState, jobs};
use anyhow::Result;
use serde_json::json;
use std::time::Duration;

pub(crate) async fn schedule(state: &AppState) -> Result<()> {
    jobs::enqueue(
        state,
        "release_history_maintenance",
        json!({}),
        "release_history:maintenance".into(),
    )
    .await
    .map_err(|_| anyhow::anyhow!("Release history cleanup scheduling failed"))?;
    Ok(())
}

pub(crate) async fn maintain(state: &AppState) -> Result<Option<Duration>> {
    let mut tx = state.db.begin().await?;
    sqlx::query("SET LOCAL lock_timeout='1s'")
        .execute(&mut *tx)
        .await?;
    sqlx::query("SET LOCAL statement_timeout='5s'")
        .execute(&mut *tx)
        .await?;
    let removed = sqlx::query(
        "DELETE FROM release_candidates WHERE id IN (
            SELECT c.id FROM release_searches s
            JOIN release_candidates c ON c.search_id=s.id
            WHERE s.created_at<now()-make_interval(days=>$1)
                AND NOT EXISTS(SELECT 1 FROM acquisitions a WHERE a.release_id=c.id)
                AND NOT EXISTS(SELECT 1 FROM automatic_acquisitions a WHERE a.release_id=c.id)
                AND NOT EXISTS(SELECT 1 FROM provider_operations o WHERE o.request_id=s.request_id
                    AND o.state IN ('queued','running') AND o.expires_at>now())
            ORDER BY s.created_at,s.id,c.id LIMIT 500 FOR UPDATE OF c SKIP LOCKED
        )",
    )
    .bind(state.config.release_history_days as i32)
    .execute(&mut *tx)
    .await?
    .rows_affected();
    let searches = sqlx::query(
        "DELETE FROM release_searches WHERE id IN (
            SELECT s.id FROM release_searches s
            WHERE s.created_at<now()-make_interval(days=>$1)
                AND NOT EXISTS(SELECT 1 FROM release_candidates c WHERE c.search_id=s.id)
                AND NOT EXISTS(SELECT 1 FROM provider_operations o WHERE o.request_id=s.request_id
                    AND o.state IN ('queued','running') AND o.expires_at>now())
            ORDER BY s.created_at,s.id LIMIT 50 FOR UPDATE OF s SKIP LOCKED
        )",
    )
    .bind(state.config.release_history_days as i32)
    .execute(&mut *tx)
    .await?
    .rows_affected();
    let operations = crate::provider_operations::purge_expired(&mut *tx).await?;
    tx.commit().await?;
    if removed > 0 || searches > 0 || operations > 0 {
        tracing::info!(
            candidates = removed,
            searches,
            operations,
            "Expired release history removed"
        );
    }
    Ok(Some(Duration::from_secs(
        if removed == 500 || searches == 50 || operations == 200 {
            1
        } else {
            60
        },
    )))
}
