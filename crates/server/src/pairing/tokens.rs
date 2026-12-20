use super::clients::Client;
use crate::{
    AppState,
    auth::{self, DEVICE_ACCESS_HOURS, DEVICE_REFRESH_DAYS},
    error::{ApiError, ApiResult},
    security,
};
use axum::http::StatusCode;
use chrono::{DateTime, Utc};
use serde::{Deserialize, Serialize};
use sqlx::{FromRow, Postgres, Transaction};
use uuid::Uuid;

#[derive(Serialize, Deserialize)]
pub(crate) struct DeviceCredential {
    server_id: Uuid,
    session_id: Uuid,
    access_token: String,
    refresh_token: String,
    access_expires_at: DateTime<Utc>,
    refresh_expires_at: DateTime<Utc>,
    server_time: DateTime<Utc>,
    scope: String,
}

#[derive(Serialize, Deserialize, utoipa::ToSchema)]
#[schema(rename_all = "camelCase")]
pub struct DeviceTokens {
    pub access_token: String,
    pub token_type: String,
    pub expires_in: i64,
    pub refresh_token: String,
    pub refresh_expires_in: i64,
    pub scope: String,
    pub server_id: Uuid,
    pub session_id: Uuid,
}

impl From<DeviceCredential> for DeviceTokens {
    fn from(credential: DeviceCredential) -> Self {
        Self {
            expires_in: (credential.access_expires_at - credential.server_time).num_seconds(),
            refresh_expires_in: (credential.refresh_expires_at - credential.server_time)
                .num_seconds(),
            access_token: credential.access_token,
            token_type: "Bearer".into(),
            refresh_token: credential.refresh_token,
            scope: credential.scope,
            server_id: credential.server_id,
            session_id: credential.session_id,
        }
    }
}

#[derive(FromRow)]
struct StoredCredential {
    session_id: Uuid,
    expires_at: DateTime<Utc>,
    used_at: Option<DateTime<Utc>>,
    request_id: Option<Uuid>,
    retry_until: Option<DateTime<Utc>>,
    response: Option<String>,
}

#[derive(FromRow)]
struct CredentialSession {
    token_hash: Option<String>,
    expires_at: DateTime<Utc>,
    access_expires_at: DateTime<Utc>,
    revoked: bool,
    device: bool,
    client_id: Option<String>,
}

fn invalid_grant() -> ApiError {
    ApiError(StatusCode::BAD_REQUEST, "invalid_grant")
}

pub(crate) fn valid_token(token: &str) -> bool {
    token.len() == 64
        && token
            .bytes()
            .all(|byte| byte.is_ascii_digit() || (b'a'..=b'f').contains(&byte))
}

pub(crate) async fn issue(
    connection: &mut sqlx::PgConnection,
    server_id: Uuid,
    session_id: Uuid,
    access_token: String,
    client: Client,
) -> ApiResult<DeviceCredential> {
    let refresh_token = security::token();
    let (access_expires_at, refresh_expires_at, server_time): (
        DateTime<Utc>,
        DateTime<Utc>,
        DateTime<Utc>,
    ) = sqlx::query_as(
        "INSERT INTO refresh_credentials(token_hash,session_id,expires_at) SELECT $1,id,expires_at FROM sessions WHERE id=$2 AND NOT revoked AND expires_at>clock_timestamp() RETURNING (SELECT access_expires_at FROM sessions WHERE id=$2),expires_at,clock_timestamp()",
    )
    .bind(security::digest(&refresh_token))
    .bind(session_id)
    .fetch_optional(connection)
    .await?
    .ok_or_else(invalid_grant)?;
    Ok(DeviceCredential {
        server_id,
        session_id,
        access_token,
        refresh_token,
        access_expires_at,
        refresh_expires_at,
        server_time,
        scope: client.scope().into(),
    })
}

async fn replay(
    state: &AppState,
    session: &CredentialSession,
    session_id: Uuid,
    response: &str,
    now: DateTime<Utc>,
) -> ApiResult<DeviceCredential> {
    let unreadable = || ApiError(StatusCode::INTERNAL_SERVER_ERROR, "credential_read_failed");
    let response =
        security::decrypt(response, &state.config.master_key).map_err(|_| unreadable())?;
    let mut credential: DeviceCredential =
        serde_json::from_str(&response).map_err(|_| unreadable())?;
    if credential.server_id != state.server_id
        || credential.session_id != session_id
        || session.token_hash.as_deref() != Some(&security::digest(&credential.access_token))
        || session.access_expires_at <= now
    {
        return Err(invalid_grant());
    }
    credential.server_time = now;
    Ok(credential)
}

pub(crate) async fn rotate(
    state: &AppState,
    mut tx: Transaction<'_, Postgres>,
    client: Client,
    refresh_token: &str,
    request_id: Option<Uuid>,
) -> ApiResult<DeviceCredential> {
    let hash = security::digest(refresh_token);
    auth::throttle(state, "session_refresh", 1200).await?;
    auth::throttle(state, &format!("session_refresh:{hash}"), 20).await?;
    let session_id: Uuid =
        sqlx::query_scalar("SELECT session_id FROM refresh_credentials WHERE token_hash=$1")
            .bind(&hash)
            .fetch_optional(&mut *tx)
            .await?
            .ok_or_else(invalid_grant)?;
    let session: CredentialSession = sqlx::query_as(
        "SELECT token_hash,expires_at,access_expires_at,revoked,device,client_id FROM sessions WHERE id=$1 FOR UPDATE",
    )
    .bind(session_id)
    .fetch_optional(&mut *tx)
    .await?
    .ok_or_else(invalid_grant)?;
    let stored: StoredCredential = sqlx::query_as(
        "SELECT session_id,expires_at,used_at,request_id,retry_until,response FROM refresh_credentials WHERE token_hash=$1 FOR UPDATE",
    )
    .bind(&hash)
    .fetch_optional(&mut *tx)
    .await?
    .filter(|stored: &StoredCredential| stored.session_id == session_id)
    .ok_or_else(invalid_grant)?;
    let now: DateTime<Utc> = sqlx::query_scalar("SELECT clock_timestamp()")
        .fetch_one(&mut *tx)
        .await?;
    if session.revoked
        || !session.device
        || session.client_id.as_deref() != Some(client.id())
        || session.expires_at <= now
    {
        return Err(invalid_grant());
    }
    if stored.used_at.is_some() {
        if let Some(request_id) = request_id
            && stored.request_id == Some(request_id)
            && stored.retry_until.is_some_and(|expiry| expiry > now)
            && let Some(response) = stored.response.as_deref()
        {
            let credential = replay(state, &session, session_id, response, now).await?;
            tx.commit().await?;
            return Ok(credential);
        }
        sqlx::query("UPDATE sessions SET revoked=true,unlocked_until=NULL WHERE id=$1")
            .bind(session_id)
            .execute(&mut *tx)
            .await?;
        sqlx::query("UPDATE playback_sessions SET cancelled=true WHERE session_id=$1")
            .bind(session_id)
            .execute(&mut *tx)
            .await?;
        sqlx::query("INSERT INTO audit_events(account_id,action,object_id) SELECT account_id,'refresh_credential_reused',id FROM sessions WHERE id=$1")
            .bind(session_id)
            .execute(&mut *tx)
            .await?;
        tx.commit().await?;
        return Err(invalid_grant());
    }
    if stored.expires_at <= now {
        return Err(invalid_grant());
    }
    let access_token = security::token();
    sqlx::query("UPDATE refresh_credentials SET response=NULL WHERE session_id=$1 AND retry_until<=clock_timestamp() AND response IS NOT NULL")
        .bind(session_id)
        .execute(&mut *tx)
        .await?;
    let used = sqlx::query("UPDATE refresh_credentials SET used_at=clock_timestamp(),request_id=$2,retry_until=clock_timestamp()+interval '5 minutes' WHERE token_hash=$1 AND expires_at>clock_timestamp()")
        .bind(&hash)
        .bind(request_id)
        .execute(&mut *tx)
        .await?
        .rows_affected();
    if used != 1 {
        return Err(invalid_grant());
    }
    let updated = sqlx::query("UPDATE sessions SET token_hash=$2,expires_at=clock_timestamp()+make_interval(days=>$3),access_expires_at=clock_timestamp()+make_interval(hours=>$4),last_seen=clock_timestamp() WHERE id=$1 AND NOT revoked AND expires_at>clock_timestamp()")
        .bind(session_id)
        .bind(security::digest(&access_token))
        .bind(DEVICE_REFRESH_DAYS)
        .bind(DEVICE_ACCESS_HOURS)
        .execute(&mut *tx)
        .await?
        .rows_affected();
    if updated != 1 {
        return Err(invalid_grant());
    }
    let credential = issue(&mut tx, state.server_id, session_id, access_token, client).await?;
    let unwritable = || ApiError(StatusCode::INTERNAL_SERVER_ERROR, "credential_write_failed");
    let response = serde_json::to_string(&credential).map_err(|_| unwritable())?;
    let response =
        security::encrypt(&response, &state.config.master_key).map_err(|_| unwritable())?;
    let finished = sqlx::query("UPDATE refresh_credentials SET response=$2 WHERE token_hash=$1 AND expires_at>clock_timestamp() AND EXISTS(SELECT 1 FROM sessions WHERE id=$3 AND NOT revoked AND expires_at>clock_timestamp())")
        .bind(&hash)
        .bind(response)
        .bind(session_id)
        .execute(&mut *tx)
        .await?
        .rows_affected();
    if finished != 1 {
        return Err(invalid_grant());
    }
    tx.commit().await?;
    Ok(credential)
}
