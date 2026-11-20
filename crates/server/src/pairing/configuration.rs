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
use sqlx::{Postgres, Transaction};
use uuid::Uuid;

const MAX_VIEWERS: usize = 32;

#[derive(Deserialize, utoipa::ToSchema)]
#[serde(tag = "mode", rename_all = "snake_case")]
pub enum DeviceAccess {
    Personal { account: Uuid, administration: bool },
    Shared { viewers: Vec<Uuid> },
}

#[derive(Deserialize, utoipa::ToSchema)]
#[serde(deny_unknown_fields)]
pub struct DeviceConfiguration {
    name: String,
    access: DeviceAccess,
}

#[utoipa::path(put, path = "/api/v1/devices/{id}", operation_id = "pairing_configure_device", tag = "pairing", request_body = DeviceConfiguration, params(("id" = Uuid, Path)), responses((status = 204), (status = "default", body = crate::api::models::Error)), security(("bearer" = []), ("cookie" = [], "csrf" = [])))]
pub async fn update(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(id): Path<Uuid>,
    Json(input): Json<DeviceConfiguration>,
) -> ApiResult<StatusCode> {
    let identity = auth::authenticate(&state, &headers).await?;
    identity.require_personal()?;
    identity.require_admin()?;
    super::validate_device_name(&input.name)?;
    let mut tx = state.db.begin().await?;
    let current: Option<(Uuid, bool)> = sqlx::query_as(
        "SELECT account_id,shared FROM sessions WHERE id=$1 AND device AND NOT revoked AND expires_at>now() FOR UPDATE",
    )
    .bind(id)
    .fetch_optional(&mut *tx)
    .await?;
    let (owner, was_shared) = current.ok_or(ApiError(StatusCode::NOT_FOUND, "unavailable"))?;
    sqlx::query("UPDATE sessions SET device_name=$2 WHERE id=$1")
        .bind(id)
        .bind(input.name.trim())
        .execute(&mut *tx)
        .await?;
    let reset = match input.access {
        DeviceAccess::Personal {
            account,
            administration,
        } => {
            let reset = was_shared || owner != account;
            personal(&mut tx, id, account, administration, reset).await?;
            reset
        }
        DeviceAccess::Shared { viewers } => {
            shared_viewers(&mut tx, id, was_shared, viewers).await?
        }
    };
    if reset {
        sqlx::query("DELETE FROM session_party WHERE session_id=$1")
            .bind(id)
            .execute(&mut *tx)
            .await?;
        sqlx::query("UPDATE playback_sessions SET cancelled=true WHERE session_id=$1")
            .bind(id)
            .execute(&mut *tx)
            .await?;
    }
    sqlx::query(
        "INSERT INTO audit_events(account_id,action,object_id) VALUES($1,'device_configured',$2)",
    )
    .bind(identity.account_id)
    .bind(id)
    .execute(&mut *tx)
    .await?;
    tx.commit().await?;
    Ok(StatusCode::NO_CONTENT)
}

async fn personal(
    tx: &mut Transaction<'_, Postgres>,
    id: Uuid,
    account: Uuid,
    administration: bool,
    reset: bool,
) -> ApiResult<()> {
    let owner: Option<(Uuid, bool)> = sqlx::query_as(
        "SELECT p.id,a.admin FROM accounts a JOIN profiles p ON p.account_id=a.id WHERE a.id=$1",
    )
    .bind(account)
    .fetch_optional(&mut **tx)
    .await?;
    let (profile, admin) = owner.ok_or(ApiError(StatusCode::BAD_REQUEST, "invalid_account"))?;
    if administration && !admin {
        return Err(ApiError(
            StatusCode::BAD_REQUEST,
            "administration_requires_admin",
        ));
    }
    sqlx::query("DELETE FROM shared_device_viewers WHERE session_id=$1")
        .bind(id)
        .execute(&mut **tx)
        .await?;
    sqlx::query("UPDATE sessions SET account_id=$2,profile_id=$3,administration=$4,shared=false,locked=locked OR $5,unlocked_until=CASE WHEN $5 THEN NULL ELSE unlocked_until END,settings_until=CASE WHEN $5 THEN NULL ELSE settings_until END WHERE id=$1")
        .bind(id)
        .bind(account)
        .bind(profile)
        .bind(administration)
        .bind(reset)
        .execute(&mut **tx)
        .await?;
    Ok(())
}

async fn shared_viewers(
    tx: &mut Transaction<'_, Postgres>,
    id: Uuid,
    was_shared: bool,
    mut viewers: Vec<Uuid>,
) -> ApiResult<bool> {
    viewers.sort_unstable();
    viewers.dedup();
    let known: i64 = sqlx::query_scalar("SELECT count(*) FROM accounts WHERE id=ANY($1)")
        .bind(&viewers)
        .fetch_one(&mut **tx)
        .await?;
    if viewers.is_empty() || viewers.len() > MAX_VIEWERS || known as usize != viewers.len() {
        return Err(ApiError(StatusCode::BAD_REQUEST, "invalid_viewers"));
    }
    sqlx::query("DELETE FROM shared_device_viewers WHERE session_id=$1")
        .bind(id)
        .execute(&mut **tx)
        .await?;
    sqlx::query(
        "INSERT INTO shared_device_viewers(session_id,account_id) SELECT $1,unnest($2::uuid[])",
    )
    .bind(id)
    .bind(&viewers)
    .execute(&mut **tx)
    .await?;
    let removed = sqlx::query("UPDATE sessions s SET account_id=$2,profile_id=p.id,administration=false,shared=true,locked=true,unlocked_until=NULL,settings_until=NULL FROM profiles p WHERE s.id=$1 AND p.account_id=$2 AND (NOT $4 OR s.account_id<>ALL($3) OR EXISTS(SELECT 1 FROM session_party sp WHERE sp.session_id=s.id AND sp.account_id<>ALL($3)))")
        .bind(id)
        .bind(viewers[0])
        .bind(&viewers)
        .bind(was_shared)
        .execute(&mut **tx)
        .await?
        .rows_affected();
    Ok(removed > 0)
}
