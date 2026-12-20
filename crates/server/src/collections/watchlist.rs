use super::{models::*, store::*};
use crate::{
    AppState, auth, catalog,
    error::{ApiError, ApiResult},
};
use axum::{
    Json,
    extract::{Query, State},
    http::{HeaderMap, StatusCode},
};
use serde_json::{Value, json};
use uuid::Uuid;

const JOIN: &str = "FROM watchlist w JOIN targets t ON t.library_id=w.library_id AND (w.series_id=t.id AND t.target_type='series' OR w.movie_id=t.id AND t.target_type='movie') JOIN libraries l ON l.id=w.library_id";

#[utoipa::path(
    get,
    path = "/watchlist-items",
    operation_id = "list_watchlist",
    tag = "watchlist",
    summary = "List the watchlist",
    description = "Lists the titles the caller saved to watch later, newest first.",
    params(WatchlistQuery),
    responses((status = 200, description = "OK", body = WatchlistPage)),
    extensions(("x-pureportal" = json!({"mcp": "tool", "area": "library", "synonyms": ["watch later", "saved", "to watch"]})))
)]
pub async fn list(
    State(state): State<AppState>,
    headers: HeaderMap,
    Query(input): Query<WatchlistQuery>,
) -> ApiResult<Json<WatchlistPage>> {
    let identity = auth::authenticate(&state, &headers).await?;
    let limit = limit(input.limit)?;
    if input.query.chars().count() > 200 || input.query.chars().any(char::is_control) {
        return Err(ApiError(
            StatusCode::BAD_REQUEST,
            "invalid_collection_query",
        ));
    }
    let kind = match input.kind {
        Some(WatchlistKind::Movie) => "t.target_type='movie'",
        Some(WatchlistKind::Series) => "t.target_type='series'",
        None => "TRUE",
    };
    let filter = format!(
        "{} AND {} AND w.profile_id=$2 AND ($4::uuid IS NULL OR w.library_id=$4) AND ($5='' OR t.title ILIKE '%' || $5 || '%') AND (NOT $6 OR l.available AND t.available) AND {kind}",
        catalog::ACCESS,
        catalog::TARGET_AGE_ALLOWED
    );
    let anchor: Option<(chrono::DateTime<chrono::Utc>, Uuid, String)> =
        if let Some(cursor) = input.cursor {
            let sql = format!(
                "{} SELECT w.created_at,w.id,lower(t.title) {JOIN} WHERE {filter} AND w.id=$7",
                targets()
            );
            Some(
                sqlx::query_as(sqlx::AssertSqlSafe(sql))
                    .bind(identity.age_limit)
                    .bind(identity.profile_id)
                    .bind(identity.unlocked)
                    .bind(input.library_id)
                    .bind(&input.query)
                    .bind(input.available)
                    .bind(cursor)
                    .fetch_optional(&state.db)
                    .await?
                    .ok_or(ApiError(StatusCode::NOT_FOUND, "invalid_cursor"))?,
            )
        } else {
            None
        };
    let page = match input.sort {
        WatchlistSort::Added => {
            "($8::uuid IS NULL OR (w.created_at,w.id)<($7,$8)) ORDER BY w.created_at DESC,w.id DESC"
        }
        WatchlistSort::Title => {
            "($8::uuid IS NULL OR (lower(t.title),w.id)>($9,$8)) ORDER BY lower(t.title),w.id"
        }
    };
    let sql = format!(
        "{} SELECT jsonb_build_object('id',w.id,'choice',{CHOICE}) {JOIN} WHERE {filter} AND {page} LIMIT $10",
        targets()
    );
    let mut rows: Vec<Value> = sqlx::query_scalar(sqlx::AssertSqlSafe(sql))
        .bind(identity.age_limit)
        .bind(identity.profile_id)
        .bind(identity.unlocked)
        .bind(input.library_id)
        .bind(&input.query)
        .bind(input.available)
        .bind(anchor.as_ref().map(|a| a.0))
        .bind(anchor.as_ref().map(|a| a.1))
        .bind(anchor.map(|a| a.2))
        .bind(limit + 1)
        .fetch_all(&state.db)
        .await?;
    let more = rows.len() as i64 > limit;
    rows.truncate(limit as usize);
    crate::api::response(
        json!({"next_cursor":more.then(||&rows.last().unwrap()["id"]),"items":rows}),
    )
}

#[utoipa::path(
    post,
    path = "/watchlist-items",
    operation_id = "save_watchlist_entry",
    tag = "watchlist",
    summary = "Add to or remove from the watchlist",
    description = "Saves a movie or series to the caller's watchlist, or removes it with `saved: false`. Find titles with `search_library` or `search_collection_choices`.",
    request_body=WatchlistInput,
    responses((status = 200, description = "OK", body = crate::collections::models::WatchlistInput)),
    extensions(("x-pureportal" = json!({"mcp": "tool", "area": "library", "synonyms": ["watch later", "save", "bookmark"]})))
)]
pub async fn save(
    State(state): State<AppState>,
    headers: HeaderMap,
    Json(input): Json<WatchlistInput>,
) -> ApiResult<Json<WatchlistInput>> {
    let identity = auth::authenticate(&state, &headers).await?;
    let target = CollectionTarget::from(input.target);
    let mut tx = state.db.begin().await?;
    let identity = fresh(&mut tx, &identity).await?;
    let (library_id, _) = super::store::target(&state, &identity, target).await?;
    library(&mut tx, &identity, library_id).await?;
    lock_target(&mut tx, target, library_id).await?;
    sqlx::query(
        "SELECT pg_advisory_xact_lock(hashtextextended(current_schema() || ':watchlist:' || $1,0))",
    )
    .bind(identity.profile_id.to_string())
    .execute(&mut *tx)
    .await?;
    let (series, movie) = match input.target {
        WatchlistTarget::Series(id) => (Some(id), None),
        WatchlistTarget::Movie(id) => (None, Some(id)),
    };
    if input.saved {
        let count: i64 = sqlx::query_scalar("SELECT count(*) FROM watchlist WHERE profile_id=$1")
            .bind(identity.profile_id)
            .fetch_one(&mut *tx)
            .await?;
        let exists: bool = sqlx::query_scalar(
            "SELECT EXISTS(SELECT 1 FROM watchlist WHERE profile_id=$1 AND (series_id=$2 OR movie_id=$3))",
        )
        .bind(identity.profile_id)
        .bind(series)
        .bind(movie)
        .fetch_one(&mut *tx)
        .await?;
        if count >= 10000 && !exists {
            return Err(ApiError(StatusCode::CONFLICT, "watchlist_limit"));
        }
        sqlx::query("INSERT INTO watchlist(id,profile_id,library_id,series_id,movie_id) VALUES($1,$2,$3,$4,$5) ON CONFLICT DO NOTHING")
            .bind(Uuid::new_v4())
            .bind(identity.profile_id)
            .bind(library_id)
            .bind(series)
            .bind(movie)
            .execute(&mut *tx)
            .await?;
    } else {
        sqlx::query("DELETE FROM watchlist WHERE profile_id=$1 AND (series_id=$2 OR movie_id=$3)")
            .bind(identity.profile_id)
            .bind(series)
            .bind(movie)
            .execute(&mut *tx)
            .await?;
    }
    tx.commit().await?;
    Ok(Json(input))
}
