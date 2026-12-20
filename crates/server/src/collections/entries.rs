use super::{models::*, store::*};
use crate::{
    AppState, auth, catalog,
    error::{ApiError, ApiResult},
};
use axum::{
    Json,
    extract::{Path, Query, State},
    http::{HeaderMap, StatusCode},
};
use serde_json::{Value, json};
use uuid::Uuid;

#[utoipa::path(
    get,
    path = "/collections/{id}/entries",
    operation_id = "list_collection_entries",
    tag = "collections",
    summary = "List a collection's titles",
    description = "Lists the titles in a collection in their order.",
    params(("id"=Uuid,Path),EntryQuery),
    responses((status = 200, description = "OK", body = CollectionEntryPage)),
    extensions(("x-pureportal" = json!({"mcp": "catalog", "area": "library", "synonyms": ["contents"]})))
)]
pub async fn get(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(id): Path<Uuid>,
    Query(input): Query<EntryQuery>,
) -> ApiResult<Json<CollectionEntryPage>> {
    let identity = auth::authenticate(&state, &headers).await?;
    let limit = limit(input.limit)?;
    if input.cursor.is_some() && input.revision.is_none() {
        return Err(ApiError(
            StatusCode::BAD_REQUEST,
            "collection_revision_required",
        ));
    }
    let mut tx = state.db.begin().await?;
    let identity = fresh(&mut tx, &identity).await?;
    owned(&mut tx, &identity, id, input.revision).await?;
    let anchor: Option<i32> = if let Some(cursor) = input.cursor {
        Some(
            sqlx::query_scalar(
                "SELECT position FROM collection_entries WHERE collection_id=$1 AND id=$2",
            )
            .bind(id)
            .bind(cursor)
            .fetch_optional(&mut *tx)
            .await?
            .ok_or(ApiError(StatusCode::NOT_FOUND, "invalid_cursor"))?,
        )
    } else {
        None
    };
    let sql = format!(
        "{} SELECT jsonb_build_object('id',e.id,'position',e.position,'choice',{CHOICE}) FROM collection_entries e JOIN targets t ON t.library_id=e.library_id AND (t.target_type='item' AND t.id=e.item_id OR t.target_type='series' AND t.id=e.series_id OR t.target_type='release' AND t.id=e.release_id OR t.target_type='movie' AND t.id=e.movie_id) JOIN libraries l ON l.id=e.library_id WHERE {} AND {} AND e.collection_id=$4 AND ($5::integer IS NULL OR e.position>$5) ORDER BY e.position LIMIT $6",
        targets(),
        catalog::ACCESS,
        catalog::TARGET_AGE_ALLOWED
    );
    let mut rows: Vec<Value> = sqlx::query_scalar(sqlx::AssertSqlSafe(sql))
        .bind(identity.age_limit)
        .bind(identity.profile_id)
        .bind(identity.unlocked)
        .bind(id)
        .bind(anchor)
        .bind(limit + 1)
        .fetch_all(&mut *tx)
        .await?;
    let more = rows.len() as i64 > limit;
    rows.truncate(limit as usize);
    let collection = summary(&mut tx, id).await?;
    tx.commit().await?;
    crate::api::response(
        json!({"collection":collection,"next_cursor":more.then(||&rows.last().unwrap()["id"]),"items":rows}),
    )
}

#[utoipa::path(
    post,
    path = "/collections/{id}/entries",
    operation_id = "change_collection_entries",
    tag = "collections",
    summary = "Change a collection's titles",
    description = "Adds, removes or reorders titles in a collection. Send the `revision` from the collection; a changed collection answers with a conflict.",
    params(("id"=Uuid,Path)),
    request_body=CollectionEdit,
    responses((status = 200, description = "OK", body = Collection)),
    extensions(("x-pureportal" = json!({"mcp": "catalog", "area": "library", "synonyms": ["add to collection", "remove from collection", "reorder"]})))
)]
pub async fn edit(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(id): Path<Uuid>,
    Json(input): Json<CollectionEdit>,
) -> ApiResult<Json<Collection>> {
    let identity = auth::authenticate(&state, &headers).await?;
    let mut tx = state.db.begin().await?;
    let identity = fresh(&mut tx, &identity).await?;
    let (library_id, _) = owned(&mut tx, &identity, id, Some(input.revision)).await?;
    let mut entries: Vec<Uuid> = sqlx::query_scalar(
        "SELECT id FROM collection_entries WHERE collection_id=$1 ORDER BY position",
    )
    .bind(id)
    .fetch_all(&mut *tx)
    .await?;
    match input.action {
        CollectionAction::Add { target: selected } => {
            if entries.len() >= 10000 {
                return Err(ApiError(StatusCode::CONFLICT, "collection_entry_limit"));
            }
            let (selected_library, _) = target(&state, &identity, selected).await?;
            if selected_library != library_id {
                return Err(ApiError(
                    StatusCode::BAD_REQUEST,
                    "collection_library_mismatch",
                ));
            }
            lock_target(&mut tx, selected, library_id).await?;
            let (item, series, release, movie) = selected.columns();
            let duplicate:bool=sqlx::query_scalar("SELECT EXISTS(SELECT 1 FROM collection_entries WHERE collection_id=$1 AND (item_id=$2 OR series_id=$3 OR release_id=$4 OR movie_id=$5))").bind(id).bind(item).bind(series).bind(release).bind(movie).fetch_one(&mut *tx).await?;
            if duplicate {
                return Err(ApiError(StatusCode::CONFLICT, "collection_entry_exists"));
            }
            let position: i32 = sqlx::query_scalar(
                "SELECT COALESCE(max(position)+1,0) FROM collection_entries WHERE collection_id=$1",
            )
            .bind(id)
            .fetch_one(&mut *tx)
            .await?;
            sqlx::query("INSERT INTO collection_entries(id,collection_id,library_id,position,item_id,series_id,release_id,movie_id) VALUES($1,$2,$3,$4,$5,$6,$7,$8)").bind(Uuid::new_v4()).bind(id).bind(library_id).bind(position).bind(item).bind(series).bind(release).bind(movie).execute(&mut *tx).await?;
        }
        CollectionAction::Remove { entry_id } => {
            if !entries.contains(&entry_id) {
                return Err(ApiError(StatusCode::NOT_FOUND, "unavailable"));
            }
            sqlx::query("DELETE FROM collection_entries WHERE id=$1")
                .bind(entry_id)
                .execute(&mut *tx)
                .await?;
        }
        CollectionAction::Move {
            entry_id,
            before_id,
        } => {
            let position = entries
                .iter()
                .position(|entry| *entry == entry_id)
                .ok_or(ApiError(StatusCode::NOT_FOUND, "unavailable"))?;
            if before_id == Some(entry_id) {
                return Err(ApiError(StatusCode::BAD_REQUEST, "invalid_collection_move"));
            }
            entries.remove(position);
            let before = match before_id {
                Some(before) => entries
                    .iter()
                    .position(|entry| *entry == before)
                    .ok_or(ApiError(StatusCode::NOT_FOUND, "unavailable"))?,
                None => entries.len(),
            };
            entries.insert(before, entry_id);
            let positions: Vec<i32> = (0..entries.len() as i32).collect();
            sqlx::query("UPDATE collection_entries e SET position=u.position FROM UNNEST($1::uuid[],$2::integer[]) u(id,position) WHERE e.id=u.id AND e.collection_id=$3").bind(entries).bind(positions).bind(id).execute(&mut *tx).await?;
        }
    }
    sqlx::query("UPDATE collections SET revision=revision+1 WHERE id=$1")
        .bind(id)
        .execute(&mut *tx)
        .await?;
    let value = summary(&mut tx, id).await?;
    tx.commit().await?;
    crate::api::response(value)
}
