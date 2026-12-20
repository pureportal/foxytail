use crate::{
    AppState, auth,
    error::{ApiError, ApiResult},
};
use axum::{
    Json,
    extract::{Path, Query, State},
    http::{HeaderMap, StatusCode},
};
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};
use utoipa::ToSchema;
use uuid::Uuid;

#[derive(Deserialize, utoipa::IntoParams)]
#[into_params(rename_all = "camelCase", parameter_in=Query)]
pub struct HistoryQuery {
    pub cursor: Option<i64>,
    pub limit: Option<u32>,
}
#[derive(Serialize, Deserialize, ToSchema)]
#[schema(rename_all = "camelCase")]
pub struct HistoryEntry {
    pub id: i64,
    pub changed_at: chrono::DateTime<chrono::Utc>,
}
#[derive(Serialize, Deserialize, ToSchema)]
#[schema(rename_all = "camelCase")]
pub struct TelevisionHistoryPage {
    pub items: Vec<HistoryEntry>,
    pub next_cursor: Option<i64>,
}
#[derive(Deserialize, ToSchema)]
#[schema(rename_all = "camelCase")]
#[serde(deny_unknown_fields)]
pub struct RevisionCheck {
    pub history_id: i64,
    pub revision: i64,
}

async fn page(
    state: &AppState,
    id: Uuid,
    input: HistoryQuery,
    order: bool,
) -> ApiResult<Json<TelevisionHistoryPage>> {
    let limit = input.limit.unwrap_or(20);
    if !(1..=100).contains(&limit) || input.cursor.is_some_and(|id| id <= 0) {
        return Err(ApiError(StatusCode::BAD_REQUEST, "invalid_catalog_query"));
    }
    let (table, key) = if order {
        ("tv_order_history", "order_id")
    } else {
        ("tv_catalog_history", "series_id")
    };
    if let Some(cursor) = input.cursor {
        let sql = format!("SELECT EXISTS(SELECT 1 FROM {table} WHERE {key}=$1 AND id=$2)");
        let found: bool = sqlx::query_scalar(sqlx::AssertSqlSafe(sql))
            .bind(id)
            .bind(cursor)
            .fetch_one(&state.db)
            .await?;
        if !found {
            return Err(ApiError(StatusCode::NOT_FOUND, "invalid_cursor"));
        }
    }
    let sql = format!(
        "SELECT jsonb_build_object('id',id,'changed_at',changed_at) FROM {table} WHERE {key}=$1 AND ($2::bigint IS NULL OR id<$2) ORDER BY id DESC LIMIT $3"
    );
    let mut rows: Vec<Value> = sqlx::query_scalar(sqlx::AssertSqlSafe(sql))
        .bind(id)
        .bind(input.cursor)
        .bind(i64::from(limit) + 1)
        .fetch_all(&state.db)
        .await?;
    let more = rows.len() > limit as usize;
    rows.truncate(limit as usize);
    crate::api::response(
        json!({"next_cursor":more.then(||&rows.last().unwrap()["id"]),"items":rows}),
    )
}

#[utoipa::path(
    get,
    path = "/episode-orders/{id}/history",
    operation_id = "list_episode_order_history",
    tag = "series",
    summary = "List changes of an episode order",
    description = "Lists earlier versions of a custom episode order that can be restored.",
    params(("id"=Uuid,Path),HistoryQuery),
    responses((status = 200, description = "OK", body = TelevisionHistoryPage)),
    extensions(("x-pureportal" = json!({"mcp": "catalog", "area": "library"})))
)]
pub async fn orders(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(id): Path<Uuid>,
    Query(input): Query<HistoryQuery>,
) -> ApiResult<Json<TelevisionHistoryPage>> {
    let identity = auth::authenticate(&state, &headers).await?;
    identity.require_admin()?;
    super::orders::authorize(&state, &identity, id).await?;
    page(&state, id, input, true).await
}

#[utoipa::path(
    get,
    path = "/series/{id}/expected-history",
    operation_id = "list_expected_episode_history",
    tag = "series",
    summary = "List changes of expected episodes",
    description = "Lists earlier expected episodes of a series that can be restored.",
    params(("id"=Uuid,Path),HistoryQuery),
    responses((status = 200, description = "OK", body = TelevisionHistoryPage)),
    extensions(("x-pureportal" = json!({"mcp": "catalog", "area": "library"})))
)]
pub async fn expected(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(id): Path<Uuid>,
    Query(input): Query<HistoryQuery>,
) -> ApiResult<Json<TelevisionHistoryPage>> {
    let identity = auth::authenticate(&state, &headers).await?;
    identity.require_admin()?;
    super::catalog::authorize(&state, &identity, id).await?;
    page(&state, id, input, false).await
}

#[utoipa::path(
    post,
    path = "/episode-orders/{id}/restore",
    operation_id = "restore_episode_order",
    tag = "series",
    summary = "Restore an earlier episode order",
    description = "Puts back a version of a custom episode order from `list_episode_order_history`.",
    params(("id" = Uuid, Path, description = "Episode order ID")),
    request_body=RevisionCheck,
    responses((status = 200, description = "OK", body = super::orders::OrderDefinition)),
    extensions(("x-pureportal" = json!({"mcp": "catalog", "area": "library"})))
)]
pub async fn restore_order(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(id): Path<Uuid>,
    Json(input): Json<RevisionCheck>,
) -> ApiResult<Json<super::orders::OrderDefinition>> {
    let history_id = input.history_id;
    let identity = auth::authenticate(&state, &headers).await?;
    identity.require_admin()?;
    let (series, library, _) = super::orders::authorize(&state, &identity, id).await?;
    let mut tx = state.db.begin().await?;
    let revision: i64 = sqlx::query_scalar("SELECT revision FROM tv_orders WHERE id=$1 FOR UPDATE")
        .bind(id)
        .fetch_one(&mut *tx)
        .await?;
    if input.revision != revision {
        return Err(ApiError(StatusCode::CONFLICT, "episode_order_changed"));
    }
    let previous: Value =
        sqlx::query_scalar("SELECT previous FROM tv_order_history WHERE order_id=$1 AND id=$2")
            .bind(id)
            .bind(history_id)
            .fetch_one(&mut *tx)
            .await?;
    let previous: super::orders::OrderDefinition = serde_json::from_value(previous)
        .map_err(|_| ApiError(StatusCode::CONFLICT, "invalid_order_history"))?;
    super::orders::validate(&previous)?;
    super::orders::replace(&mut tx, id, series, library, &previous).await?;
    tx.commit().await?;
    super::orders::api::inspect(State(state), headers, Path(id)).await
}

#[utoipa::path(
    post,
    path = "/series/{id}/restore-expected",
    operation_id = "restore_expected_episodes",
    tag = "series",
    summary = "Restore earlier expected episodes",
    description = "Puts back expected episodes of a series from `list_expected_episode_history`.",
    params(("id" = Uuid, Path, description = "Series ID")),
    request_body=RevisionCheck,
    responses((status = 200, description = "OK", body = super::expected::ExpectedCatalog)),
    extensions(("x-pureportal" = json!({"mcp": "catalog", "area": "library"})))
)]
pub async fn restore_expected(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(id): Path<Uuid>,
    Json(input): Json<RevisionCheck>,
) -> ApiResult<Json<super::expected::ExpectedCatalog>> {
    let history_id = input.history_id;
    let identity = auth::authenticate(&state, &headers).await?;
    identity.require_admin()?;
    let series = super::catalog::authorize(&state, &identity, id).await?;
    let library = series["library_id"]
        .as_str()
        .unwrap()
        .parse::<Uuid>()
        .unwrap();
    let mut tx = state.db.begin().await?;
    sqlx::query("SELECT pg_advisory_xact_lock(hashtextextended(current_schema() || ':television:' || $1,0))").bind(library.to_string()).execute(&mut *tx).await?;
    let revision:i64=sqlx::query_scalar("SELECT revision FROM tv_expected_catalogs WHERE series_id=$1 AND source_key='user' FOR UPDATE").bind(id).fetch_one(&mut *tx).await?;
    if input.revision != revision {
        return Err(ApiError(StatusCode::CONFLICT, "expected_catalog_changed"));
    }
    let previous: Value =
        sqlx::query_scalar("SELECT previous FROM tv_catalog_history WHERE series_id=$1 AND id=$2")
            .bind(id)
            .bind(history_id)
            .fetch_one(&mut *tx)
            .await?;
    let previous: Vec<super::expected::ExpectedEpisode> = serde_json::from_value(previous)
        .map_err(|_| ApiError(StatusCode::CONFLICT, "invalid_catalog_history"))?;
    super::expected::apply(&mut tx, id, library, "user", &previous)
        .await
        .map_err(|_| ApiError(StatusCode::CONFLICT, "conflicting_expected_catalog"))?;
    tx.commit().await?;
    super::expected::inspect(State(state), headers, Path(id)).await
}
