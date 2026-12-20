use super::{
    DeviceSettingsAccess, Identity, authenticate, authenticate_session, pin_matches, throttle,
    valid_pin,
};
use crate::{
    AppState,
    error::{ApiError, ApiResult},
};
use axum::{
    Json,
    extract::State,
    http::{HeaderMap, StatusCode},
};
use chrono::{DateTime, Utc};
use serde::Deserialize;
use serde_json::json;
use uuid::Uuid;

#[derive(Deserialize, utoipa::ToSchema)]
#[schema(rename_all = "camelCase")]
#[serde(deny_unknown_fields)]
pub struct SettingsApproval {
    #[schema(max_length = 12)]
    pin: String,
}

async fn verify_pin(state: &AppState, account: Uuid, pin: &str) -> ApiResult<()> {
    if !valid_pin(pin) {
        return Err(ApiError(StatusCode::FORBIDDEN, "invalid_pin"));
    }
    let hash: Option<String> = sqlx::query_scalar("SELECT pin_hash FROM accounts WHERE id=$1")
        .bind(account)
        .fetch_one(&state.db)
        .await?;
    if pin_matches(pin, hash.as_deref()).await {
        Ok(())
    } else {
        Err(ApiError(StatusCode::FORBIDDEN, "invalid_pin"))
    }
}

#[utoipa::path(
    post,
    path = "/settings-approvals",
    operation_id = "approve_settings",
    tag = "me",
    summary = "Approve settings access",
    description = "Allows changing server settings on this device for a while after confirming the account.",
    request_body = SettingsApproval,
    responses((status = 200, description = "OK", body = crate::api::models::Expiry)),
    extensions(("x-pureportal" = json!({"mcp": "excluded", "area": "household", "reason": "Settings access takes the person's password or PIN"})))
)]
pub async fn approve(
    State(state): State<AppState>,
    headers: HeaderMap,
    Json(input): Json<SettingsApproval>,
) -> ApiResult<Json<crate::api::models::Expiry>> {
    let identity = authenticate(&state, &headers).await?;
    if identity.browser {
        return Err(ApiError(StatusCode::FORBIDDEN, "step_up_required"));
    }
    if identity.device_settings == DeviceSettingsAccess::Unavailable {
        return Err(ApiError(StatusCode::FORBIDDEN, "shared_device"));
    }
    throttle(&state, &format!("approve:{}", identity.account_id), 5).await?;
    verify_pin(&state, identity.account_id, &input.pin).await?;
    let expiry: DateTime<Utc> = sqlx::query_scalar(
        "UPDATE sessions SET settings_until=now()+interval '15 minutes' WHERE id=$1 AND NOT revoked RETURNING settings_until",
    )
    .bind(identity.session_id)
    .fetch_one(&state.db)
    .await?;
    crate::api::response(json!({"expires_at":expiry}))
}

#[utoipa::path(
    post,
    path = "/sessions/lock",
    operation_id = "lock_session",
    tag = "sessions",
    summary = "Lock this device",
    description = "Locks a shared device until a profile is picked again.",
    responses((status = 200, description = "OK", body = crate::auth::Lock)),
    extensions(("x-pureportal" = json!({"mcp": "excluded", "area": "household", "reason": "Changes the caller's own device session"})))
)]
pub async fn lock(
    State(state): State<AppState>,
    headers: HeaderMap,
) -> ApiResult<Json<super::Lock>> {
    let identity = authenticate(&state, &headers).await?;
    let mut tx = state.db.begin().await?;
    sqlx::query(
        "UPDATE sessions SET locked=true,unlocked_until=NULL,settings_until=NULL WHERE id=$1",
    )
    .bind(identity.session_id)
    .execute(&mut *tx)
    .await?;
    if identity.shared {
        sqlx::query("DELETE FROM session_party WHERE session_id=$1")
            .bind(identity.session_id)
            .execute(&mut *tx)
            .await?;
    }
    sqlx::query("UPDATE playback_sessions SET cancelled=true WHERE session_id=$1")
        .bind(identity.session_id)
        .execute(&mut *tx)
        .await?;
    tx.commit().await?;
    Ok(Json(super::Lock { locked: true }))
}

#[derive(Deserialize, utoipa::ToSchema)]
#[schema(rename_all = "camelCase")]
#[serde(deny_unknown_fields)]
pub struct Resume {
    #[serde(default)]
    #[schema(max_length = 12)]
    pin: Option<String>,
}

#[utoipa::path(
    post,
    path = "/sessions/resume",
    operation_id = "resume_session",
    tag = "sessions",
    summary = "Unlock this device",
    description = "Continues a locked shared device with a profile.",
    request_body = Resume,
    responses((status = 200, description = "OK", body = crate::auth::Identity)),
    extensions(("x-pureportal" = json!({"mcp": "excluded", "area": "household", "reason": "Changes the caller's own device session"})))
)]
pub async fn resume(
    State(state): State<AppState>,
    headers: HeaderMap,
    Json(input): Json<Resume>,
) -> ApiResult<Json<Identity>> {
    let identity = authenticate_session(&state, &headers, true).await?;
    if identity.shared {
        return Err(ApiError(StatusCode::CONFLICT, "viewers_required"));
    }
    if identity.pin {
        throttle(&state, &format!("resume:{}", identity.account_id), 5).await?;
        let pin = input
            .pin
            .ok_or(ApiError(StatusCode::FORBIDDEN, "pin_required"))?;
        verify_pin(&state, identity.account_id, &pin).await?;
    }
    sqlx::query("UPDATE sessions SET locked=false WHERE id=$1 AND NOT revoked")
        .bind(identity.session_id)
        .execute(&state.db)
        .await?;
    Ok(Json(authenticate(&state, &headers).await?))
}

#[derive(Deserialize, utoipa::ToSchema)]
#[schema(rename_all = "camelCase")]
#[serde(deny_unknown_fields)]
pub struct Preferences {
    #[serde(default)]
    #[schema(max_length = 64)]
    name: Option<String>,
    #[serde(default)]
    unlock_minutes: Option<i32>,
}

pub(super) fn valid_name(name: &str) -> bool {
    !name.trim().is_empty() && name.len() <= 64 && !name.chars().any(char::is_control)
}

#[utoipa::path(
    patch,
    path = "/me",
    operation_id = "update_me",
    tag = "me",
    summary = "Change the caller's preferences",
    description = "Changes the caller's own profile preferences, such as name and language.",
    request_body = Preferences,
    responses((status = 200, description = "OK", body = crate::auth::Identity)),
    extensions(("x-pureportal" = json!({"mcp": "catalog", "area": "household"})))
)]
pub async fn update(
    State(state): State<AppState>,
    headers: HeaderMap,
    Json(input): Json<Preferences>,
) -> ApiResult<Json<Identity>> {
    let identity = authenticate(&state, &headers).await?;
    identity.require_personal()?;
    if input.name.as_deref().is_some_and(|name| !valid_name(name))
        || input
            .unlock_minutes
            .is_some_and(|minutes| ![5, 15, 30, 60].contains(&minutes))
    {
        return Err(ApiError(StatusCode::BAD_REQUEST, "invalid_preferences"));
    }
    let mut tx = state.db.begin().await?;
    if let Some(name) = &input.name {
        sqlx::query("UPDATE profiles SET name=$2 WHERE id=$1")
            .bind(identity.profile_id)
            .bind(name.trim())
            .execute(&mut *tx)
            .await?;
        sqlx::query("UPDATE users SET display_name=$2,updated_at=now() WHERE id=$1")
            .bind(identity.account_id)
            .bind(name.trim())
            .execute(&mut *tx)
            .await?;
    }
    if let Some(minutes) = input.unlock_minutes {
        sqlx::query("UPDATE accounts SET unlock_minutes=$2 WHERE id=$1")
            .bind(identity.account_id)
            .bind(minutes)
            .execute(&mut *tx)
            .await?;
    }
    tx.commit().await?;
    Ok(Json(authenticate(&state, &headers).await?))
}
