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

#[derive(Clone, Deserialize, serde::Serialize, utoipa::ToSchema)]
#[serde(tag = "mode", rename_all = "snake_case")]
pub enum DeviceAccess {
    Personal {
        account: Uuid,
    },
    Shared {
        #[schema(max_items = 32)]
        viewers: Vec<Uuid>,
    },
}

#[derive(Clone, Deserialize, utoipa::ToSchema, serde::Serialize)]
#[schema(rename_all = "camelCase")]
#[serde(deny_unknown_fields)]
pub struct DeviceConfiguration {
    #[schema(max_length = 80)]
    name: String,
    access: DeviceAccess,
}

#[utoipa::path(
    patch,
    path = "/devices/{id}",
    operation_id = "update_device",
    tag = "devices",
    summary = "Change a device",
    description = "Renames a device or changes whether it is shared or used for administration.",
    params(("id" = Uuid, Path)),
    request_body = DeviceConfiguration,
    responses((status = 200, description = "OK", body = DeviceConfiguration)),
    extensions(("x-pureportal" = json!({"mcp": "catalog", "area": "household"})))
)]
pub async fn update(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(id): Path<Uuid>,
    Json(input): Json<DeviceConfiguration>,
) -> ApiResult<Json<DeviceConfiguration>> {
    let saved = input.clone();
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
        DeviceAccess::Personal { account } => {
            let reset = was_shared || owner != account;
            personal(&mut tx, id, account, reset).await?;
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
    Ok(Json(saved))
}

async fn personal(
    tx: &mut Transaction<'_, Postgres>,
    id: Uuid,
    account: Uuid,
    reset: bool,
) -> ApiResult<()> {
    let profile: Option<Uuid> = sqlx::query_scalar("SELECT id FROM profiles WHERE account_id=$1")
        .bind(account)
        .fetch_optional(&mut **tx)
        .await?;
    let profile = profile.ok_or(ApiError(StatusCode::BAD_REQUEST, "invalid_account"))?;
    sqlx::query("DELETE FROM shared_device_viewers WHERE session_id=$1")
        .bind(id)
        .execute(&mut **tx)
        .await?;
    sqlx::query("UPDATE sessions SET account_id=$2,profile_id=$3,shared=false,locked=locked OR $4,unlocked_until=CASE WHEN $4 THEN NULL ELSE unlocked_until END,settings_until=CASE WHEN $4 THEN NULL ELSE settings_until END WHERE id=$1")
        .bind(id)
        .bind(account)
        .bind(profile)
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
