use super::*;
use axum::extract::Query;
use serde::Deserialize;

#[derive(Deserialize, utoipa::IntoParams)]
#[into_params(parameter_in=Query)]
pub struct HistoryQuery {
    pub cursor: Option<i64>,
}

#[derive(sqlx::FromRow)]
struct HistoryRow {
    id: i64,
    previous: Value,
    next: Value,
    source_fields: Value,
    revision: i64,
    changed_at: chrono::DateTime<chrono::Utc>,
}

#[utoipa::path(get,path="/api/v1/music/metadata/{kind}/{id}/history",operation_id="music_metadata_history",tag="music",params(("kind"=MusicEntityKind,Path),("id"=Uuid,Path),HistoryQuery),responses((status=200,body=MusicEntityHistoryPage),(status="default",body=crate::api::models::Error)),security(("bearer"=[]),("cookie"=[])))]
pub async fn list(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path((kind, id)): Path<(MusicEntityKind, Uuid)>,
    Query(query): Query<HistoryQuery>,
) -> ApiResult<Json<MusicEntityHistoryPage>> {
    if query.cursor.is_some_and(|cursor| cursor < 1) {
        return Err(ApiError(StatusCode::BAD_REQUEST, "invalid_history_cursor"));
    }
    let identity = auth::authenticate(&state, &headers).await?;
    identity.require_admin()?;
    let mut tx = state.db.begin().await?;
    let (_, entity) = current(&mut tx, &identity, kind, id).await?;
    let column = kind.history_column();
    let mut rows: Vec<HistoryRow> = sqlx::query_as(sqlx::AssertSqlSafe(format!(
        "SELECT id,previous,next,source_fields,revision,changed_at FROM music_entity_history WHERE {column}=$1 AND ($2::bigint IS NULL OR id<$2) ORDER BY id DESC LIMIT 51"
    )))
    .bind(id)
    .bind(query.cursor)
    .fetch_all(&mut *tx)
    .await?;
    let more = rows.len() > 50;
    rows.truncate(50);
    let next_cursor = more.then(|| rows.last().unwrap().id);
    let items = rows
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
    Ok(Json(MusicEntityHistoryPage { items, next_cursor }))
}

#[utoipa::path(post,path="/api/v1/music/metadata/{kind}/{id}/history/{history_id}/restore",operation_id="music_metadata_restore",tag="music",params(("kind"=MusicEntityKind,Path),("id"=Uuid,Path),("history_id"=i64,Path)),request_body=MusicEntityRestore,responses((status=200,body=MusicEntityMetadata),(status="default",body=crate::api::models::Error)),security(("bearer"=[]),("cookie"=[],"csrf"=[])))]
pub async fn restore(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path((kind, id, history_id)): Path<(MusicEntityKind, Uuid, i64)>,
    Json(input): Json<MusicEntityRestore>,
) -> ApiResult<Json<MusicEntityMetadata>> {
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
