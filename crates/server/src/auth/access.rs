use super::{
    DeviceSettingsAccess, Identity, authenticate, authenticate_session, throttle, valid_pin,
};
use crate::{
    AppState,
    error::{ApiError, ApiResult},
    security,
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
#[serde(deny_unknown_fields)]
pub struct SettingsApproval {
    #[serde(default)]
    pin: Option<String>,
    #[serde(default)]
    password: Option<String>,
}

async fn verify_secret(
    state: &AppState,
    account: Uuid,
    pin: Option<String>,
    password: Option<String>,
) -> ApiResult<()> {
    let (pin_hash, password_hash): (Option<String>, String) =
        sqlx::query_as("SELECT pin_hash,password_hash FROM accounts WHERE id=$1")
            .bind(account)
            .fetch_one(&state.db)
            .await?;
    let (secret, hash, rejection) = match (pin, password) {
        (Some(pin), None) if valid_pin(&pin) => (pin, pin_hash, "invalid_pin"),
        (Some(_), None) => return Err(ApiError(StatusCode::FORBIDDEN, "invalid_pin")),
        (None, Some(password)) if !password.is_empty() && password.len() <= 1024 => {
            (password, Some(password_hash), "invalid_credentials")
        }
        _ => return Err(ApiError(StatusCode::BAD_REQUEST, "invalid_approval")),
    };
    let valid = tokio::task::spawn_blocking(move || {
        hash.is_some_and(|hash| security::verify(&secret, &hash))
    })
    .await
    .unwrap_or(false);
    if valid {
        Ok(())
    } else {
        Err(ApiError(StatusCode::FORBIDDEN, rejection))
    }
}

#[utoipa::path(post, path = "/api/v1/auth/approve", operation_id = "auth_approve_settings", tag = "auth", request_body = SettingsApproval, responses((status = 200, body = crate::api::models::Expiry), (status = "default", body = crate::api::models::Error)), security(("bearer" = []), ("cookie" = [], "csrf" = [])))]
pub async fn approve(
    State(state): State<AppState>,
    headers: HeaderMap,
    Json(input): Json<SettingsApproval>,
) -> ApiResult<Json<crate::api::models::Expiry>> {
    let identity = authenticate(&state, &headers).await?;
    if identity.device_settings == DeviceSettingsAccess::Unavailable {
        return Err(ApiError(StatusCode::FORBIDDEN, "shared_device"));
    }
    throttle(&state, &format!("approve:{}", identity.account_id), 5).await?;
    verify_secret(&state, identity.account_id, input.pin, input.password).await?;
    let expiry: DateTime<Utc> = sqlx::query_scalar(
        "UPDATE sessions SET settings_until=now()+interval '15 minutes' WHERE id=$1 AND NOT revoked RETURNING settings_until",
    )
    .bind(identity.session_id)
    .fetch_one(&state.db)
    .await?;
    crate::api::response(json!({"expires_at":expiry}))
}

#[utoipa::path(post, path = "/api/v1/auth/session/lock", operation_id = "auth_lock_session", tag = "auth", responses((status = 204), (status = "default", body = crate::api::models::Error)), security(("bearer" = []), ("cookie" = [], "csrf" = [])))]
pub async fn lock(State(state): State<AppState>, headers: HeaderMap) -> ApiResult<StatusCode> {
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
    Ok(StatusCode::NO_CONTENT)
}

#[derive(Deserialize, utoipa::ToSchema)]
#[serde(deny_unknown_fields)]
pub struct Resume {
    #[serde(default)]
    pin: Option<String>,
}

#[utoipa::path(post, path = "/api/v1/auth/session/resume", operation_id = "auth_resume_session", tag = "auth", request_body = Resume, responses((status = 200, body = crate::auth::Identity), (status = "default", body = crate::api::models::Error)), security(("bearer" = []), ("cookie" = [], "csrf" = [])))]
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
        verify_secret(&state, identity.account_id, Some(pin), None).await?;
    }
    sqlx::query("UPDATE sessions SET locked=false WHERE id=$1 AND NOT revoked")
        .bind(identity.session_id)
        .execute(&state.db)
        .await?;
    Ok(Json(authenticate(&state, &headers).await?))
}

#[derive(Deserialize, utoipa::ToSchema)]
#[serde(deny_unknown_fields)]
pub struct Preferences {
    #[serde(default)]
    name: Option<String>,
    #[serde(default)]
    unlock_minutes: Option<i32>,
}

pub(super) fn valid_name(name: &str) -> bool {
    !name.trim().is_empty() && name.len() <= 64 && !name.chars().any(char::is_control)
}

#[utoipa::path(patch, path = "/api/v1/auth/me", operation_id = "auth_update_me", tag = "auth", request_body = Preferences, responses((status = 200, body = crate::auth::Identity), (status = "default", body = crate::api::models::Error)), security(("bearer" = []), ("cookie" = [], "csrf" = [])))]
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
