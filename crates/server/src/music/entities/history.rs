use super::*;
use axum::extract::Query;
use pureportal_api::cursor::{Page, page_of};

#[derive(sqlx::FromRow)]
struct HistoryRow {
    id: i64,
    previous: Value,
    next: Value,
    source_fields: Value,
    revision: i64,
    changed_at: chrono::DateTime<chrono::Utc>,
}

#[utoipa::path(
    get,
    path = "/music-entities/{id}/metadata-history",
    operation_id = "list_music_metadata_history",
    tag = "music",
    summary = "List music metadata changes",
    description = "Lists earlier metadata of an artist, album or track that can be restored.",
    params(("id" = Uuid, Path, description = "Artist, album or track ID"), crate::music::entities::EntityKindQuery, crate::api::Pagination),
    responses((status = 200, description = "OK", body = Page<MusicEntityHistory>)),
    extensions(("x-pureportal" = json!({"mcp": "catalog", "area": "library"})))
)]
pub async fn list(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(id): Path<Uuid>,
    Query(EntityKindQuery { kind }): Query<EntityKindQuery>,
    Query(page): Query<crate::api::Pagination>,
) -> ApiResult<Json<Page<MusicEntityHistory>>> {
    let limit = crate::api::limit(page.limit)?;
    let before: Option<i64> = crate::api::cursor(page.cursor.as_deref())?;
    let identity = auth::authenticate(&state, &headers).await?;
    identity.require_admin()?;
    let mut tx = state.db.begin().await?;
    let (_, entity) = current(&mut tx, &identity, kind, id).await?;
    let column = kind.history_column();
    let rows: Vec<HistoryRow> = sqlx::query_as(sqlx::AssertSqlSafe(format!(
        "SELECT id,previous,next,source_fields,revision,changed_at FROM music_entity_history WHERE {column}=$1 AND ($2::bigint IS NULL OR id<$2) ORDER BY id DESC LIMIT $3"
    )))
    .bind(id)
    .bind(before)
    .bind(limit as i64 + 1)
    .fetch_all(&mut *tx)
    .await?;
    let items: Vec<MusicEntityHistory> = rows
        .into_iter()
        .map(|row| {
            let record = Record {
                library_id: entity.library_id,
                revision: row.revision,
                source_fields: row.source_fields,
                overrides: row.next,
            };
            let next = record.metadata(kind, id);
            let previous = Record {
                overrides: row.previous,
                revision: row.revision - 1,
                ..record
            }
            .metadata(kind, id);
            MusicEntityHistory {
                id: row.id,
                revision: row.revision,
                previous,
                next,
                changed_at: row.changed_at,
            }
        })
        .collect();
    tx.commit().await?;
    Ok(Json(page_of(items, limit, |item| item.id)))
}

#[utoipa::path(
    post,
    path = "/music-entities/{id}/restore-metadata",
    operation_id = "restore_music_metadata",
    tag = "music",
    summary = "Restore earlier music metadata",
    description = "Puts back metadata of an artist, album or track from `list_music_metadata_history`.",
    params(("id" = Uuid, Path, description = "Artist, album or track ID"), crate::music::entities::EntityKindQuery),
    request_body=MusicEntityRestore,
    responses((status = 200, description = "OK", body = MusicEntityMetadata)),
    extensions(("x-pureportal" = json!({"mcp": "catalog", "area": "library"})))
)]
pub async fn restore(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(id): Path<Uuid>,
    Query(EntityKindQuery { kind }): Query<EntityKindQuery>,
    Json(input): Json<MusicEntityRestore>,
) -> ApiResult<Json<MusicEntityMetadata>> {
    let history_id = input.history_id;
    let identity = auth::authenticate(&state, &headers).await?;
    identity.require_admin()?;
    let mut tx = state.db.begin().await?;
    let (identity, row) = current(&mut tx, &identity, kind, id).await?;
    let column = kind.history_column();
    let previous: Option<Value> = sqlx::query_scalar(sqlx::AssertSqlSafe(format!(
        "SELECT previous FROM music_entity_history WHERE {column}=$1 AND id=$2"
    )))
    .bind(id)
    .bind(history_id)
    .fetch_optional(&mut *tx)
    .await?;
    let previous = previous.ok_or(ApiError(StatusCode::NOT_FOUND, "unavailable"))?;
    let next = save(&mut tx, &identity, kind, id, row, input.revision, previous).await?;
    tx.commit().await?;
    Ok(Json(next))
}
