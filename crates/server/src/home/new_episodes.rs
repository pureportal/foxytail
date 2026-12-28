use crate::{
    AppState, auth,
    catalog::{self, ACCESS, AGE_ALLOWED},
    error::ApiResult,
};
use axum::{
    Json,
    extract::{Query, State},
    http::HeaderMap,
};
use pureportal_api::cursor::Page;
use serde_json::Value;
use uuid::Uuid;

const ROW_LIMIT: i64 = 16;

#[utoipa::path(
    get,
    path = "/new-episode-items",
    operation_id = "list_new_episodes",
    tag = "items",
    summary = "List new episodes",
    description = "Lists the first unwatched new episode of every series the caller watches or follows, newest first. An episode is new when it arrived in the last 30 days, after the caller started the series.",
    params(crate::api::Pagination),
    responses((status = 200, description = "OK", body = Page<crate::api::models::Item>)),
    extensions(("x-pureportal" = json!({"mcp": "tool", "area": "library", "synonyms": ["what is new", "latest episodes", "new this week"]})))
)]
pub async fn list(
    State(state): State<AppState>,
    headers: HeaderMap,
    Query(page): Query<crate::api::Pagination>,
) -> ApiResult<Json<Page<crate::api::models::Item>>> {
    let identity = auth::authenticate(&state, &headers).await?;
    let sql = format!(
        "WITH started AS (
            SELECT series_id,min(since) AS since FROM (
                SELECT e.series_id,min(p.updated_at) AS since
                FROM progress p JOIN tv_episode_items m ON m.item_id=p.item_id JOIN tv_episodes e ON e.id=m.episode_id
                WHERE p.profile_id=$2 AND (p.position>0 OR p.watched) GROUP BY e.series_id
                UNION ALL
                SELECT s.id,f.created_at FROM followed_series f JOIN tv_series s ON s.external_ids->'tmdb:tv'->>'id'=f.tmdb_id
                WHERE f.profile_id=$2
            ) source GROUP BY series_id
        ), arrived AS (
            SELECT e.series_id,n.number AS season,COALESCE(e.number,e.absolute_number) AS number,min(i.created_at) AS added,
                (array_agg(i.id ORDER BY i.created_at DESC,i.id) FILTER (WHERE EXISTS(SELECT 1 FROM media_files f WHERE f.item_id=i.id AND f.available)))[1] AS item_id,
                bool_or(COALESCE(p.watched,false)) AS watched,started.since
            FROM started JOIN tv_episodes e ON e.series_id=started.series_id
            LEFT JOIN tv_seasons n ON n.id=e.season_id
            JOIN tv_episode_items m ON m.episode_id=e.id
            JOIN items i ON i.id=m.item_id
            JOIN libraries l ON l.id=i.library_id
            LEFT JOIN progress p ON p.item_id=i.id AND p.profile_id=$2
            WHERE {ACCESS} AND {AGE_ALLOWED} AND l.available AND COALESCE(n.number,1)>0
            GROUP BY e.id,e.series_id,n.number,started.since
        )
        SELECT item_id FROM (
            SELECT DISTINCT ON (series_id) item_id,max(added) OVER (PARTITION BY series_id) AS newest
            FROM arrived WHERE item_id IS NOT NULL AND NOT watched AND added>since AND added>now()-interval '30 days'
            ORDER BY series_id,season NULLS LAST,number
        ) first ORDER BY newest DESC,item_id LIMIT $4"
    );
    let items: Vec<Uuid> = sqlx::query_scalar(sqlx::AssertSqlSafe(sql))
        .bind(identity.age_limit)
        .bind(identity.profile_id)
        .bind(identity.unlocked)
        .bind(ROW_LIMIT)
        .fetch_all(&state.db)
        .await?;
    let mut entries = Vec::with_capacity(items.len());
    for item in items {
        entries.push(catalog::authorize_item(&state, &identity, item).await?);
    }
    let Json(items) = crate::api::response(Value::Array(entries))?;
    Ok(Json(
        page.apply(items, |item: &crate::api::models::Item| item.id)?,
    ))
}
