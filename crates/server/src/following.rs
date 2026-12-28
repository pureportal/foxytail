pub(crate) mod tracking;
pub mod upcoming;

use crate::{
    AppState,
    auth::{self, Identity},
    catalog::sections,
    error::{ApiError, ApiResult},
    metadata::{
        discover,
        providers::{ContentScope, Reference},
        transport,
    },
    television::catalog::series_filter,
};
use axum::{
    Json,
    extract::{Path, Query, State},
    http::{HeaderMap, StatusCode},
};
use pureportal_api::cursor::Page;
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};
use uuid::Uuid;

const JOB_KEY: &str = "followed-series";

#[derive(Deserialize, Serialize, utoipa::ToSchema)]
#[schema(rename_all = "camelCase")]
pub struct FollowedSeries {
    pub tmdb_id: String,
    pub series_id: Option<Uuid>,
    pub title: String,
    pub poster: Option<String>,
    pub error: Option<String>,
}

#[derive(Deserialize, Serialize, utoipa::ToSchema)]
#[schema(rename_all = "camelCase")]
#[serde(deny_unknown_fields)]
pub struct FollowSeriesInput {
    #[schema(max_length = 10)]
    pub tmdb_id: String,
}

fn reference(tmdb_id: &str) -> Reference {
    Reference {
        entity: "tv".into(),
        id: tmdb_id.into(),
        locale: "en-US".into(),
    }
}

pub(crate) fn library_series(tmdb_id: &str) -> String {
    format!(
        "(SELECT s.id FROM tv_identifiers known JOIN tv_series s ON s.id=known.series_id JOIN libraries l ON l.id=s.library_id WHERE known.namespace='tmdb:tv' AND known.external_id={tmdb_id} AND {} ORDER BY l.available DESC,s.id LIMIT 1)",
        series_filter()
    )
}

async fn followed(
    state: &AppState,
    identity: &Identity,
    tmdb_id: Option<&str>,
) -> ApiResult<Vec<FollowedSeries>> {
    let sql = format!(
        "SELECT jsonb_build_object('tmdb_id',t.tmdb_id,'series_id',{},'title',t.title,'poster',t.source->'fields'->>'poster_file','error',f.error_code) FROM followed_series f JOIN tracked_series t ON t.tmdb_id=f.tmdb_id WHERE f.profile_id=$2 AND ($4::text IS NULL OR t.tmdb_id=$4) ORDER BY lower(t.title),t.tmdb_id",
        library_series("t.tmdb_id")
    );
    let rows: Vec<Value> = sqlx::query_scalar(sqlx::AssertSqlSafe(sql))
        .bind(identity.age_limit)
        .bind(identity.profile_id)
        .bind(identity.unlocked)
        .bind(tmdb_id)
        .fetch_all(&state.db)
        .await?;
    let Json(series) = crate::api::response(Value::Array(rows))?;
    Ok(series)
}

#[utoipa::path(
    get,
    path = "/followed-series",
    operation_id = "list_followed_series",
    tag = "series",
    summary = "List followed series",
    description = "Lists the series whose new episodes and seasons are requested automatically for the current person.",
    params(crate::api::Pagination),
    responses((status = 200, description = "OK", body = Page<FollowedSeries>)),
    extensions(("x-pureportal" = json!({"mcp": "catalog", "area": "requests", "synonyms": ["subscriptions", "tracked shows"]})))
)]
pub async fn list(
    State(state): State<AppState>,
    headers: HeaderMap,
    Query(page): Query<crate::api::Pagination>,
) -> ApiResult<Json<Page<FollowedSeries>>> {
    let identity = auth::authenticate(&state, &headers).await?;
    let series = followed(&state, &identity, None).await?;
    Ok(Json(page.apply(series, |entry: &FollowedSeries| {
        entry.tmdb_id.clone()
    })?))
}

#[utoipa::path(
    post,
    path = "/followed-series",
    operation_id = "follow_series",
    tag = "series",
    summary = "Follow a series",
    description = "Requests every new episode and season of a series automatically from now on. Takes the TMDB id of the series.",
    request_body = FollowSeriesInput,
    responses((status = 200, description = "OK", body = FollowedSeries)),
    extensions(("x-pureportal" = json!({"mcp": "catalog", "area": "requests", "synonyms": ["subscribe", "track show", "new episodes automatically"]})))
)]
pub async fn follow(
    State(state): State<AppState>,
    headers: HeaderMap,
    Json(FollowSeriesInput { tmdb_id }): Json<FollowSeriesInput>,
) -> ApiResult<Json<FollowedSeries>> {
    let identity = auth::authenticate(&state, &headers).await?;
    identity.require_grown_up()?;
    auth::throttle(&state, &format!("follow:{}", identity.profile_id), 30).await?;
    let integration = discover::tmdb_integration(&state).await?;
    let source = transport::fetch(
        &state,
        &integration,
        &reference(&tmdb_id),
        ContentScope::General,
    )
    .await?;
    let title = discover::text(&source.fields["title"]).ok_or(ApiError(
        StatusCode::BAD_GATEWAY,
        "invalid_provider_response",
    ))?;
    let kind = if sections::anime(&source) {
        "anime"
    } else {
        "series"
    };
    let mut tx = state.db.begin().await?;
    sqlx::query("INSERT INTO tracked_series(tmdb_id,kind,title,source) VALUES($1,coalesce((SELECT s.kind FROM tv_identifiers known JOIN tv_series s ON s.id=known.series_id JOIN libraries l ON l.id=s.library_id WHERE known.namespace='tmdb:tv' AND known.external_id=$1 AND s.kind IN ('series','anime') AND NOT l.protected ORDER BY l.available DESC,s.id LIMIT 1),$2),$3,$4) ON CONFLICT(tmdb_id) DO UPDATE SET kind=excluded.kind,title=excluded.title,source=excluded.source")
        .bind(&tmdb_id)
        .bind(kind)
        .bind(title)
        .bind(json!(source))
        .execute(&mut *tx)
        .await?;
    sqlx::query(
        "INSERT INTO followed_series(profile_id,tmdb_id) VALUES($1,$2) ON CONFLICT DO NOTHING",
    )
    .bind(identity.profile_id)
    .bind(&tmdb_id)
    .execute(&mut *tx)
    .await?;
    crate::jobs::enqueue_in(&mut tx, "followed_series", json!({}), JOB_KEY.into()).await?;
    tx.commit().await?;
    followed(&state, &identity, Some(&tmdb_id))
        .await?
        .pop()
        .map(Json)
        .ok_or(ApiError(StatusCode::NOT_FOUND, "unavailable"))
}

#[utoipa::path(
    delete,
    path = "/followed-series/{tmdbId}",
    operation_id = "unfollow_series",
    tag = "series",
    summary = "Stop following a series",
    description = "Stops requesting new episodes of a series automatically. Requests that already exist stay.",
    params(("tmdbId" = String, Path, max_length = 10)),
    responses((status = 204, description = "No content")),
    extensions(("x-pureportal" = json!({"mcp": "catalog", "area": "requests", "synonyms": ["unsubscribe"]})))
)]
pub async fn unfollow(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(tmdb_id): Path<String>,
) -> ApiResult<StatusCode> {
    let identity = auth::authenticate(&state, &headers).await?;
    sqlx::query("DELETE FROM followed_series WHERE profile_id=$1 AND tmdb_id=$2")
        .bind(identity.profile_id)
        .bind(&tmdb_id)
        .execute(&state.db)
        .await?;
    Ok(StatusCode::NO_CONTENT)
}
