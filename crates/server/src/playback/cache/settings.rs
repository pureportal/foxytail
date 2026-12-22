use crate::{
    AppState, auth,
    config::CacheConfig,
    error::{ApiError, ApiResult},
};
use axum::{
    Json,
    extract::State,
    http::{HeaderMap, StatusCode},
};
use serde::{Deserialize, Serialize};

#[derive(Serialize, Deserialize, utoipa::ToSchema)]
#[schema(rename_all = "camelCase")]
#[serde(deny_unknown_fields)]
pub struct CachePolicy {
    pub max_bytes: u64,
    pub min_free_bytes: u64,
    pub retention_seconds: u64,
    pub revision: i64,
}

#[derive(Serialize, utoipa::ToSchema)]
#[schema(rename_all = "camelCase")]
pub struct CacheStatus {
    pub policy: CachePolicy,
    pub used_bytes: u64,
    pub reserved_bytes: u64,
    pub free_bytes: u64,
}

async fn policy(state: &AppState) -> Result<CachePolicy, sqlx::Error> {
    let saved: Option<(i64, i64, i64, i64)> = sqlx::query_as("SELECT max_bytes,min_free_bytes,retention_seconds,revision FROM playback_cache_policy WHERE id")
        .fetch_optional(&state.db).await?;
    let defaults = &state.config.cache;
    Ok(match saved {
        Some((max, free, retention, revision)) => CachePolicy {
            max_bytes: max as u64,
            min_free_bytes: free as u64,
            retention_seconds: retention as u64,
            revision,
        },
        None => CachePolicy {
            max_bytes: defaults.max_bytes,
            min_free_bytes: defaults.min_free_bytes,
            retention_seconds: defaults.retention_seconds,
            revision: 0,
        },
    })
}

pub(super) async fn load(state: &AppState) -> Result<CacheConfig, sqlx::Error> {
    let policy = policy(state).await?;
    Ok(CacheConfig {
        max_bytes: policy.max_bytes,
        min_free_bytes: policy.min_free_bytes,
        retention_seconds: policy.retention_seconds,
    })
}

#[utoipa::path(
    get,
    path = "/settings/playback-cache",
    operation_id = "get_playback_cache",
    tag = "settings",
    summary = "Get the transcoding cache",
    description = "Shows the size, limits and use of the server's transcoding cache.",
    responses((status = 200, description = "OK", body = CacheStatus)),
    extensions(("x-pureportal" = json!({"mcp": "catalog", "area": "server"})))
)]
pub async fn inspect(
    State(state): State<AppState>,
    headers: HeaderMap,
) -> ApiResult<Json<CacheStatus>> {
    auth::authenticate(&state, &headers)
        .await?
        .require_admin()?;
    let policy = policy(&state).await?;
    let (used, reserved): (i64, i64) = sqlx::query_as("SELECT COALESCE(sum(bytes),0)::bigint,COALESCE(sum(CASE WHEN state IN ('queued','building','failed') THEN GREATEST(budget_bytes-bytes,0) ELSE 0 END),0)::bigint FROM playback_artifacts").fetch_one(&state.db).await?;
    let free_bytes = super::storage::available(&state)
        .await
        .map_err(|_| ApiError(StatusCode::SERVICE_UNAVAILABLE, "cache_storage_unavailable"))?;
    Ok(Json(CacheStatus {
        policy,
        used_bytes: used as u64,
        reserved_bytes: reserved as u64,
        free_bytes,
    }))
}

#[utoipa::path(
    put,
    path = "/settings/playback-cache",
    operation_id = "update_playback_cache",
    tag = "settings",
    summary = "Change the transcoding cache",
    description = "Sets the size and retention of the server's transcoding cache. Administrators with approved settings access only.",
    request_body=CachePolicy,
    responses((status = 200, description = "OK", body = CachePolicy)),
    extensions(("x-pureportal" = json!({"mcp": "excluded", "area": "server", "reason": "Server settings take the administrator's PIN or password"})))
)]
pub async fn update(
    State(state): State<AppState>,
    headers: HeaderMap,
    Json(input): Json<CachePolicy>,
) -> ApiResult<Json<CachePolicy>> {
    let identity = auth::authenticate(&state, &headers).await?;
    identity.require_settings()?;
    if !(1_048_576..=10_995_116_277_760).contains(&input.max_bytes)
        || input.min_free_bytes > 10_995_116_277_760
        || !(60..=2_592_000).contains(&input.retention_seconds)
    {
        return Err(ApiError(StatusCode::BAD_REQUEST, "invalid_cache_settings"));
    }
    let mut tx = state.db.begin().await?;
    super::admission::lock(&mut tx).await?;
    let current = auth::session_identity(&mut tx, identity.session_id, identity.profile_id).await?;
    current.require_settings()?;
    if current.permissions_version != identity.permissions_version {
        return Err(ApiError(StatusCode::CONFLICT, "session_changed"));
    }
    let previous = policy(&state).await?;
    if input.revision != previous.revision {
        return Err(ApiError(StatusCode::CONFLICT, "cache_settings_changed"));
    }
    if input.max_bytes < previous.max_bytes
        && super::allocation(&mut tx).await?.used > input.max_bytes
    {
        return Err(ApiError(StatusCode::CONFLICT, "cache_limit_below_usage"));
    }
    let revision: i64 = sqlx::query_scalar("INSERT INTO playback_cache_policy(id,max_bytes,min_free_bytes,retention_seconds) VALUES(true,$1,$2,$3) ON CONFLICT(id) DO UPDATE SET max_bytes=$1,min_free_bytes=$2,retention_seconds=$3,revision=playback_cache_policy.revision+1 RETURNING revision")
        .bind(input.max_bytes as i64).bind(input.min_free_bytes as i64).bind(input.retention_seconds as i64).fetch_one(&mut *tx).await?;
    tx.commit().await?;
    Ok(Json(CachePolicy { revision, ..input }))
}
