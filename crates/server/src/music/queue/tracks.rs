use crate::{
    AppState,
    api::{Pagination, models::CatalogPage},
    auth,
    catalog::{ACCESS, ITEM_VALUE},
    error::ApiResult,
};
use axum::{
    Json,
    extract::{Query, State},
    http::HeaderMap,
};
use pureportal_api::cursor::page_of;
use serde_json::{Value, json};

#[utoipa::path(
    get,
    path = "/music-queue-tracks",
    operation_id = "list_music_queue_tracks",
    tag = "queues",
    summary = "List the tracks in the music queue",
    description = "Lists the caller's queued tracks in play order, starting with the current one.",
    params(Pagination),
    responses((status = 200, description = "OK", body = CatalogPage)),
    extensions(("x-pureportal" = json!({"mcp": "excluded", "area": "playback", "reason": "Streams and sessions are for the caller's own player"})))
)]
pub async fn list(
    State(state): State<AppState>,
    headers: HeaderMap,
    Query(input): Query<Pagination>,
) -> ApiResult<Json<CatalogPage>> {
    let identity = auth::authenticate(&state, &headers).await?;
    let limit = crate::api::limit(input.limit)?;
    let after: Option<i64> = crate::api::cursor(input.cursor.as_deref())?;
    let sql = format!(
        "WITH queued AS (SELECT row_number() OVER (ORDER BY entries.ordinal)-1 AS place,entries.track,entries.ordinal<=q.position AS played FROM music_queues q CROSS JOIN LATERAL unnest(q.items) WITH ORDINALITY AS entries(track,ordinal) JOIN items i ON i.id=entries.track JOIN libraries l ON l.id=i.library_id WHERE q.profile_id=$2 AND {ACCESS} AND i.kind='music' AND NOT l.protected), \
        first AS (SELECT least(count(*) FILTER(WHERE played),count(*)-1) AS place FROM queued) \
        SELECT queued.place,{ITEM_VALUE} FROM queued CROSS JOIN first JOIN items i ON i.id=queued.track JOIN libraries l ON l.id=i.library_id LEFT JOIN progress p ON p.item_id=i.id AND p.profile_id=$2 WHERE queued.place>=coalesce($4+1,first.place) ORDER BY queued.place LIMIT $5"
    );
    let rows: Vec<(i64, Value)> = sqlx::query_as(sqlx::AssertSqlSafe(sql))
        .bind(identity.age_limit)
        .bind(identity.profile_id)
        .bind(identity.unlocked)
        .bind(after)
        .bind(limit as i64 + 1)
        .fetch_all(&state.db)
        .await?;
    let page = page_of(rows, limit, |(place, _)| *place);
    crate::api::response(json!({
        "items": page.items.into_iter().map(|(_, track)| track).collect::<Vec<_>>(),
        "next_cursor": page.next_cursor,
    }))
}
