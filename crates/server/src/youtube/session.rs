use super::google;
use crate::{
    AppState, auth,
    error::{ApiError, ApiResult},
    security,
};
use axum::http::StatusCode;
use chrono::{DateTime, Duration, Utc};
use uuid::Uuid;

pub(super) struct Credentials {
    pub client_id: String,
    pub client_secret: String,
}

pub(super) fn seal(state: &AppState, value: &str) -> ApiResult<String> {
    security::encrypt(value, &state.config.master_key)
        .map_err(|_| ApiError(StatusCode::INTERNAL_SERVER_ERROR, "encryption_failed"))
}

pub(super) fn open_secret(state: &AppState, value: &str) -> ApiResult<String> {
    security::decrypt(value, &state.config.master_key)
        .map_err(|_| ApiError(StatusCode::INTERNAL_SERVER_ERROR, "decryption_failed"))
}

pub(super) async fn credentials(state: &AppState) -> ApiResult<Option<Credentials>> {
    let row: Option<(String, String)> =
        sqlx::query_as("SELECT client_id,encrypted_client_secret FROM youtube_settings WHERE id")
            .fetch_optional(&state.db)
            .await?;
    row.map(|(client_id, secret)| {
        Ok(Credentials {
            client_id,
            client_secret: open_secret(state, &secret)?,
        })
    })
    .transpose()
}

pub(super) async fn required_credentials(state: &AppState) -> ApiResult<Credentials> {
    credentials(state)
        .await?
        .ok_or(ApiError(StatusCode::CONFLICT, "youtube_not_configured"))
}

pub(super) fn signed_out() -> ApiError {
    ApiError(StatusCode::FORBIDDEN, "youtube_signed_out")
}

pub(super) fn token_expiry(seconds: i64) -> DateTime<Utc> {
    Utc::now() + Duration::seconds(seconds.clamp(60, 86_400))
}

pub(super) struct Session {
    pub token: String,
    pub profile_id: Uuid,
    connection: i64,
}

impl Session {
    pub fn personal(&self, name: &str) -> String {
        format!("profile:{}:{}:{name}", self.profile_id, self.connection)
    }
}

type AccountRow = (String, String, DateTime<Utc>, DateTime<Utc>);

pub(super) async fn open(state: &AppState, identity: &auth::Identity) -> ApiResult<Session> {
    identity.require_grown_up()?;
    let row: Option<AccountRow> = sqlx::query_as("SELECT encrypted_access_token,encrypted_refresh_token,access_expires_at,connected_at FROM youtube_accounts WHERE profile_id=$1")
        .bind(identity.profile_id)
        .fetch_optional(&state.db)
        .await?;
    let (access, refresh, expires_at, connected_at) = row.ok_or_else(signed_out)?;
    let connection = connected_at.timestamp_micros();
    if expires_at > Utc::now() + Duration::seconds(60) {
        return Ok(Session {
            token: open_secret(state, &access)?,
            profile_id: identity.profile_id,
            connection,
        });
    }
    let credentials = required_credentials(state).await?;
    let renewed = google::refresh(
        &credentials.client_id,
        &credentials.client_secret,
        &open_secret(state, &refresh)?,
    )
    .await?;
    let Some(tokens) = renewed else {
        sqlx::query("DELETE FROM youtube_accounts WHERE profile_id=$1")
            .bind(identity.profile_id)
            .execute(&state.db)
            .await?;
        return Err(signed_out());
    };
    sqlx::query("UPDATE youtube_accounts SET encrypted_access_token=$2,access_expires_at=$3 WHERE profile_id=$1")
        .bind(identity.profile_id)
        .bind(seal(state, &tokens.access_token)?)
        .bind(token_expiry(tokens.expires_in))
        .execute(&state.db)
        .await?;
    Ok(Session {
        token: tokens.access_token,
        profile_id: identity.profile_id,
        connection,
    })
}
