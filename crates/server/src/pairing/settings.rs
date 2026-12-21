use crate::{
    AppState,
    auth::{self, DeviceSettingsAccess, Identity},
    error::{ApiError, ApiResult},
};
use axum::{
    Json,
    extract::{Path, State},
    http::{HeaderMap, StatusCode},
};
use sqlx::{FromRow, PgConnection, types::Json as Stored};
use uuid::Uuid;

pub mod sections;

use sections::{DevicePlatform, DeviceSettings, DeviceSettingsReport, DeviceSettingsSections};

#[derive(FromRow)]
struct Saved {
    platform: DevicePlatform,
    revision: i64,
    settings: Stored<DeviceSettingsSections>,
    buffer_limited: bool,
}

impl From<Saved> for DeviceSettings {
    fn from(saved: Saved) -> Self {
        Self {
            platform: saved.platform,
            revision: saved.revision,
            settings: saved.settings.0,
            buffer_limited: saved.buffer_limited,
        }
    }
}

const SAVED: &str = "SELECT platform,revision,settings,buffer_limited_at IS NOT NULL buffer_limited FROM device_settings WHERE session_id=$1";

async fn saved(connection: &mut PgConnection, session: Uuid) -> ApiResult<Option<Saved>> {
    Ok(
        sqlx::query_as(sqlx::AssertSqlSafe(format!("{SAVED} FOR UPDATE")))
            .bind(session)
            .fetch_optional(connection)
            .await?,
    )
}

async fn store(
    connection: &mut PgConnection,
    session: Uuid,
    platform: DevicePlatform,
    settings: &DeviceSettingsSections,
) -> ApiResult<DeviceSettings> {
    let saved: Saved = sqlx::query_as("INSERT INTO device_settings(session_id,platform,settings,buffer_limited_at) VALUES($1,$2,$3,NULL) ON CONFLICT(session_id) DO UPDATE SET platform=$2,settings=$3,revision=device_settings.revision+1,updated_at=now(),buffer_limited_at=CASE WHEN $4 THEN device_settings.buffer_limited_at END RETURNING platform,revision,settings,buffer_limited_at IS NOT NULL buffer_limited")
        .bind(session)
        .bind(platform)
        .bind(Stored(settings))
        .bind(settings.keeps_media_behind())
        .fetch_one(connection)
        .await?;
    Ok(saved.into())
}

async fn require_paired(connection: &mut PgConnection, identity: &Identity) -> ApiResult<()> {
    let paired: bool = sqlx::query_scalar("SELECT device FROM sessions WHERE id=$1")
        .bind(identity.session_id)
        .fetch_one(connection)
        .await?;
    if paired {
        Ok(())
    } else {
        Err(ApiError(StatusCode::FORBIDDEN, "paired_device_required"))
    }
}

#[utoipa::path(
    get,
    path = "/device-settings/current",
    operation_id = "get_current_device_settings",
    tag = "devices",
    summary = "Get this device's settings",
    description = "Returns the settings set for the calling device.",
    responses((status = 200, description = "OK", body = Option<DeviceSettings>)),
    extensions(("x-pureportal" = json!({"mcp": "excluded", "area": "household", "reason": "Changes the caller's own device session"})))
)]
pub async fn current(
    State(state): State<AppState>,
    headers: HeaderMap,
) -> ApiResult<Json<Option<DeviceSettings>>> {
    let identity = auth::authenticate(&state, &headers).await?;
    let mut connection = state.db.acquire().await?;
    require_paired(&mut connection, &identity).await?;
    let found: Option<Saved> = sqlx::query_as(SAVED)
        .bind(identity.session_id)
        .fetch_optional(&mut *connection)
        .await?;
    Ok(Json(found.map(Into::into)))
}

#[utoipa::path(
    put,
    path = "/device-settings/current",
    operation_id = "report_device_settings",
    tag = "devices",
    summary = "Report this device's settings",
    description = "Reports the calling device's capabilities and settings.",
    request_body = DeviceSettingsReport,
    responses((status = 200, description = "OK", body = DeviceSettings)),
    extensions(("x-pureportal" = json!({"mcp": "excluded", "area": "household", "reason": "Changes the caller's own device session"})))
)]
pub async fn report(
    State(state): State<AppState>,
    headers: HeaderMap,
    Json(input): Json<DeviceSettingsReport>,
) -> ApiResult<Json<DeviceSettings>> {
    let identity = auth::authenticate(&state, &headers).await?;
    if input.settings.is_empty() {
        return Err(ApiError(StatusCode::BAD_REQUEST, "invalid_device_settings"));
    }
    input.settings.validate(input.platform)?;
    let mut tx = state.db.begin().await?;
    require_paired(&mut tx, &identity).await?;
    let current = saved(&mut tx, identity.session_id)
        .await?
        .map(|saved| saved.settings.0)
        .unwrap_or_default();
    if identity.device_settings != DeviceSettingsAccess::Open
        && !current.missing_all_of(&input.settings)
    {
        return Err(ApiError(StatusCode::FORBIDDEN, "approval_required"));
    }
    let merged = current.merged(input.settings);
    let document = store(&mut tx, identity.session_id, input.platform, &merged).await?;
    tx.commit().await?;
    Ok(Json(document))
}

#[utoipa::path(
    get,
    path = "/devices/{id}/settings",
    operation_id = "get_device_settings",
    tag = "devices",
    summary = "Get a device's settings",
    description = "Returns the playback and display settings a device reported and those set for it.",
    params(("id" = Uuid, Path)),
    responses((status = 200, description = "OK", body = DeviceSettings)),
    extensions(("x-pureportal" = json!({"mcp": "catalog", "area": "household"})))
)]
pub async fn inspect(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(id): Path<Uuid>,
) -> ApiResult<Json<DeviceSettings>> {
    let identity = auth::authenticate(&state, &headers).await?;
    identity.require_personal()?;
    identity.require_admin()?;
    let found: Option<Saved> = sqlx::query_as("SELECT d.platform,d.revision,d.settings,d.buffer_limited_at IS NOT NULL buffer_limited FROM device_settings d JOIN sessions s ON s.id=d.session_id WHERE d.session_id=$1 AND s.device AND NOT s.revoked AND s.expires_at>now()")
        .bind(id)
        .fetch_optional(&state.db)
        .await?;
    found
        .map(|saved| Json(saved.into()))
        .ok_or(ApiError(StatusCode::NOT_FOUND, "device_settings_missing"))
}

#[utoipa::path(
    put,
    path = "/devices/{id}/settings",
    operation_id = "update_device_settings",
    tag = "devices",
    summary = "Change a device's settings",
    description = "Sets playback and display settings of a device; it applies them the next time it checks in.",
    params(("id" = Uuid, Path)),
    request_body = DeviceSettingsSections,
    responses((status = 200, description = "OK", body = DeviceSettings)),
    extensions(("x-pureportal" = json!({"mcp": "catalog", "area": "household"})))
)]
pub async fn update(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(id): Path<Uuid>,
    Json(input): Json<DeviceSettingsSections>,
) -> ApiResult<Json<DeviceSettings>> {
    let identity = auth::authenticate(&state, &headers).await?;
    identity.require_personal()?;
    identity.require_admin()?;
    if input.is_empty() {
        return Err(ApiError(StatusCode::BAD_REQUEST, "invalid_device_settings"));
    }
    let mut tx = state.db.begin().await?;
    let active: bool = sqlx::query_scalar("SELECT EXISTS(SELECT 1 FROM sessions WHERE id=$1 AND device AND NOT revoked AND expires_at>now())")
        .bind(id)
        .fetch_one(&mut *tx)
        .await?;
    let current = saved(&mut tx, id)
        .await?
        .filter(|_| active)
        .ok_or(ApiError(StatusCode::NOT_FOUND, "unavailable"))?;
    input.validate(current.platform)?;
    if !current.settings.0.covers(&input) {
        return Err(ApiError(StatusCode::BAD_REQUEST, "invalid_device_settings"));
    }
    let merged = current.settings.0.merged(input);
    let document = store(&mut tx, id, current.platform, &merged).await?;
    sqlx::query(
        "INSERT INTO audit_events(account_id,action,object_id) VALUES($1,'device_settings_changed',$2)",
    )
    .bind(identity.account_id)
    .bind(id)
    .execute(&mut *tx)
    .await?;
    tx.commit().await?;
    Ok(Json(document))
}

pub(crate) async fn buffer_limited(connection: &mut PgConnection, session: Uuid) -> ApiResult<()> {
    sqlx::query("UPDATE device_settings SET buffer_limited_at=now() WHERE session_id=$1 AND (settings->'playback'->>'buffer_behind')::int>0")
        .bind(session)
        .execute(connection)
        .await?;
    Ok(())
}
