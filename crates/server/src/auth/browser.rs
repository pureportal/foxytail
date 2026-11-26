use super::{Identity, insert_session, refresh, session_token};
use crate::{AppState, error::ApiResult, security};
use axum::http::{HeaderMap, header};
use sqlx::PgConnection;
use uuid::Uuid;

pub(super) fn browser_key(headers: &HeaderMap) -> String {
    headers
        .get_all(header::COOKIE)
        .iter()
        .filter_map(|value| value.to_str().ok())
        .flat_map(|value| value.split(';'))
        .find_map(|value| value.trim().strip_prefix("media_browser="))
        .filter(|value| {
            value.len() == 64
                && value
                    .bytes()
                    .all(|byte| byte.is_ascii_digit() || (b'a'..=b'f').contains(&byte))
        })
        .map(str::to_owned)
        .unwrap_or_else(security::token)
}

fn user_agent(headers: &HeaderMap) -> Option<&str> {
    headers
        .get(header::USER_AGENT)
        .and_then(|value| value.to_str().ok())
        .map(str::trim)
        .filter(|value| !value.is_empty() && value.len() <= 1024)
}

pub(super) async fn insert_browser_session(
    connection: &mut PgConnection,
    server_id: Uuid,
    account: Uuid,
    profile: Uuid,
    headers: &HeaderMap,
    browser_key: &str,
) -> ApiResult<refresh::DeviceCredential> {
    let key_hash = security::digest(browser_key);
    sqlx::query("SELECT pg_advisory_xact_lock(hashtextextended($1, 0))")
        .bind(format!("browser:{account}:{key_hash}"))
        .execute(&mut *connection)
        .await?;
    sqlx::query("UPDATE sessions SET revoked=true,unlocked_until=NULL WHERE account_id=$1 AND NOT device AND NOT revoked AND (browser_key_hash=$2 OR token_hash=$3)")
        .bind(account)
        .bind(&key_hash)
        .bind(session_token(headers).map(security::digest))
        .execute(&mut *connection)
        .await?;
    let (token, session) = insert_session(connection, account, profile, "Browser", false).await?;
    sqlx::query("UPDATE sessions SET browser_key_hash=$2,user_agent=$3 WHERE id=$1")
        .bind(session)
        .bind(key_hash)
        .bind(user_agent(headers))
        .execute(&mut *connection)
        .await?;
    refresh::issue(connection, server_id, session, token).await
}

pub(super) async fn record_activity(
    state: &AppState,
    headers: &HeaderMap,
    identity: &Identity,
) -> ApiResult<()> {
    sqlx::query("UPDATE sessions SET last_seen=clock_timestamp(),user_agent=COALESCE($2,user_agent) WHERE id=$1 AND NOT revoked AND (last_seen<clock_timestamp()-interval '1 minute' OR ($2::text IS NOT NULL AND user_agent IS DISTINCT FROM $2))")
        .bind(identity.session_id)
        .bind(user_agent(headers))
        .execute(&state.db)
        .await?;
    Ok(())
}
