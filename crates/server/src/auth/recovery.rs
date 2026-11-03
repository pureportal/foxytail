use crate::{
    AppState,
    error::{ApiError, ApiResult},
    security,
};
use axum::http::StatusCode;
use uuid::Uuid;

pub async fn reset_password(state: &AppState, username: &str, password: String) -> ApiResult<Uuid> {
    if username.trim().is_empty() || username.len() > 64 || password.len() > 1024 {
        return Err(ApiError(StatusCode::BAD_REQUEST, "invalid_account"));
    }
    if password.chars().count() < state.config.password_min_length {
        return Err(ApiError(StatusCode::BAD_REQUEST, "password_too_short"));
    }
    let hash = tokio::task::spawn_blocking(move || security::hash_password(&password))
        .await
        .map_err(|_| ApiError(StatusCode::INTERNAL_SERVER_ERROR, "password_hash_failed"))?
        .map_err(|_| ApiError(StatusCode::INTERNAL_SERVER_ERROR, "password_hash_failed"))?;
    let mut tx = state.db.begin().await?;
    sqlx::query("SELECT id FROM pairing_policy WHERE id FOR UPDATE")
        .execute(&mut *tx)
        .await?;
    let account: Option<Uuid> =
        sqlx::query_scalar("SELECT id FROM accounts WHERE username=$1 FOR UPDATE")
            .bind(username)
            .fetch_optional(&mut *tx)
            .await?;
    let account = account.ok_or(ApiError(StatusCode::NOT_FOUND, "account_not_found"))?;
    sqlx::query("UPDATE accounts SET password_hash=$1 WHERE id=$2")
        .bind(hash)
        .bind(account)
        .execute(&mut *tx)
        .await?;
    sqlx::query("UPDATE pairing_invitations SET cancelled=true WHERE account_id=$1")
        .bind(account)
        .execute(&mut *tx)
        .await?;
    sqlx::query("UPDATE pairing SET status='cancelled',actor_profile_id=NULL WHERE invitation_id IN (SELECT id FROM pairing_invitations WHERE account_id=$1) AND status IN ('pending','approved')")
        .bind(account)
        .execute(&mut *tx)
        .await?;
    sqlx::query("UPDATE pairing SET status='cancelled',actor_profile_id=NULL WHERE account_id=$1 AND status='approved'")
        .bind(account)
        .execute(&mut *tx)
        .await?;
    sqlx::query("UPDATE sessions SET revoked=true,unlocked_until=NULL WHERE account_id=$1")
        .bind(account)
        .execute(&mut *tx)
        .await?;
    sqlx::query("UPDATE playback_sessions ps SET cancelled=true FROM sessions s WHERE s.id=ps.session_id AND s.account_id=$1")
        .bind(account)
        .execute(&mut *tx)
        .await?;
    tx.commit().await?;
    Ok(account)
}
