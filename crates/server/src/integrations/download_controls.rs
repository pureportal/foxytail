use crate::{
    AppState,
    auth::Identity,
    error::{ApiError, ApiResult},
    jobs, requests,
};
use anyhow::Result;
use axum::http::StatusCode;
use foxytail_downloader::queue::Control;
use serde::Deserialize;
use serde_json::json;
use std::time::Duration;
use uuid::Uuid;

#[derive(Deserialize)]
struct Work {
    download_id: Uuid,
    action: String,
}

fn control(action: &str) -> Option<Control> {
    Some(match action {
        "pause" => Control::Pause,
        "resume" => Control::Resume,
        "retry" => Control::Retry,
        "cancel" => Control::Remove,
        _ => return None,
    })
}

pub(super) async fn perform(
    state: &AppState,
    identity: &Identity,
    action: &str,
    download: Uuid,
) -> ApiResult<()> {
    if control(action).is_none() {
        return Err(ApiError(StatusCode::BAD_REQUEST, "invalid_action"));
    }
    let mut tx = state.db.begin().await?;
    let (request_id,request_status,acquisition_id):(Uuid,String,Uuid)=sqlx::query_as("SELECT r.id,r.status,a.id FROM acquisitions a JOIN requests r ON r.id=a.request_id WHERE a.download_id=$1 AND (NOT r.protected OR ($2 AND r.profile_id=$3)) FOR UPDATE OF r")
        .bind(download.to_string()).bind(identity.unlocked).bind(identity.profile_id).fetch_one(&mut *tx).await?;
    let status: String =
        sqlx::query_scalar("SELECT status FROM acquisitions WHERE id=$1 FOR UPDATE")
            .bind(acquisition_id)
            .fetch_one(&mut *tx)
            .await?;
    let permitted = match action {
        "retry" => status == "needs_attention",
        "resume" => status == "paused",
        _ => matches!(
            status.as_str(),
            "submitted" | "queued" | "paused" | "downloading"
        ),
    };
    if !permitted
        || matches!(
            request_status.as_str(),
            "available" | "cancelled" | "rejected" | "importing" | "validating"
        )
    {
        return Err(ApiError(StatusCode::CONFLICT, "download_not_ready"));
    }
    let (download_status, next_request, reason) = match action {
        "cancel" => ("cancelled", "monitoring", "download_cancelled"),
        "pause" => ("paused", "downloading", "download_paused"),
        "retry" => ("queued", "submitted", "download_retry_pending"),
        _ => ("queued", "downloading", "download_resumed"),
    };
    sqlx::query("UPDATE acquisitions SET status=$2,last_seen_at=now() WHERE id=$1")
        .bind(acquisition_id)
        .bind(download_status)
        .execute(&mut *tx)
        .await?;
    requests::record_change(&mut tx, request_id, next_request, Some(reason)).await?;
    jobs::enqueue_in(
        &mut tx,
        "download_control",
        json!({"download_id":download,"action":action}),
        format!("download_control:{download}"),
    )
    .await?;
    tx.commit().await?;
    Ok(())
}

pub(crate) async fn execute(
    state: &AppState,
    payload: &serde_json::Value,
) -> Result<Option<Duration>> {
    let work: Work = serde_json::from_value(payload.clone())?;
    let control =
        control(&work.action).ok_or_else(|| anyhow::anyhow!("Unknown download action"))?;
    let store = state.downloader.store().await?;
    if let Err(error) = store.control(work.download_id, control).await {
        tracing::warn!(error_code = "download_control_skipped", cause = %error, "Download control skipped");
    }
    Ok(None)
}
