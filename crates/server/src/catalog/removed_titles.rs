use crate::{AppState, auth, error::ApiResult};
use axum::{
    Json,
    extract::State,
    http::{HeaderMap, StatusCode},
};
use serde::Serialize;

const REMOVED: &str = "WITH saved AS (
        SELECT regexp_replace(title_key,'^episode:(.*):[^:]+$','series:\\1') AS title_key FROM title_states WHERE watched OR favorite
        UNION SELECT title_key FROM watchlist WHERE movie_id IS NULL AND series_id IS NULL
        UNION SELECT title_key FROM collection_entries WHERE num_nonnulls(item_id,series_id,release_id,movie_id)=0
    ), removed AS (
        SELECT title_key FROM saved s WHERE NOT EXISTS(SELECT 1 FROM saved_title_targets t WHERE t.title_key=s.title_key)
    )";

#[derive(Serialize, utoipa::ToSchema)]
#[schema(rename_all = "camelCase")]
pub struct RemovedTitles {
    pub count: i64,
}

#[utoipa::path(
    get,
    path = "/removed-titles",
    operation_id = "count_removed_titles",
    tag = "removed-titles",
    summary = "Count removed titles",
    description = "Counts titles whose files disappeared from disk and that are kept only for their watch history.",
    responses((status = 200, description = "OK", body = RemovedTitles)),
    extensions(("x-pureportal" = json!({"mcp": "excluded", "area": "server", "reason": "Server settings take the administrator's PIN or password"})))
)]
pub async fn count(
    State(state): State<AppState>,
    headers: HeaderMap,
) -> ApiResult<Json<RemovedTitles>> {
    auth::authenticate(&state, &headers)
        .await?
        .require_settings()?;
    let count: i64 = sqlx::query_scalar(sqlx::AssertSqlSafe(format!(
        "{REMOVED} SELECT count(*) FROM removed"
    )))
    .fetch_one(&state.db)
    .await?;
    Ok(Json(RemovedTitles { count }))
}

#[utoipa::path(
    delete,
    path = "/removed-titles",
    operation_id = "purge_removed_titles",
    tag = "removed-titles",
    summary = "Purge removed titles",
    description = "Deletes titles whose files disappeared from disk, with their watch history. Administrators with approved settings access only.",
    responses((status = 204, description = "No Content")),
    extensions(("x-pureportal" = json!({"mcp": "excluded", "area": "server", "reason": "Server settings take the administrator's PIN or password"})))
)]
pub async fn purge(State(state): State<AppState>, headers: HeaderMap) -> ApiResult<StatusCode> {
    let identity = auth::authenticate(&state, &headers).await?;
    identity.require_settings()?;
    let mut tx = state.db.begin().await?;
    let identity =
        auth::session_identity(&mut tx, identity.session_id, identity.profile_id).await?;
    identity.require_settings()?;
    sqlx::query(sqlx::AssertSqlSafe(format!(
        "{REMOVED}, states AS (
            DELETE FROM title_states WHERE regexp_replace(title_key,'^episode:(.*):[^:]+$','series:\\1') IN (SELECT title_key FROM removed)
        ), watchlisted AS (
            DELETE FROM watchlist WHERE movie_id IS NULL AND series_id IS NULL AND title_key IN (SELECT title_key FROM removed)
        )
        DELETE FROM collection_entries WHERE num_nonnulls(item_id,series_id,release_id,movie_id)=0 AND title_key IN (SELECT title_key FROM removed)"
    )))
    .execute(&mut *tx)
    .await?;
    sqlx::query("DELETE FROM collections c WHERE c.library_id IS NULL AND NOT EXISTS(SELECT 1 FROM collection_entries e WHERE e.collection_id=c.id)")
        .execute(&mut *tx)
        .await?;
    sqlx::query(
        "INSERT INTO audit_events(account_id,action,object_id) VALUES($1,'removed_titles_purged',NULL)",
    )
    .bind(identity.account_id)
    .execute(&mut *tx)
    .await?;
    tx.commit().await?;
    Ok(StatusCode::NO_CONTENT)
}
