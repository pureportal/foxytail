use super::{
    DeviceAuthorization, POLL_INTERVAL_SECONDS, TV_CLIENT_NAME, invitations, policy,
    require_client, start_pairing,
    tokens::{self, DEVICE_SCOPE, DeviceTokens},
};
use crate::{
    AppState, auth,
    error::{ApiError, ApiResult},
    security,
};
use axum::{Form, Json, extract::State, http::StatusCode};
use chrono::{DateTime, Utc};
use serde::Deserialize;
use sqlx::{Postgres, Transaction};
use uuid::Uuid;

const DEVICE_CODE_GRANT: &str = "urn:ietf:params:oauth:grant-type:device_code";
const REFRESH_TOKEN_GRANT: &str = "refresh_token";

fn oauth_error(code: &'static str) -> ApiError {
    ApiError(StatusCode::BAD_REQUEST, code)
}

#[derive(Deserialize, utoipa::ToSchema)]
pub struct AuthorizationRequest {
    client_id: String,
    #[serde(default)]
    scope: Option<String>,
    #[serde(default)]
    device_name: Option<String>,
}

#[utoipa::path(post, path = "/oauth/device_authorization", operation_id = "device_authorization", tag = "pairing", request_body(content = AuthorizationRequest, content_type = "application/x-www-form-urlencoded"), responses((status = 200, body = DeviceAuthorization), (status = "default", body = crate::api::models::Error)), security(()))]
pub async fn authorize(
    State(state): State<AppState>,
    Form(input): Form<AuthorizationRequest>,
) -> ApiResult<Json<DeviceAuthorization>> {
    require_client(&input.client_id)?;
    if input
        .scope
        .as_deref()
        .is_some_and(|scope| scope != DEVICE_SCOPE)
    {
        return Err(oauth_error("invalid_scope"));
    }
    auth::throttle(&state, "pairing_start", 30).await?;
    let mut tx = state.db.begin().await?;
    let policy = policy::lock(&mut tx).await?;
    if !policy.enabled {
        return Err(oauth_error("unauthorized_client"));
    }
    let device_name = input.device_name.as_deref().unwrap_or(TV_CLIENT_NAME);
    let authorization =
        start_pairing(&mut tx, &state, &input.client_id, device_name, None, None).await?;
    tx.commit().await?;
    Ok(Json(authorization))
}

#[derive(Deserialize, utoipa::ToSchema)]
pub struct TokenRequest {
    grant_type: String,
    client_id: String,
    #[serde(default)]
    device_code: Option<String>,
    #[serde(default)]
    refresh_token: Option<String>,
    #[serde(default)]
    request_id: Option<Uuid>,
}

#[utoipa::path(post, path = "/oauth/token", operation_id = "device_token", tag = "pairing", request_body(content = TokenRequest, content_type = "application/x-www-form-urlencoded"), responses((status = 200, body = DeviceTokens), (status = "default", body = crate::api::models::Error)), security(()))]
pub async fn token(
    State(state): State<AppState>,
    Form(input): Form<TokenRequest>,
) -> ApiResult<Json<DeviceTokens>> {
    require_client(&input.client_id)?;
    let credential = match input.grant_type.as_str() {
        DEVICE_CODE_GRANT => {
            let code = input
                .device_code
                .filter(|code| tokens::valid_token(code))
                .ok_or_else(|| oauth_error("invalid_grant"))?;
            exchange(&state, &input.client_id, &code).await?
        }
        REFRESH_TOKEN_GRANT => {
            let refresh_token = input
                .refresh_token
                .filter(|token| tokens::valid_token(token))
                .ok_or_else(|| oauth_error("invalid_grant"))?;
            let mut tx = state.db.begin().await?;
            policy::lock(&mut tx).await?;
            tokens::rotate(&state, tx, &refresh_token, input.request_id).await?
        }
        _ => return Err(oauth_error("unsupported_grant_type")),
    };
    Ok(Json(credential.into()))
}

#[derive(sqlx::FromRow)]
struct Pending {
    id: Uuid,
    status: String,
    account_id: Option<Uuid>,
    profile_id: Option<Uuid>,
    device_name: String,
    expires_at: DateTime<Utc>,
    next_poll: DateTime<Utc>,
    shared: bool,
}

async fn finish(
    tx: Transaction<'_, Postgres>,
    error: &'static str,
) -> ApiResult<tokens::DeviceCredential> {
    tx.commit().await?;
    Err(oauth_error(error))
}

async fn exchange(
    state: &AppState,
    client_id: &str,
    device_code: &str,
) -> ApiResult<tokens::DeviceCredential> {
    auth::throttle(state, "pairing_poll", 240).await?;
    let mut tx = state.db.begin().await?;
    let policy = policy::lock(&mut tx).await?;
    let pending: Pending = sqlx::query_as(
        "SELECT id,status,account_id,profile_id,device_name,expires_at,next_poll,shared FROM pairing WHERE secret_hash=$1 AND client_id=$2 FOR UPDATE",
    )
    .bind(security::digest(device_code))
    .bind(client_id)
    .fetch_optional(&mut *tx)
    .await?
    .ok_or_else(|| oauth_error("invalid_grant"))?;
    match pending.status.as_str() {
        "denied" | "cancelled" => return Err(oauth_error("access_denied")),
        "consumed" => return Err(oauth_error("invalid_grant")),
        "expired" => return Err(oauth_error("expired_token")),
        _ => {}
    }
    if !policy.enabled {
        return Err(oauth_error("access_denied"));
    }
    let now: DateTime<Utc> = sqlx::query_scalar("SELECT clock_timestamp()")
        .fetch_one(&mut *tx)
        .await?;
    if pending.expires_at <= now {
        sqlx::query("UPDATE pairing SET status='expired',actor_profile_id=NULL WHERE id=$1")
            .bind(pending.id)
            .execute(&mut *tx)
            .await?;
        return finish(tx, "expired_token").await;
    }
    invitations::require_scope(&mut tx, &policy, pending.id, None).await?;
    if pending.next_poll > now {
        sqlx::query(
            "UPDATE pairing SET next_poll=clock_timestamp()+make_interval(secs=>$2) WHERE id=$1",
        )
        .bind(pending.id)
        .bind(f64::from(POLL_INTERVAL_SECONDS * 2))
        .execute(&mut *tx)
        .await?;
        return finish(tx, "slow_down").await;
    }
    sqlx::query(
        "UPDATE pairing SET next_poll=clock_timestamp()+make_interval(secs=>$2) WHERE id=$1",
    )
    .bind(pending.id)
    .bind(f64::from(POLL_INTERVAL_SECONDS))
    .execute(&mut *tx)
    .await?;
    if pending.status != "approved" {
        return finish(tx, "authorization_pending").await;
    }
    let (Some(account), Some(profile)) = (pending.account_id, pending.profile_id) else {
        return Err(oauth_error("invalid_grant"));
    };
    policy::require_approver(&mut tx, &policy, account).await?;
    let (access_token, session) =
        auth::insert_session(&mut tx, account, profile, &pending.device_name, true).await?;
    sqlx::query("UPDATE sessions SET shared=$2,locked=$2 WHERE id=$1")
        .bind(session)
        .bind(pending.shared)
        .execute(&mut *tx)
        .await?;
    sqlx::query("INSERT INTO shared_device_viewers(session_id,account_id) SELECT $1,account_id FROM pairing_viewers WHERE pairing_id=$2")
        .bind(session)
        .bind(pending.id)
        .execute(&mut *tx)
        .await?;
    let credential = tokens::issue(&mut tx, state.server_id, session, access_token).await?;
    let consumed = sqlx::query(
        "UPDATE pairing SET status='consumed',session_id=$2,actor_profile_id=NULL WHERE id=$1 AND status='approved' AND expires_at>clock_timestamp()",
    )
    .bind(pending.id)
    .bind(session)
    .execute(&mut *tx)
    .await?
    .rows_affected();
    if consumed != 1 {
        return Err(oauth_error("expired_token"));
    }
    tx.commit().await?;
    Ok(credential)
}
