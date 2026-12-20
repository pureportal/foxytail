use super::{
    access,
    models::{ArtworkKind, Target},
    repair,
};
use crate::{
    AppState, auth,
    error::{ApiError, ApiResult},
    jobs,
};
use anyhow::Result;
use axum::{
    Json,
    extract::{Path, Query, State},
    http::{HeaderMap, StatusCode},
};
use serde::{Deserialize, Serialize};
use serde_json::json;
use std::time::Duration;
use uuid::Uuid;

pub(crate) const DEFAULT_DAYS: i32 = 30;
const BATCH: i64 = 10;
const RETRY_HOURS: i32 = 24;

#[derive(Serialize, Deserialize, utoipa::ToSchema)]
#[schema(rename_all = "camelCase")]
#[serde(deny_unknown_fields)]
pub struct ArtworkRefreshPolicy {
    pub interval_days: i32,
    pub revision: i64,
}

#[derive(Serialize, Deserialize, utoipa::ToSchema)]
#[schema(rename_all = "camelCase")]
pub struct ArtworkRefreshStatus {
    pub policy: ArtworkRefreshPolicy,
    pub refreshing: i64,
    pub due: i64,
    pub kept: i64,
}

pub(crate) async fn interval_days(state: &AppState) -> sqlx::Result<i32> {
    Ok(
        sqlx::query_scalar("SELECT interval_days FROM artwork_refresh_policy WHERE id")
            .fetch_optional(&state.db)
            .await?
            .unwrap_or(DEFAULT_DAYS),
    )
}

pub async fn run(state: &AppState) -> Result<Option<Duration>> {
    let days = interval_days(state).await?;
    if days == 0 {
        return Ok(Some(Duration::from_secs(86400)));
    }
    let due: Vec<(ArtworkKind, Uuid)> = sqlx::query_as("UPDATE artwork_links a SET refresh_attempted_at=now() FROM (SELECT a.target_kind,a.target_id FROM artwork_links a JOIN artwork_selections s ON s.target_kind=a.target_kind AND s.target_id=a.target_id JOIN libraries l ON l.id=a.library_id WHERE s.mode='provider' AND l.available AND a.refreshed_at<now()-make_interval(days=>$1) AND (a.refresh_attempted_at IS NULL OR a.refresh_attempted_at<now()-make_interval(hours=>$2)) ORDER BY a.refreshed_at,a.target_id LIMIT $3 FOR UPDATE OF a SKIP LOCKED) due WHERE a.target_kind=due.target_kind AND a.target_id=due.target_id RETURNING a.target_kind,a.target_id")
        .bind(days)
        .bind(RETRY_HOURS)
        .bind(BATCH)
        .fetch_all(&state.db)
        .await?;
    for (kind, id) in &due {
        if let Err(error) = repair::run(
            state,
            Target {
                kind: *kind,
                id: *id,
            },
        )
        .await
        {
            tracing::warn!(error_code = "artwork_refresh_failed", cause = %error, "Artwork refresh failed");
        }
    }
    Ok(Some(if due.len() as i64 == BATCH {
        Duration::from_secs(1)
    } else {
        Duration::from_secs(6 * 3600)
    }))
}

async fn status(state: &AppState) -> ApiResult<ArtworkRefreshStatus> {
    let saved: Option<(i32, i64)> =
        sqlx::query_as("SELECT interval_days,revision FROM artwork_refresh_policy WHERE id")
            .fetch_optional(&state.db)
            .await?;
    let (interval_days, revision) = saved.unwrap_or((DEFAULT_DAYS, 0));
    let (refreshing, due, kept): (i64, i64, i64) = sqlx::query_as("SELECT count(*) FILTER (WHERE s.mode='provider'),count(*) FILTER (WHERE s.mode='provider' AND $1>0 AND a.refreshed_at<now()-make_interval(days=>$1)),count(*) FILTER (WHERE s.mode='custom') FROM artwork_links a JOIN artwork_selections s ON s.target_kind=a.target_kind AND s.target_id=a.target_id")
        .bind(interval_days)
        .fetch_one(&state.db)
        .await?;
    Ok(ArtworkRefreshStatus {
        policy: ArtworkRefreshPolicy {
            interval_days,
            revision,
        },
        refreshing,
        due,
        kept,
    })
}

async fn schedule(connection: &mut sqlx::PgConnection) -> ApiResult<()> {
    jobs::enqueue_in(
        connection,
        "artwork_refresh",
        json!({}),
        "artwork-refresh".into(),
    )
    .await?;
    Ok(())
}

#[utoipa::path(
    get,
    path = "/settings/artwork-refresh",
    operation_id = "get_artwork_refresh",
    tag = "artwork",
    summary = "Get automatic artwork refresh",
    description = "Returns how often the server refreshes artwork and the progress of a running refresh.",
    responses((status = 200, description = "OK", body = ArtworkRefreshStatus)),
    extensions(("x-pureportal" = json!({"mcp": "catalog", "area": "server"})))
)]
pub async fn inspect(
    State(state): State<AppState>,
    headers: HeaderMap,
) -> ApiResult<Json<ArtworkRefreshStatus>> {
    auth::authenticate(&state, &headers)
        .await?
        .require_admin()?;
    Ok(Json(status(&state).await?))
}

#[utoipa::path(
    put,
    path = "/settings/artwork-refresh",
    operation_id = "update_artwork_refresh",
    tag = "artwork",
    summary = "Change automatic artwork refresh",
    description = "Sets how often the server refreshes artwork. Administrators with approved settings access only.",
    request_body = ArtworkRefreshPolicy,
    responses((status = 200, description = "OK", body = ArtworkRefreshStatus)),
    extensions(("x-pureportal" = json!({"mcp": "catalog", "area": "server"})))
)]
pub async fn update(
    State(state): State<AppState>,
    headers: HeaderMap,
    Json(input): Json<ArtworkRefreshPolicy>,
) -> ApiResult<Json<ArtworkRefreshStatus>> {
    auth::authenticate(&state, &headers)
        .await?
        .require_admin()?;
    if !(0..=365).contains(&input.interval_days) {
        return Err(ApiError(StatusCode::BAD_REQUEST, "invalid_artwork_refresh"));
    }
    let mut tx = state.db.begin().await?;
    let changed = sqlx::query("INSERT INTO artwork_refresh_policy(id,interval_days) SELECT true,$1 WHERE $2=0 AND NOT EXISTS(SELECT 1 FROM artwork_refresh_policy) ON CONFLICT(id) DO NOTHING")
        .bind(input.interval_days)
        .bind(input.revision)
        .execute(&mut *tx)
        .await?
        .rows_affected()
        + sqlx::query("UPDATE artwork_refresh_policy SET interval_days=$1,revision=revision+1 WHERE id AND revision=$2")
            .bind(input.interval_days)
            .bind(input.revision)
            .execute(&mut *tx)
            .await?
            .rows_affected();
    if changed != 1 {
        return Err(ApiError(StatusCode::CONFLICT, "artwork_refresh_changed"));
    }
    schedule(&mut tx).await?;
    tx.commit().await?;
    Ok(Json(status(&state).await?))
}

#[utoipa::path(
    post,
    path = "/artworks/refresh-all",
    operation_id = "refresh_all_artwork",
    tag = "artwork",
    summary = "Refresh all artwork",
    description = "Downloads every title's posters and backdrops again. Administrators only.",
    responses((status = 200, description = "OK", body = ArtworkRefreshStatus)),
    extensions(("x-pureportal" = json!({"mcp": "catalog", "area": "server", "openWorld": true})))
)]
pub async fn refresh_all(
    State(state): State<AppState>,
    headers: HeaderMap,
) -> ApiResult<Json<ArtworkRefreshStatus>> {
    let identity = auth::authenticate(&state, &headers).await?;
    identity.require_admin()?;
    auth::throttle(
        &state,
        &format!("artwork_refresh:{}", identity.profile_id),
        6,
    )
    .await?;
    let mut tx = state.db.begin().await?;
    sqlx::query("UPDATE artwork_links a SET refreshed_at='-infinity',refresh_attempted_at=NULL FROM artwork_selections s WHERE s.target_kind=a.target_kind AND s.target_id=a.target_id AND s.mode='provider'")
        .execute(&mut *tx)
        .await?;
    schedule(&mut tx).await?;
    tx.commit().await?;
    Ok(Json(status(&state).await?))
}

#[utoipa::path(
    post,
    path = "/artworks/{id}/refresh",
    operation_id = "refresh_artwork",
    tag = "artwork",
    summary = "Refresh a title's artwork",
    description = "Downloads a title's posters and backdrops again from its providers.",
    params(("id" = Uuid, Path, description = "ID of the movie, series, season, album or artist"), crate::artwork::models::ArtworkTarget),
    responses((status = 200, description = "OK", body = crate::artwork::models::ArtworkSelection)),
    extensions(("x-pureportal" = json!({"mcp": "catalog", "area": "library", "openWorld": true})))
)]
pub async fn refresh_one(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(id): Path<Uuid>,
    Query(artwork): Query<super::models::ArtworkTarget>,
) -> ApiResult<Json<super::models::ArtworkSelection>> {
    let kind = artwork.kind;
    let identity = auth::authenticate(&state, &headers).await?;
    identity.require_admin()?;
    let target = Target { kind, id };
    let mut connection = state.db.acquire().await?;
    access::authorize(&mut connection, &identity, target).await?;
    let provider: bool = sqlx::query_scalar("SELECT EXISTS(SELECT 1 FROM artwork_selections WHERE target_kind=$1 AND target_id=$2 AND mode='provider')")
        .bind(kind.value())
        .bind(id)
        .fetch_one(&mut *connection)
        .await?;
    if !provider {
        return Err(ApiError(StatusCode::CONFLICT, "artwork_not_refreshable"));
    }
    jobs::enqueue_in(
        &mut connection,
        "artwork_repair",
        json!({"target": target}),
        format!("artwork:{}:{}", kind.value(), id),
    )
    .await?;
    drop(connection);
    super::selection::inspect(State(state), headers, Path(id), Query(artwork)).await
}
