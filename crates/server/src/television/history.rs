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
#[into_params(parameter_in=Query)]
pub struct HistoryQuery {
    pub cursor: Option<i64>,
    pub limit: Option<u32>,
}
#[derive(Serialize, Deserialize, ToSchema)]
pub struct HistoryEntry {
    pub id: i64,
    pub changed_at: chrono::DateTime<chrono::Utc>,
}
#[derive(Serialize, Deserialize, ToSchema)]
pub struct TelevisionHistoryPage {
    pub items: Vec<HistoryEntry>,
    pub next_cursor: Option<i64>,
}
#[derive(Deserialize, ToSchema)]
#[serde(deny_unknown_fields)]
pub struct RevisionCheck {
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

#[utoipa::path(get,path="/api/v1/television/orders/{id}/history",operation_id="television_order_history",tag="television",params(("id"=Uuid,Path),HistoryQuery),responses((status=200,body=TelevisionHistoryPage),(status="default",body=crate::api::models::Error)),security(("bearer"=[]),("cookie"=[])))]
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

#[utoipa::path(get,path="/api/v1/television/series/{id}/expected/history",operation_id="television_expected_history",tag="television",params(("id"=Uuid,Path),HistoryQuery),responses((status=200,body=TelevisionHistoryPage),(status="default",body=crate::api::models::Error)),security(("bearer"=[]),("cookie"=[])))]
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

#[utoipa::path(post,path="/api/v1/television/orders/{id}/history/{history_id}/restore",operation_id="television_restore_order",tag="television",params(("id"=Uuid,Path),("history_id"=i64,Path)),request_body=RevisionCheck,responses((status=204),(status="default",body=crate::api::models::Error)),security(("bearer"=[]),("cookie"=[],"csrf"=[])))]
pub async fn restore_order(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path((id, history_id)): Path<(Uuid, i64)>,
    Json(input): Json<RevisionCheck>,
) -> ApiResult<StatusCode> {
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
    Ok(StatusCode::NO_CONTENT)
}

#[utoipa::path(post,path="/api/v1/television/series/{id}/expected/history/{history_id}/restore",operation_id="television_restore_expected",tag="television",params(("id"=Uuid,Path),("history_id"=i64,Path)),request_body=RevisionCheck,responses((status=204),(status="default",body=crate::api::models::Error)),security(("bearer"=[]),("cookie"=[],"csrf"=[])))]
pub async fn restore_expected(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path((id, history_id)): Path<(Uuid, i64)>,
    Json(input): Json<RevisionCheck>,
) -> ApiResult<StatusCode> {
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
    Ok(StatusCode::NO_CONTENT)
}
