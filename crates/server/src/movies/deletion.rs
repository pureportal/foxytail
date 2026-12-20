use crate::{
    AppState, auth, catalog,
    error::{ApiError, ApiResult},
    requests,
};
use axum::{
    extract::{Path, State},
    http::{HeaderMap, StatusCode},
};
use sqlx::{Postgres, Transaction};
use std::{io::ErrorKind, path::Path as FilePath};
use uuid::Uuid;

#[derive(sqlx::FromRow)]
struct Target {
    file_id: Uuid,
    item_id: Uuid,
    path: String,
}

#[utoipa::path(
    delete,
    path = "/movies/{id}/files",
    operation_id = "delete_movie_files",
    tag = "movies",
    summary = "Delete a movie's files",
    description = "Deletes every file of a movie from disk and removes it from the library. Administrators with approved settings access only.",
    params(("id"=Uuid,Path)),
    responses((status = 204, description = "No Content")),
    extensions(("x-pureportal" = json!({"mcp": "catalog", "area": "library", "synonyms": ["remove movie", "free space"], "confirm": true})))
)]
pub async fn remove_all(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(id): Path<Uuid>,
) -> ApiResult<StatusCode> {
    remove(&state, &headers, id, None).await
}

#[utoipa::path(
    delete,
    path = "/movies/{id}/files/{fileId}",
    operation_id = "delete_movie_file",
    tag = "movies",
    summary = "Delete one file of a movie",
    description = "Deletes one file of a movie from disk, for example a lower-quality copy. Administrators with approved settings access only.",
    params(("id"=Uuid,Path),("fileId" =Uuid,Path)),
    responses((status = 204, description = "No Content")),
    extensions(("x-pureportal" = json!({"mcp": "catalog", "area": "library", "confirm": true})))
)]
pub async fn remove_one(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path((id, file_id)): Path<(Uuid, Uuid)>,
) -> ApiResult<StatusCode> {
    remove(&state, &headers, id, Some(file_id)).await
}

async fn remove(
    state: &AppState,
    headers: &HeaderMap,
    movie: Uuid,
    file: Option<Uuid>,
) -> ApiResult<StatusCode> {
    let identity = auth::authenticate(state, headers).await?;
    identity.require_admin()?;
    let mut tx = state.db.begin().await?;
    let identity =
        auth::session_identity(&mut tx, identity.session_id, identity.profile_id).await?;
    identity.require_admin()?;
    let sql = format!(
        "SELECT l.id FROM movie_works w JOIN libraries l ON l.id=w.library_id WHERE {} AND {} AND w.id=$4 FOR SHARE OF l",
        catalog::ACCESS,
        catalog::MOVIE_AGE_ALLOWED
    );
    let library: Uuid = sqlx::query_scalar(sqlx::AssertSqlSafe(sql))
        .bind(identity.age_limit)
        .bind(identity.profile_id)
        .bind(identity.unlocked)
        .bind(movie)
        .fetch_optional(&mut *tx)
        .await?
        .ok_or(ApiError(StatusCode::NOT_FOUND, "unavailable"))?;
    let busy: bool = sqlx::query_scalar(
        "SELECT EXISTS(SELECT 1 FROM import_journal WHERE library_id=$1 AND state IN ('copying','copied'))
            OR EXISTS(SELECT 1 FROM storage_moves WHERE library_id=$1 AND state IN ('copying','publishing','cleanup'))",
    )
    .bind(library)
    .fetch_one(&mut *tx)
    .await?;
    if busy {
        return Err(ApiError(StatusCode::CONFLICT, "library_in_use"));
    }
    let targets: Vec<Target> = sqlx::query_as(
        "SELECT f.id file_id,f.item_id,f.path FROM movie_items m JOIN media_files f ON f.item_id=m.item_id WHERE m.movie_id=$1 AND ($2::uuid IS NULL OR f.id=$2) ORDER BY f.path FOR UPDATE OF f",
    )
    .bind(movie)
    .bind(file)
    .fetch_all(&mut *tx)
    .await?;
    if targets.is_empty() {
        return Err(ApiError(StatusCode::NOT_FOUND, "unavailable"));
    }
    let files: Vec<Uuid> = targets.iter().map(|target| target.file_id).collect();
    let items: Vec<Uuid> = targets.iter().map(|target| target.item_id).collect();
    let playing: bool = sqlx::query_scalar("SELECT EXISTS(SELECT 1 FROM playback_sessions WHERE file_id=ANY($1) AND NOT cancelled AND expires_at>now())")
        .bind(&files)
        .fetch_one(&mut *tx)
        .await?;
    if playing {
        return Err(ApiError(StatusCode::CONFLICT, "file_playing"));
    }
    let folders: Vec<String> =
        sqlx::query_scalar("SELECT path FROM library_folders WHERE library_id=$1")
            .bind(library)
            .fetch_all(&mut *tx)
            .await?;
    let inside = |path: &str| {
        let path = FilePath::new(path);
        folders
            .iter()
            .any(|folder| path.starts_with(folder) && path != FilePath::new(folder))
    };
    if !targets.iter().all(|target| inside(&target.path)) {
        return Err(ApiError(StatusCode::CONFLICT, "file_outside_library"));
    }
    let subtitles: Vec<String> = sqlx::query_scalar(
        "SELECT DISTINCT s.path FROM media_subtitles s WHERE s.file_id=ANY($1) AND NOT EXISTS(SELECT 1 FROM media_subtitles other WHERE other.path=s.path AND NOT other.file_id=ANY($1))",
    )
    .bind(&files)
    .fetch_all(&mut *tx)
    .await?;
    let affected: Vec<Uuid> =
        sqlx::query_scalar("SELECT DISTINCT request_id FROM request_items WHERE item_id=ANY($1)")
            .bind(&items)
            .fetch_all(&mut *tx)
            .await?;
    forget(&mut tx, movie, &files, &items).await?;
    for request in affected {
        requests::coverage::refresh_in(&mut tx, request).await?;
    }
    for target in &targets {
        sqlx::query(
            "INSERT INTO audit_events(account_id,action,object_id) VALUES($1,'media_file_deleted',$2)",
        )
        .bind(identity.account_id)
        .bind(target.file_id)
        .execute(&mut *tx)
        .await?;
    }
    for target in &targets {
        delete_from_disk(&target.path).await?;
    }
    for subtitle in subtitles.iter().filter(|path| inside(path)) {
        if let Err(error) = delete_from_disk(subtitle).await {
            tracing::warn!(
                error_code = error.1,
                "Subtitle file kept after its movie file was deleted"
            );
        }
    }
    tx.commit().await?;
    Ok(StatusCode::NO_CONTENT)
}

async fn forget(
    tx: &mut Transaction<'_, Postgres>,
    movie: Uuid,
    files: &[Uuid],
    items: &[Uuid],
) -> ApiResult<()> {
    sqlx::query("DELETE FROM playback_sessions WHERE file_id=ANY($1)")
        .bind(files)
        .execute(&mut **tx)
        .await?;
    sqlx::query("DELETE FROM media_files WHERE id=ANY($1)")
        .bind(files)
        .execute(&mut **tx)
        .await?;
    let keep: Uuid = sqlx::query_scalar(
        "SELECT m.item_id FROM movie_items m JOIN items i ON i.id=m.item_id WHERE m.movie_id=$1 ORDER BY (m.extra_type IS NOT NULL),EXISTS(SELECT 1 FROM media_files f WHERE f.item_id=m.item_id) DESC,i.updated_at DESC,i.id LIMIT 1",
    )
    .bind(movie)
    .fetch_one(&mut **tx)
    .await?;
    sqlx::query("DELETE FROM items i WHERE i.id=ANY($1) AND i.id<>$2 AND NOT EXISTS(SELECT 1 FROM media_files f WHERE f.item_id=i.id)")
        .bind(items)
        .bind(keep)
        .execute(&mut **tx)
        .await?;
    Ok(())
}

async fn delete_from_disk(path: &str) -> ApiResult<()> {
    match tokio::fs::remove_file(path).await {
        Ok(()) => Ok(()),
        Err(error) if error.kind() == ErrorKind::NotFound => Ok(()),
        Err(error) => {
            tracing::warn!(error_kind = ?error.kind(), "Movie file could not be deleted");
            Err(ApiError(StatusCode::CONFLICT, "file_delete_failed"))
        }
    }
}
