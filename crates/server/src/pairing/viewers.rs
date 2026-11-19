use crate::{
    AppState, auth,
    error::{ApiError, ApiResult},
};
use axum::{
    Json,
    extract::{Path, State},
    http::{HeaderMap, StatusCode},
};
use serde::Deserialize;
use uuid::Uuid;

#[derive(Deserialize, utoipa::ToSchema)]
#[serde(deny_unknown_fields)]
pub struct DeviceViewers {
    accounts: Vec<Uuid>,
}

#[utoipa::path(put, path = "/api/v1/devices/{id}/viewers", operation_id = "pairing_update_viewers", tag = "pairing", request_body = DeviceViewers, params(("id" = Uuid, Path)), responses((status = 204), (status = "default", body = crate::api::models::Error)), security(("bearer" = []), ("cookie" = [], "csrf" = [])))]
pub async fn update(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(id): Path<Uuid>,
    Json(input): Json<DeviceViewers>,
) -> ApiResult<StatusCode> {
    let identity = auth::authenticate(&state, &headers).await?;
    identity.require_personal()?;
    identity.require_admin()?;
    let mut accounts = input.accounts;
    accounts.sort_unstable();
    accounts.dedup();
    let mut tx = state.db.begin().await?;
    let known: i64 = sqlx::query_scalar("SELECT count(*) FROM accounts WHERE id=ANY($1)")
        .bind(&accounts)
        .fetch_one(&mut *tx)
        .await?;
    if accounts.is_empty() || accounts.len() > 32 || known as usize != accounts.len() {
        return Err(ApiError(StatusCode::BAD_REQUEST, "invalid_viewers"));
    }
    let shared: Option<Uuid> = sqlx::query_scalar(
        "SELECT id FROM sessions WHERE id=$1 AND shared AND NOT revoked AND expires_at>now() FOR UPDATE",
    )
    .bind(id)
    .fetch_optional(&mut *tx)
    .await?;
    shared.ok_or(ApiError(StatusCode::NOT_FOUND, "unavailable"))?;
    sqlx::query("DELETE FROM shared_device_viewers WHERE session_id=$1")
        .bind(id)
        .execute(&mut *tx)
        .await?;
    sqlx::query(
        "INSERT INTO shared_device_viewers(session_id,account_id) SELECT $1,unnest($2::uuid[])",
    )
    .bind(id)
    .bind(&accounts)
    .execute(&mut *tx)
    .await?;
    let removed = sqlx::query("UPDATE sessions s SET account_id=$2,profile_id=p.id,locked=true,unlocked_until=NULL,settings_until=NULL FROM profiles p WHERE s.id=$1 AND p.account_id=$2 AND (s.account_id<>ALL($3) OR EXISTS(SELECT 1 FROM session_party sp WHERE sp.session_id=s.id AND sp.account_id<>ALL($3)))")
        .bind(id)
        .bind(accounts[0])
        .bind(&accounts)
        .execute(&mut *tx)
        .await?
        .rows_affected();
    if removed > 0 {
        sqlx::query("DELETE FROM session_party WHERE session_id=$1")
            .bind(id)
            .execute(&mut *tx)
            .await?;
        sqlx::query("UPDATE playback_sessions SET cancelled=true WHERE session_id=$1")
            .bind(id)
            .execute(&mut *tx)
            .await?;
    }
    tx.commit().await?;
    Ok(StatusCode::NO_CONTENT)
}
