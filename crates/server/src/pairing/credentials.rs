use crate::{
    AppState, auth,
    error::{ApiError, ApiResult},
    security,
};
use axum::{Json, extract::State, http::StatusCode};
use chrono::{DateTime, Utc};
use serde::{Deserialize, Serialize};
use sqlx::FromRow;
use uuid::Uuid;

#[derive(Clone, Serialize, Deserialize, utoipa::ToSchema)]
#[serde(deny_unknown_fields)]
pub struct DeviceCredential {
    pub server_id: Uuid,
    pub session_id: Uuid,
    pub access_token: String,
    pub refresh_token: String,
    pub access_expires_at: DateTime<Utc>,
    pub refresh_expires_at: DateTime<Utc>,
    pub server_time: DateTime<Utc>,
}

#[derive(Deserialize, utoipa::ToSchema)]
#[serde(deny_unknown_fields)]
pub struct DeviceRefresh {
    pub server_id: Uuid,
    pub refresh_token: String,
    pub request_id: Uuid,
}

#[derive(FromRow)]
struct RefreshCredential {
    expires_at: DateTime<Utc>,
    used_at: Option<DateTime<Utc>>,
    request_id: Option<Uuid>,
    retry_until: Option<DateTime<Utc>>,
    response: Option<String>,
}

#[derive(FromRow)]
struct DeviceSession {
    token_hash: String,
    expires_at: DateTime<Utc>,
    access_expires_at: Option<DateTime<Utc>>,
    revoked: bool,
    device: bool,
}

fn rejected() -> ApiError {
    ApiError(StatusCode::UNAUTHORIZED, "sign_in_required")
}

pub(crate) async fn issue(
    connection: &mut sqlx::PgConnection,
    server_id: Uuid,
    session_id: Uuid,
    access_token: String,
) -> ApiResult<DeviceCredential> {
    let refresh_token = security::token();
    let (access_expires_at, refresh_expires_at, server_time): (
        DateTime<Utc>,
        DateTime<Utc>,
        DateTime<Utc>,
    ) = sqlx::query_as(
        "INSERT INTO device_refresh_credentials(token_hash,session_id,expires_at) SELECT $1,id,LEAST(expires_at,clock_timestamp()+interval '30 days') FROM sessions WHERE id=$2 AND device AND NOT revoked AND expires_at>clock_timestamp() RETURNING (SELECT access_expires_at FROM sessions WHERE id=$2),expires_at,clock_timestamp()",
    )
    .bind(security::digest(&refresh_token))
    .bind(session_id)
    .fetch_optional(connection)
    .await?
    .ok_or_else(rejected)?;
    Ok(DeviceCredential {
        server_id,
        session_id,
        access_token,
        refresh_token,
        access_expires_at,
        refresh_expires_at,
        server_time,
    })
}

#[utoipa::path(post, path = "/api/v1/auth/device/refresh", operation_id = "pairing_refresh", tag = "pairing", request_body = DeviceRefresh, responses((status = 200, body = DeviceCredential), (status = "default", body = crate::api::models::Error)), security(()))]
pub async fn refresh(
    State(state): State<AppState>,
    Json(input): Json<DeviceRefresh>,
) -> ApiResult<Json<DeviceCredential>> {
    if super::validate_device_code(&input.refresh_token).is_err() {
        return Err(ApiError(
            StatusCode::BAD_REQUEST,
            "invalid_refresh_credential",
        ));
    }
    if input.server_id != state.server_id {
        return Err(ApiError(StatusCode::BAD_REQUEST, "server_mismatch"));
    }
    let hash = security::digest(&input.refresh_token);
    auth::throttle(&state, "device_refresh", 1200).await?;
    auth::throttle(&state, &format!("device_refresh:{hash}"), 20).await?;
    let mut tx = state.db.begin().await?;
    super::policy::lock(&mut tx).await?;
    let session_id: Uuid =
        sqlx::query_scalar("SELECT session_id FROM device_refresh_credentials WHERE token_hash=$1")
            .bind(&hash)
            .fetch_optional(&mut *tx)
            .await?
            .ok_or_else(rejected)?;
    let session: DeviceSession = sqlx::query_as(
        "SELECT token_hash,expires_at,access_expires_at,revoked,device FROM sessions WHERE id=$1 FOR UPDATE",
    )
    .bind(session_id)
    .fetch_optional(&mut *tx)
    .await?
    .ok_or_else(rejected)?;
    let stored: RefreshCredential = sqlx::query_as(
        "SELECT expires_at,used_at,request_id,retry_until,response FROM device_refresh_credentials WHERE token_hash=$1 FOR UPDATE",
    )
    .bind(&hash)
    .fetch_optional(&mut *tx)
    .await?
    .ok_or_else(rejected)?;
    let now: DateTime<Utc> = sqlx::query_scalar("SELECT clock_timestamp()")
        .fetch_one(&mut *tx)
        .await?;
    if session.revoked || !session.device || session.expires_at <= now {
        return Err(rejected());
    }
    if stored.used_at.is_some() {
        if stored.request_id == Some(input.request_id)
            && stored.retry_until.is_some_and(|expiry| expiry > now)
            && let Some(response) = stored.response
        {
            let response =
                security::decrypt(&response, &state.config.master_key).map_err(|_| {
                    ApiError(StatusCode::INTERNAL_SERVER_ERROR, "credential_read_failed")
                })?;
            let mut credential: DeviceCredential =
                serde_json::from_str(&response).map_err(|_| {
                    ApiError(StatusCode::INTERNAL_SERVER_ERROR, "credential_read_failed")
                })?;
            if credential.server_id != state.server_id
                || credential.session_id != session_id
                || session.token_hash != security::digest(&credential.access_token)
                || session.access_expires_at.is_none_or(|expiry| expiry <= now)
            {
                return Err(ApiError(StatusCode::CONFLICT, "device_credential_changed"));
            }
            credential.server_time = now;
            tx.commit().await?;
            return Ok(Json(credential));
        }
        sqlx::query("UPDATE sessions SET revoked=true,unlocked_until=NULL WHERE id=$1")
            .bind(session_id)
            .execute(&mut *tx)
            .await?;
        sqlx::query("UPDATE playback_sessions SET cancelled=true WHERE session_id=$1")
            .bind(session_id)
            .execute(&mut *tx)
            .await?;
        sqlx::query("INSERT INTO audit_events(account_id,action,object_id) SELECT account_id,'device_refresh_reused',id FROM sessions WHERE id=$1")
            .bind(session_id)
            .execute(&mut *tx)
            .await?;
        tx.commit().await?;
        return Err(ApiError(
            StatusCode::UNAUTHORIZED,
            "refresh_credential_reused",
        ));
    }
    if stored.expires_at <= now {
        return Err(rejected());
    }
    let access_token = security::token();
    sqlx::query("UPDATE device_refresh_credentials SET response=NULL WHERE session_id=$1 AND retry_until<=clock_timestamp() AND response IS NOT NULL")
        .bind(session_id)
        .execute(&mut *tx)
        .await?;
    let used = sqlx::query("UPDATE device_refresh_credentials SET used_at=clock_timestamp(),request_id=$2,retry_until=clock_timestamp()+interval '5 minutes' WHERE token_hash=$1 AND expires_at>clock_timestamp()")
        .bind(&hash)
        .bind(input.request_id)
        .execute(&mut *tx)
        .await?.rows_affected();
    if used != 1 {
        return Err(rejected());
    }
    let updated = sqlx::query("UPDATE sessions SET token_hash=$2,access_expires_at=LEAST(expires_at,clock_timestamp()+interval '15 minutes'),last_seen=clock_timestamp() WHERE id=$1 AND NOT revoked AND expires_at>clock_timestamp()")
        .bind(session_id)
        .bind(security::digest(&access_token))
        .execute(&mut *tx)
        .await?.rows_affected();
    if updated != 1 {
        return Err(rejected());
    }
    let credential = issue(&mut tx, state.server_id, session_id, access_token).await?;
    let response = serde_json::to_string(&credential)
        .map_err(|_| ApiError(StatusCode::INTERNAL_SERVER_ERROR, "credential_write_failed"))?;
    let response = security::encrypt(&response, &state.config.master_key)
        .map_err(|_| ApiError(StatusCode::INTERNAL_SERVER_ERROR, "credential_write_failed"))?;
    let finished = sqlx::query("UPDATE device_refresh_credentials SET response=$2 WHERE token_hash=$1 AND expires_at>clock_timestamp() AND EXISTS(SELECT 1 FROM sessions WHERE id=$3 AND NOT revoked AND expires_at>clock_timestamp())")
        .bind(&hash)
        .bind(response)
        .bind(session_id)
        .execute(&mut *tx)
        .await?.rows_affected();
    if finished != 1 {
        return Err(rejected());
    }
    tx.commit().await?;
    Ok(Json(credential))
}
