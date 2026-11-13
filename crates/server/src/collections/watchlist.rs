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

#[utoipa::path(get,path="/api/v1/watchlist",operation_id="watchlist_list",tag="collections",params(CollectionQuery),responses((status=200,body=WatchlistPage),(status="default",body=crate::api::models::Error)),security(("bearer"=[]),("cookie"=[])))]
pub async fn list(
    State(state): State<AppState>,
    headers: HeaderMap,
    Query(input): Query<CollectionQuery>,
) -> ApiResult<Json<WatchlistPage>> {
    let identity = auth::authenticate(&state, &headers).await?;
    let limit = limit(input.limit)?;
    let filter = format!(
        "{} AND w.profile_id=$2 AND ($4::uuid IS NULL OR w.library_id=$4)",
        catalog::ACCESS
    );
    let anchor: Option<(chrono::DateTime<chrono::Utc>, Uuid)> = if let Some(cursor) = input.cursor {
        let sql = format!(
            "SELECT w.created_at,w.id FROM watchlist w JOIN libraries l ON l.id=w.library_id WHERE {filter} AND w.id=$5"
        );
        Some(
            sqlx::query_as(sqlx::AssertSqlSafe(sql))
                .bind(identity.age_limit)
                .bind(identity.profile_id)
                .bind(identity.unlocked)
                .bind(input.library_id)
                .bind(cursor)
                .fetch_optional(&state.db)
                .await?
                .ok_or(ApiError(StatusCode::NOT_FOUND, "invalid_cursor"))?,
        )
    } else {
        None
    };
    let sql = format!(
        "{} SELECT jsonb_build_object('id',w.id,'choice',{CHOICE}) FROM watchlist w JOIN targets t ON t.library_id=w.library_id AND (w.item_id=t.id AND t.target_type='item' OR w.series_id=t.id AND t.target_type='series' OR w.movie_id=t.id AND t.target_type='movie') JOIN libraries l ON l.id=w.library_id WHERE {filter} AND {age} AND ($6::uuid IS NULL OR (w.created_at,w.id)<($5,$6)) ORDER BY w.created_at DESC,w.id DESC LIMIT $7",
        targets(),
        age = catalog::TARGET_AGE_ALLOWED
    );
    let mut rows: Vec<Value> = sqlx::query_scalar(sqlx::AssertSqlSafe(sql))
        .bind(identity.age_limit)
        .bind(identity.profile_id)
        .bind(identity.unlocked)
        .bind(input.library_id)
        .bind(anchor.as_ref().map(|a| a.0))
        .bind(anchor.map(|a| a.1))
        .bind(limit + 1)
        .fetch_all(&state.db)
        .await?;
    let more = rows.len() as i64 > limit;
    rows.truncate(limit as usize);
    crate::api::response(
        json!({"next_cursor":more.then(||&rows.last().unwrap()["id"]),"items":rows}),
    )
}

#[utoipa::path(put,path="/api/v1/watchlist",operation_id="watchlist_save",tag="collections",request_body=WatchlistInput,responses((status=204),(status="default",body=crate::api::models::Error)),security(("bearer"=[]),("cookie"=[],"csrf"=[])))]
pub async fn save(
    State(state): State<AppState>,
    headers: HeaderMap,
    Json(input): Json<WatchlistInput>,
) -> ApiResult<StatusCode> {
    let identity = auth::authenticate(&state, &headers).await?;
    if matches!(input.target, CollectionTarget::Release(_)) {
        return Err(ApiError(
            StatusCode::BAD_REQUEST,
            "invalid_watchlist_target",
        ));
    }
    let mut tx = state.db.begin().await?;
    let identity = fresh(&mut tx, &identity).await?;
    let (library_id, choice) = target(&state, &identity, input.target).await?;
    if choice["kind"] == "music" {
        return Err(ApiError(
            StatusCode::BAD_REQUEST,
            "invalid_watchlist_target",
        ));
    }
    library(&mut tx, &identity, library_id).await?;
    lock_target(&mut tx, input.target, library_id).await?;
    sqlx::query(
        "SELECT pg_advisory_xact_lock(hashtextextended(current_schema() || ':watchlist:' || $1,0))",
    )
    .bind(identity.profile_id.to_string())
    .execute(&mut *tx)
    .await?;
    let (item, series, _, movie) = input.target.columns();
    if input.saved {
        let count: i64 = sqlx::query_scalar("SELECT count(*) FROM watchlist WHERE profile_id=$1")
            .bind(identity.profile_id)
            .fetch_one(&mut *tx)
            .await?;
        let exists:bool=sqlx::query_scalar("SELECT EXISTS(SELECT 1 FROM watchlist WHERE profile_id=$1 AND (item_id=$2 OR series_id=$3 OR movie_id=$4))").bind(identity.profile_id).bind(item).bind(series).bind(movie).fetch_one(&mut *tx).await?;
        if count >= 10000 && !exists {
            return Err(ApiError(StatusCode::CONFLICT, "watchlist_limit"));
        }
        sqlx::query("INSERT INTO watchlist(id,profile_id,library_id,item_id,series_id,movie_id) VALUES($1,$2,$3,$4,$5,$6) ON CONFLICT DO NOTHING").bind(Uuid::new_v4()).bind(identity.profile_id).bind(library_id).bind(item).bind(series).bind(movie).execute(&mut *tx).await?;
    } else {
        sqlx::query("DELETE FROM watchlist WHERE profile_id=$1 AND (item_id=$2 OR series_id=$3 OR movie_id=$4)")
            .bind(identity.profile_id)
            .bind(item)
            .bind(series)
            .bind(movie)
            .execute(&mut *tx)
            .await?;
    }
    tx.commit().await?;
    Ok(StatusCode::NO_CONTENT)
}
