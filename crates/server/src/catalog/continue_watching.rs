use super::{ACCESS, AGE_ALLOWED, ITEM_VALUE};
use crate::{AppState, auth, error::ApiResult};
use axum::{
    Json,
    extract::{Path, Query, State},
    http::{HeaderMap, StatusCode},
};
use chrono::{DateTime, Utc};
use pureportal_api::cursor::Page;
use serde_json::Value;
use uuid::Uuid;

const ROW_LIMIT: i64 = 16;

#[utoipa::path(
    get,
    path = "/continue-watching-items",
    operation_id = "list_continue_watching",
    tag = "items",
    summary = "List titles in progress",
    description = "Lists the titles the caller started but has not finished, most recent first.",
    params(crate::api::Pagination),
    responses((status = 200, description = "OK", body = Page<crate::api::models::Item>)),
    extensions(("x-pureportal" = json!({"mcp": "catalog", "area": "library", "synonyms": ["resume", "keep watching", "unfinished"]})))
)]
pub async fn list(
    State(state): State<AppState>,
    headers: HeaderMap,
    Query(page): Query<crate::api::Pagination>,
) -> ApiResult<Json<Page<crate::api::models::Item>>> {
    let identity = auth::authenticate(&state, &headers).await?;
    let started = format!(
        "SELECT p.updated_at,{ITEM_VALUE} FROM items i JOIN libraries l ON l.id=i.library_id JOIN progress p ON p.item_id=i.id AND p.profile_id=$2 WHERE {ACCESS} AND {AGE_ALLOWED} AND l.available AND i.kind<>'music' AND p.position>0 AND NOT p.watched AND EXISTS(SELECT 1 FROM media_files f WHERE f.item_id=i.id AND f.available) AND NOT EXISTS(SELECT 1 FROM tv_episode_items m WHERE m.item_id=i.id) AND NOT EXISTS(SELECT 1 FROM continue_watching_dismissed_items d WHERE d.profile_id=$2 AND d.item_id=i.id AND d.dismissed_at>=p.updated_at) ORDER BY p.updated_at DESC,i.id LIMIT $4"
    );
    let mut entries: Vec<(DateTime<Utc>, Value)> = sqlx::query_as(sqlx::AssertSqlSafe(started))
        .bind(identity.age_limit)
        .bind(identity.profile_id)
        .bind(identity.unlocked)
        .bind(ROW_LIMIT)
        .fetch_all(&state.db)
        .await?;
    let followed = format!(
        "SELECT e.series_id,max(p.updated_at) FROM progress p JOIN items i ON i.id=p.item_id JOIN libraries l ON l.id=i.library_id JOIN tv_episode_items m ON m.item_id=i.id JOIN tv_episodes e ON e.id=m.episode_id WHERE p.profile_id=$2 AND {ACCESS} AND {AGE_ALLOWED} AND l.available AND (p.position>0 OR p.watched) GROUP BY e.series_id HAVING max(p.updated_at)>now()-interval '90 days' AND NOT EXISTS(SELECT 1 FROM continue_watching_dismissed_series d WHERE d.profile_id=$2 AND d.series_id=e.series_id AND d.dismissed_at>=max(p.updated_at)) ORDER BY 2 DESC,1 LIMIT $4"
    );
    let series: Vec<(Uuid, DateTime<Utc>)> = sqlx::query_as(sqlx::AssertSqlSafe(followed))
        .bind(identity.age_limit)
        .bind(identity.profile_id)
        .bind(identity.unlocked)
        .bind(ROW_LIMIT)
        .fetch_all(&state.db)
        .await?;
    for (series, played) in series {
        if let Some(item) = crate::television::catalog::next_item(&state, &identity, series).await?
        {
            entries.push((
                played,
                super::authorize_item(&state, &identity, item).await?,
            ));
        }
    }
    entries.sort_by_key(|(played, _)| std::cmp::Reverse(*played));
    entries.truncate(ROW_LIMIT as usize);
    let Json(items) = crate::api::response(Value::Array(
        entries.into_iter().map(|(_, item)| item).collect(),
    ))?;
    Ok(Json(
        page.apply(items, |item: &crate::api::models::Item| item.id)?,
    ))
}

#[utoipa::path(
    delete,
    path = "/continue-watching-items/{id}",
    operation_id = "dismiss_continue_watching",
    tag = "items",
    summary = "Hide a title from continue watching",
    description = "Removes a library item from the caller's titles in progress without changing whether it was watched.",
    params(("id" = Uuid, Path)),
    responses((status = 204, description = "No Content")),
    extensions(("x-pureportal" = json!({"mcp": "catalog", "area": "library", "synonyms": ["hide", "remove from resume"]})))
)]
pub async fn dismiss(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(id): Path<Uuid>,
) -> ApiResult<StatusCode> {
    let identity = auth::authenticate(&state, &headers).await?;
    let item = super::authorize_item(&state, &identity, id).await?;
    match item["series_id"].as_str() {
        Some(series) => sqlx::query("INSERT INTO continue_watching_dismissed_series(profile_id,series_id) VALUES($1,$2::uuid) ON CONFLICT(profile_id,series_id) DO UPDATE SET dismissed_at=now()")
            .bind(identity.profile_id)
            .bind(series)
            .execute(&state.db)
            .await?,
        None => sqlx::query("INSERT INTO continue_watching_dismissed_items(profile_id,item_id) VALUES($1,$2) ON CONFLICT(profile_id,item_id) DO UPDATE SET dismissed_at=now()")
            .bind(identity.profile_id)
            .bind(id)
            .execute(&state.db)
            .await?,
    };
    Ok(StatusCode::NO_CONTENT)
}
