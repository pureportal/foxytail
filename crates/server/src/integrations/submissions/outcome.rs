use crate::{AppState, error::ApiResult, jobs, requests};
use serde_json::json;
use uuid::Uuid;

pub(super) async fn record(
    state: &AppState,
    acquisition: Uuid,
    request: Uuid,
    result: anyhow::Result<Uuid>,
) -> ApiResult<()> {
    let mut tx = state.db.begin().await?;
    sqlx::query("SELECT id FROM requests WHERE id=$1 FOR UPDATE")
        .bind(request)
        .fetch_one(&mut *tx)
        .await?;
    match result {
        Ok(download) => {
            let updated = sqlx::query("UPDATE acquisitions SET status='submitted',download_id=$2,last_seen_at=now(),details=details-'submission_error' WHERE id=$1 AND status='submitting'")
                .bind(acquisition)
                .bind(download.to_string())
                .execute(&mut *tx)
                .await?
                .rows_affected();
            if updated == 1 {
                requests::record_change(&mut tx, request, "submitted", Some("download_submitted"))
                    .await?;
                jobs::enqueue_in(&mut tx, "reconcile", json!({}), "reconcile".into()).await?;
            }
        }
        Err(error) => {
            tracing::warn!(error_code = "download_submission_rejected", cause = %error, "Downloader rejected the NZB");
            let updated = sqlx::query("UPDATE acquisitions SET status='needs_attention',last_seen_at=now(),details=details||jsonb_build_object('submission_error','download_submission_rejected') WHERE id=$1 AND status='submitting'")
                .bind(acquisition)
                .execute(&mut *tx)
                .await?
                .rows_affected();
            if updated == 1 {
                requests::record_change(
                    &mut tx,
                    request,
                    "needs_attention",
                    Some("download_submission_rejected"),
                )
                .await?;
            }
        }
    }
    tx.commit().await?;
    Ok(())
}
