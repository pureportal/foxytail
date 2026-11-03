use super::{Integration, sab, slots::valid_download_id};
use crate::{
    AppState,
    auth::Identity,
    error::{ApiError, ApiResult},
    jobs, requests,
};
use axum::{Json, http::StatusCode};
use serde_json::{Value, json};
use uuid::Uuid;
mod retry;

pub(super) async fn perform(
    state: &AppState,
    integration: &Integration,
    identity: &Identity,
    action: &str,
    nzo: &str,
) -> ApiResult<Json<Value>> {
    let (mode, name) = match action {
        "pause" => ("queue", "pause"),
        "resume" => ("queue", "resume"),
        "cancel" => ("queue", "delete"),
        "retry" => ("retry", ""),
        _ => return Err(ApiError(StatusCode::BAD_REQUEST, "invalid_action")),
    };
    if !valid_download_id(nzo) {
        return Err(ApiError(StatusCode::BAD_REQUEST, "invalid_download_id"));
    }
    let mut tx = state.db.begin().await?;
    let (request_id,request_status,acquisition_id):(Uuid,String,Uuid)=sqlx::query_as("SELECT r.id,r.status,a.id FROM acquisitions a JOIN requests r ON r.id=a.request_id WHERE a.integration_id=$1 AND a.nzo_id=$2 AND (NOT r.protected OR ($3 AND r.profile_id=$4)) FOR UPDATE OF r")
        .bind(integration.id).bind(nzo).bind(identity.unlocked).bind(identity.profile_id).fetch_one(&mut *tx).await?;
    let status: String =
        sqlx::query_scalar("SELECT status FROM acquisitions WHERE id=$1 FOR UPDATE")
            .bind(acquisition_id)
            .fetch_one(&mut *tx)
            .await?;
    let permitted = if action == "retry" {
        status == "needs_attention"
    } else {
        matches!(
            status.as_str(),
            "submitted" | "queued" | "paused" | "downloading"
        )
    };
    if !permitted
        || matches!(
            request_status.as_str(),
            "available" | "cancelled" | "rejected" | "importing" | "validating"
        )
    {
        return Err(ApiError(StatusCode::CONFLICT, "download_not_ready"));
    }
    if action == "retry" {
        sqlx::query("UPDATE acquisitions SET status='retry_unknown',nzo_id=NULL,last_seen_at=now(),details=$2 WHERE id=$1")
            .bind(acquisition_id).bind(json!({"previous_nzo_id":nzo})).execute(&mut *tx).await?;
        requests::record_change(
            &mut tx,
            request_id,
            "submitted",
            Some("download_retry_pending"),
        )
        .await?;
        jobs::enqueue_in(
            &mut tx,
            "reconcile",
            json!({"integration_id":integration.id}),
            format!("reconcile:{}", integration.id),
        )
        .await?;
        tx.commit().await?;
        return retry::retry(state, integration, acquisition_id, request_id, nzo).await;
    }
    let mut params = vec![("mode", mode.to_owned()), ("value", nzo.to_owned())];
    if !name.is_empty() {
        params.push(("name", name.to_owned()));
    }
    if action == "cancel" {
        params.push(("del_files", "0".to_owned()));
    }
    let result = sab(state, integration, params)
        .await
        .map_err(|_| ApiError(StatusCode::BAD_GATEWAY, "integration_unavailable"))?;
    if result["status"] != true {
        return Err(ApiError(StatusCode::BAD_GATEWAY, "integration_unavailable"));
    }
    let identifiers = result["nzo_ids"].as_array().ok_or(ApiError(
        StatusCode::BAD_GATEWAY,
        "invalid_provider_response",
    ))?;
    if identifiers.len() != 1 || identifiers[0].as_str() != Some(nzo) {
        return Err(ApiError(
            StatusCode::BAD_GATEWAY,
            "invalid_provider_response",
        ));
    }
    let (download_status, next_request, reason) = match action {
        "cancel" => ("cancelled", "monitoring", "download_cancelled"),
        "pause" => ("paused", "downloading", "download_paused"),
        _ => ("queued", "downloading", "download_resumed"),
    };
    sqlx::query(
        "UPDATE acquisitions SET status=$2,nzo_id=$3,last_seen_at=now(),details=$4 WHERE id=$1",
    )
    .bind(acquisition_id)
    .bind(download_status)
    .bind(nzo)
    .bind(json!({"action":action}))
    .execute(&mut *tx)
    .await?;
    requests::record_change(&mut tx, request_id, next_request, Some(reason)).await?;
    jobs::enqueue_in(
        &mut tx,
        "reconcile",
        json!({"integration_id":integration.id}),
        format!("reconcile:{}", integration.id),
    )
    .await?;
    tx.commit().await?;
    Ok(Json(json!({"status":true,"nzo_id":nzo})))
}
