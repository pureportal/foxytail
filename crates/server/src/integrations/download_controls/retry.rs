use super::{Integration, sab, valid_download_id};
use crate::{
    AppState,
    error::{ApiError, ApiResult},
    requests,
};
use axum::{Json, http::StatusCode};
use serde_json::{Value, json};
use uuid::Uuid;

pub(super) async fn retry(
    state: &AppState,
    integration: &Integration,
    acquisition: Uuid,
    request: Uuid,
    previous_nzo: &str,
) -> ApiResult<Json<Value>> {
    let result = sab(
        state,
        integration,
        vec![("mode", "retry".into()), ("value", previous_nzo.to_owned())],
    )
    .await
    .map_err(|_| ApiError(StatusCode::BAD_GATEWAY, "retry_pending_reconciliation"))?;
    let rejected = result["status"] == false && result.get("nzo_id").is_none();
    let nzo = if rejected {
        previous_nzo
    } else {
        result["nzo_id"]
            .as_str()
            .filter(|nzo| result["status"] == true && valid_download_id(nzo))
            .ok_or(ApiError(
                StatusCode::BAD_GATEWAY,
                "retry_pending_reconciliation",
            ))?
    };
    let (download_status, next_request, reason) = if rejected {
        (
            "needs_attention",
            "needs_attention",
            "download_retry_rejected",
        )
    } else {
        ("submitted", "submitted", "download_retried")
    };
    let mut tx = state.db.begin().await?;
    let request_status: String =
        sqlx::query_scalar("SELECT status FROM requests WHERE id=$1 FOR UPDATE")
            .bind(request)
            .fetch_one(&mut *tx)
            .await?;
    let updated = sqlx::query("UPDATE acquisitions SET status=$2,nzo_id=$3,last_seen_at=now(),details=$4 WHERE id=$1 AND status='retry_unknown' AND nzo_id IS NULL")
        .bind(acquisition).bind(download_status).bind(nzo).bind(json!({"action":"retry","previous_nzo_id":previous_nzo})).execute(&mut *tx).await?.rows_affected();
    if updated == 1
        && !matches!(
            request_status.as_str(),
            "available" | "cancelled" | "rejected" | "importing" | "validating"
        )
    {
        requests::record_change(&mut tx, request, next_request, Some(reason)).await?;
    }
    tx.commit().await?;
    if rejected {
        Err(ApiError(StatusCode::BAD_GATEWAY, "download_retry_rejected"))
    } else {
        Ok(Json(json!({"status":true,"nzo_id":nzo})))
    }
}
