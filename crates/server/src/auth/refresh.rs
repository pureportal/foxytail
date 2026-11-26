use crate::{
    AppState,
    error::{ApiError, ApiResult},
    security,
};
use axum::{
    extract::State,
    http::{HeaderMap, StatusCode, header},
    response::{IntoResponse, Response},
};
use chrono::{DateTime, Utc};
use serde::{Deserialize, Serialize};
use sqlx::{FromRow, Postgres, Transaction};
use uuid::Uuid;

pub(crate) const ACCESS_HOURS: i32 = 24;
pub(crate) const REFRESH_DAYS: i32 = 28;
const REFRESH_COOKIE: &str = "media_refresh";
const REFRESH_PATH: &str = "/api/v1/auth/refresh";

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

pub(crate) enum Holder {
    Device(Uuid),
    Browser,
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
    token_hash: String,
    expires_at: DateTime<Utc>,
    access_expires_at: DateTime<Utc>,
    revoked: bool,
    device: bool,
}

fn rejected() -> ApiError {
    ApiError(StatusCode::UNAUTHORIZED, "sign_in_required")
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

pub(crate) async fn rotate(
    state: &AppState,
    mut tx: Transaction<'_, Postgres>,
    refresh_token: &str,
    holder: Holder,
) -> ApiResult<DeviceCredential> {
    let hash = security::digest(refresh_token);
    super::throttle(state, "session_refresh", 1200).await?;
    super::throttle(state, &format!("session_refresh:{hash}"), 20).await?;
    let session_id: Uuid =
        sqlx::query_scalar("SELECT session_id FROM refresh_credentials WHERE token_hash=$1")
            .bind(&hash)
            .fetch_optional(&mut *tx)
            .await?
            .ok_or_else(rejected)?;
    let session: CredentialSession = sqlx::query_as(
        "SELECT token_hash,expires_at,access_expires_at,revoked,device FROM sessions WHERE id=$1 FOR UPDATE",
    )
    .bind(session_id)
    .fetch_optional(&mut *tx)
    .await?
    .ok_or_else(rejected)?;
    let stored: StoredCredential = sqlx::query_as(
        "SELECT session_id,expires_at,used_at,request_id,retry_until,response FROM refresh_credentials WHERE token_hash=$1 FOR UPDATE",
    )
    .bind(&hash)
    .fetch_optional(&mut *tx)
    .await?
    .filter(|stored: &StoredCredential| stored.session_id == session_id)
    .ok_or_else(rejected)?;
    let now: DateTime<Utc> = sqlx::query_scalar("SELECT clock_timestamp()")
        .fetch_one(&mut *tx)
        .await?;
    let request_id = match holder {
        Holder::Device(request_id) => request_id,
        Holder::Browser => Uuid::new_v4(),
    };
    if session.revoked
        || session.device != matches!(holder, Holder::Device(_))
        || session.expires_at <= now
    {
        return Err(rejected());
    }
    if stored.used_at.is_some() {
        let replayable = match holder {
            Holder::Device(request_id) => stored.request_id == Some(request_id),
            Holder::Browser => true,
        };
        if replayable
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
                || session.access_expires_at <= now
            {
                return Err(ApiError(StatusCode::CONFLICT, "device_credential_changed"));
            }
            credential.server_time = now;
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
        return Err(ApiError(
            StatusCode::UNAUTHORIZED,
            "refresh_credential_reused",
        ));
    }
    if stored.expires_at <= now {
        return Err(rejected());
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
        .await?.rows_affected();
    if used != 1 {
        return Err(rejected());
    }
    let updated = sqlx::query("UPDATE sessions SET token_hash=$2,expires_at=clock_timestamp()+make_interval(days=>$3),access_expires_at=clock_timestamp()+make_interval(hours=>$4),last_seen=clock_timestamp() WHERE id=$1 AND NOT revoked AND expires_at>clock_timestamp()")
        .bind(session_id)
        .bind(security::digest(&access_token))
        .bind(REFRESH_DAYS)
        .bind(ACCESS_HOURS)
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
    let finished = sqlx::query("UPDATE refresh_credentials SET response=$2 WHERE token_hash=$1 AND expires_at>clock_timestamp() AND EXISTS(SELECT 1 FROM sessions WHERE id=$3 AND NOT revoked AND expires_at>clock_timestamp())")
        .bind(&hash)
        .bind(response)
        .bind(session_id)
        .execute(&mut *tx)
        .await?.rows_affected();
    if finished != 1 {
        return Err(rejected());
    }
    tx.commit().await?;
    Ok(credential)
}

pub(crate) fn session_cookies(
    state: &AppState,
    headers: &HeaderMap,
    access_token: &str,
    refresh_token: &str,
) -> [String; 2] {
    let secure = if state.config.secure_cookies(headers) {
        "; Secure"
    } else {
        ""
    };
    let access_age = i64::from(ACCESS_HOURS) * 3600;
    let refresh_age = i64::from(REFRESH_DAYS) * 86400;
    [
        format!(
            "media_session={access_token}; Path=/; HttpOnly; SameSite=Strict; Max-Age={access_age}{secure}"
        ),
        format!(
            "{REFRESH_COOKIE}={refresh_token}; Path={REFRESH_PATH}; HttpOnly; SameSite=Strict; Max-Age={refresh_age}{secure}"
        ),
    ]
}

pub(crate) fn cleared_cookies() -> [String; 2] {
    [
        "media_session=; Path=/; HttpOnly; SameSite=Strict; Max-Age=0".to_owned(),
        format!("{REFRESH_COOKIE}=; Path={REFRESH_PATH}; HttpOnly; SameSite=Strict; Max-Age=0"),
    ]
}

pub(crate) fn with_cookies(mut response: Response, cookies: [String; 2]) -> Response {
    for cookie in cookies {
        response
            .headers_mut()
            .append(header::SET_COOKIE, cookie.parse().unwrap());
    }
    response
}

fn refresh_cookie(headers: &HeaderMap) -> Option<&str> {
    headers
        .get_all(header::COOKIE)
        .iter()
        .filter_map(|value| value.to_str().ok())
        .flat_map(|value| value.split(';'))
        .filter_map(|value| value.trim().strip_prefix(REFRESH_COOKIE)?.strip_prefix('='))
        .find(|token| valid_token(token))
}

#[utoipa::path(post, path = "/api/v1/auth/refresh", operation_id = "auth_refresh", tag = "auth", responses((status = 204), (status = "default", body = crate::api::models::Error)), security(()))]
pub async fn refresh(State(state): State<AppState>, headers: HeaderMap) -> ApiResult<Response> {
    let token = refresh_cookie(&headers).ok_or_else(rejected)?;
    let tx = state.db.begin().await?;
    let credential = rotate(&state, tx, token, Holder::Browser).await?;
    Ok(with_cookies(
        StatusCode::NO_CONTENT.into_response(),
        session_cookies(
            &state,
            &headers,
            &credential.access_token,
            &credential.refresh_token,
        ),
    ))
}
