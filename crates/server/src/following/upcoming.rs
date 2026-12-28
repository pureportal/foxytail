use super::library_series;
use crate::{AppState, auth, error::ApiResult};
use axum::{
    Json,
    extract::{Query, State},
    http::HeaderMap,
};
use chrono::NaiveDate;
use pureportal_api::cursor::Page;
use serde::{Deserialize, Serialize};
use serde_json::Value;
use uuid::Uuid;

const EPISODE_LIMIT: i64 = 500;

#[derive(Deserialize, Serialize, utoipa::ToSchema)]
#[schema(rename_all = "camelCase")]
pub struct UpcomingEpisode {
    pub id: String,
    pub tmdb_id: String,
    pub series_id: Option<Uuid>,
    pub title: String,
    pub poster: Option<String>,
    pub season: i32,
    pub number: i32,
    pub episode_title: Option<String>,
    pub air_date: NaiveDate,
}

#[utoipa::path(
    get,
    path = "/upcoming-episodes",
    operation_id = "list_upcoming_episodes",
    tag = "series",
    summary = "List episodes that air soon",
    description = "Lists when the next episodes of the series the current person follows or requested air, soonest first.",
    params(crate::api::Pagination),
    responses((status = 200, description = "OK", body = Page<UpcomingEpisode>)),
    extensions(("x-pureportal" = json!({"mcp": "tool", "area": "requests", "synonyms": ["calendar", "coming up", "air dates", "release schedule"]})))
)]
pub async fn list(
    State(state): State<AppState>,
    headers: HeaderMap,
    Query(page): Query<crate::api::Pagination>,
) -> ApiResult<Json<Page<UpcomingEpisode>>> {
    let identity = auth::authenticate(&state, &headers).await?;
    let sql = format!(
        "WITH announced AS (
            SELECT t.tmdb_id,t.title,t.source->'fields'->>'poster_file' AS poster,e.season,e.episode,e.title AS episode_title,e.air_date
            FROM followed_series f JOIN tracked_series t ON t.tmdb_id=f.tmdb_id JOIN tracked_episodes e ON e.tmdb_id=t.tmdb_id
            WHERE f.profile_id=$2
            UNION ALL
            SELECT r.external_id,r.title,r.source_metadata->'fields'->>'poster_file',e.season,e.episode,e.title,e.air_date
            FROM request_interests i JOIN requests r ON r.id=i.request_id JOIN request_episodes e ON e.request_id=r.id
            WHERE i.profile_id=$2 AND r.provider='tmdb:tv' AND NOT r.upgrade AND r.status NOT IN ('cancelled','rejected') AND (NOT r.protected OR $3)
        ),
        episodes AS (
            SELECT DISTINCT ON (tmdb_id,season,episode) * FROM announced
            WHERE air_date>=CURRENT_DATE AND season>0
            ORDER BY tmdb_id,season,episode,episode_title NULLS LAST,poster NULLS LAST
        )
        SELECT jsonb_build_object('id',concat_ws('-',e.tmdb_id,e.season,e.episode),'tmdb_id',e.tmdb_id,'series_id',{},'title',e.title,'poster',e.poster,'season',e.season,'number',e.episode,'episode_title',e.episode_title,'air_date',e.air_date)
        FROM episodes e ORDER BY e.air_date,lower(e.title),e.tmdb_id,e.season,e.episode LIMIT $4",
        library_series("e.tmdb_id")
    );
    let rows: Vec<Value> = sqlx::query_scalar(sqlx::AssertSqlSafe(sql))
        .bind(identity.age_limit)
        .bind(identity.profile_id)
        .bind(identity.unlocked)
        .bind(EPISODE_LIMIT)
        .fetch_all(&state.db)
        .await?;
    let Json(episodes) = crate::api::response(Value::Array(rows))?;
    Ok(Json(
        page.apply(episodes, |episode: &UpcomingEpisode| episode.id.clone())?,
    ))
}
