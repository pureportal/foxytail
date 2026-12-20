mod import;
pub(crate) use import::run;

use crate::{
    AppState, auth,
    error::{ApiError, ApiResult},
    jobs,
};
use axum::{
    Json,
    body::Bytes,
    extract::{Path, Query, State},
    http::{HeaderMap, StatusCode},
};
use pureportal_api::cursor::Page;
use serde::{Deserialize, Serialize};
use serde_json::json;
use std::path::PathBuf;
use tokio::io::{AsyncSeekExt, AsyncWriteExt};
use uuid::Uuid;

pub const CHUNK_BYTES: usize = 8 * 1024 * 1024;
pub const CHUNK_BODY_LIMIT: usize = CHUNK_BYTES + 64 * 1024;
const LARGEST_UPLOAD: u64 = 2 * 1024 * 1024 * 1024 * 1024;

#[derive(Clone, Debug, Deserialize, Serialize, utoipa::ToSchema)]
#[serde(tag = "type", rename_all = "snake_case", deny_unknown_fields)]
pub enum UploadTarget {
    #[schema(rename_all = "camelCase")]
    Movie { movie_id: Uuid },
    #[schema(rename_all = "camelCase")]
    Series { series_id: Uuid },
    #[schema(rename_all = "camelCase")]
    Title {
        #[schema(max_length = 40)]
        kind: String,
        #[schema(max_length = 12)]
        tmdb_id: String,
        protected: bool,
    },
    Book {
        category: crate::books::models::BookCategory,
    },
}

#[derive(Deserialize, utoipa::ToSchema)]
#[schema(rename_all = "camelCase")]
#[serde(deny_unknown_fields)]
pub struct UploadInput {
    #[schema(max_length = 255)]
    name: String,
    size: u64,
    target: UploadTarget,
}

#[derive(Serialize, utoipa::ToSchema, sqlx::FromRow)]
#[schema(rename_all = "camelCase")]
pub struct Upload {
    pub id: Uuid,
    pub name: String,
    pub size: i64,
    pub received: i64,
    pub state: String,
    pub error_code: Option<String>,
    pub season: Option<i32>,
    pub episode: Option<i32>,
    pub item_id: Option<Uuid>,
    #[schema(value_type = UploadTarget)]
    pub target: serde_json::Value,
    pub created_at: chrono::DateTime<chrono::Utc>,
    #[sqlx(skip)]
    pub chunk_bytes: usize,
}

const COLUMNS: &str =
    "id,name,size,received,state,error_code,season,episode,item_id,target,created_at";

fn staging(state: &AppState) -> PathBuf {
    state.config.data_root.join("incoming").join("uploads")
}

pub(crate) fn partial(state: &AppState, id: Uuid) -> PathBuf {
    staging(state).join(format!("{}.part", id.simple()))
}

pub(crate) fn received_file(state: &AppState, id: Uuid, name: &str) -> PathBuf {
    staging(state).join(id.simple().to_string()).join(name)
}

fn valid_name(name: &str, target: &UploadTarget) -> bool {
    !name.is_empty()
        && name.len() <= 255
        && name != "."
        && name != ".."
        && !name.starts_with('.')
        && !name
            .chars()
            .any(|character| character.is_control() || matches!(character, '/' | '\\' | ':'))
        && match target {
            UploadTarget::Book { .. } => crate::books::format(std::path::Path::new(name)).is_some(),
            _ => crate::media::supported_file(std::path::Path::new(name)),
        }
}

async fn target_protection(
    state: &AppState,
    identity: &auth::Identity,
    target: &UploadTarget,
) -> ApiResult<bool> {
    let entity = match target {
        UploadTarget::Movie { movie_id } => Some(("movie_works w", "w", *movie_id)),
        UploadTarget::Series { series_id } => Some(("tv_series w", "w", *series_id)),
        UploadTarget::Title {
            kind,
            tmdb_id,
            protected,
        } => {
            if !matches!(kind.as_str(), "movie" | "series" | "anime")
                || tmdb_id.is_empty()
                || tmdb_id.len() > 12
                || !tmdb_id.bytes().all(|byte| byte.is_ascii_digit())
            {
                return Err(ApiError(StatusCode::BAD_REQUEST, "invalid_upload_target"));
            }
            if *protected && !(identity.unlocked && identity.adult) {
                return Err(ApiError(StatusCode::NOT_FOUND, "unavailable"));
            }
            None
        }
        UploadTarget::Book { .. } => return Ok(false),
    };
    let Some((table, alias, id)) = entity else {
        return Ok(matches!(
            target,
            UploadTarget::Title {
                protected: true,
                ..
            }
        ));
    };
    let sql = format!(
        "SELECT l.protected FROM {table} JOIN libraries l ON l.id={alias}.library_id WHERE {} AND {alias}.id=$4",
        crate::catalog::ACCESS
    );
    let protected: bool = sqlx::query_scalar(sqlx::AssertSqlSafe(sql))
        .bind(identity.age_limit)
        .bind(identity.profile_id)
        .bind(identity.unlocked)
        .bind(id)
        .fetch_optional(&state.db)
        .await?
        .ok_or(ApiError(StatusCode::NOT_FOUND, "unavailable"))?;
    Ok(protected)
}

async fn read(state: &AppState, identity: &auth::Identity, id: Uuid) -> ApiResult<Upload> {
    let sql = format!(
        "SELECT {COLUMNS} FROM uploads WHERE id=$1 AND profile_id=$2 AND (NOT protected OR $3)"
    );
    let mut upload: Upload = sqlx::query_as(sqlx::AssertSqlSafe(sql))
        .bind(id)
        .bind(identity.profile_id)
        .bind(identity.unlocked)
        .fetch_optional(&state.db)
        .await?
        .ok_or(ApiError(StatusCode::NOT_FOUND, "unavailable"))?;
    upload.chunk_bytes = CHUNK_BYTES;
    Ok(upload)
}

#[utoipa::path(
    post,
    path = "/uploads",
    operation_id = "create_upload",
    tag = "uploads",
    summary = "Start an upload",
    description = "Starts a resumable upload of a media file into a library.",
    request_body = UploadInput,
    responses((status = 201, description = "Created", body = Upload)),
    extensions(("x-pureportal" = json!({"mcp": "excluded", "area": "downloads", "reason": "Uploads send files from the user's device"})))
)]
pub async fn create(
    State(state): State<AppState>,
    headers: HeaderMap,
    Json(input): Json<UploadInput>,
) -> ApiResult<axum::response::Response> {
    let identity = auth::authenticate(&state, &headers).await?;
    identity.require_settings()?;
    let name = input.name.trim().to_owned();
    if !valid_name(&name, &input.target) {
        return Err(ApiError(StatusCode::BAD_REQUEST, "unsupported_upload"));
    }
    if input.size == 0 || input.size > LARGEST_UPLOAD {
        return Err(ApiError(StatusCode::BAD_REQUEST, "invalid_upload_size"));
    }
    let protected = target_protection(&state, &identity, &input.target).await?;
    let directory = staging(&state);
    tokio::fs::create_dir_all(&directory).await.map_err(|_| {
        ApiError(
            StatusCode::INTERNAL_SERVER_ERROR,
            "upload_storage_unavailable",
        )
    })?;
    let room = crate::media::disk::usage(&directory).await.map_err(|_| {
        ApiError(
            StatusCode::INTERNAL_SERVER_ERROR,
            "upload_storage_unavailable",
        )
    })?;
    if room.available.saturating_sub(room.total / 100) < input.size {
        return Err(ApiError(
            StatusCode::INSUFFICIENT_STORAGE,
            "insufficient_space",
        ));
    }
    let id = Uuid::new_v4();
    tokio::fs::File::create(partial(&state, id))
        .await
        .map_err(|_| {
            ApiError(
                StatusCode::INTERNAL_SERVER_ERROR,
                "upload_storage_unavailable",
            )
        })?;
    sqlx::query(
        "INSERT INTO uploads(id,profile_id,name,size,target,protected) VALUES($1,$2,$3,$4,$5,$6)",
    )
    .bind(id)
    .bind(identity.profile_id)
    .bind(&name)
    .bind(input.size as i64)
    .bind(json!(input.target))
    .bind(protected)
    .execute(&state.db)
    .await?;
    Ok(crate::api::created(
        format!("/api/v1/uploads/{id}"),
        read(&state, &identity, id).await?,
    ))
}

#[derive(Deserialize, utoipa::IntoParams)]
#[into_params(rename_all = "camelCase")]
#[serde(deny_unknown_fields)]
pub struct ChunkQuery {
    offset: u64,
}

pub async fn append(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(id): Path<Uuid>,
    Query(query): Query<ChunkQuery>,
    body: Bytes,
) -> ApiResult<Json<serde_json::Value>> {
    let identity = auth::authenticate(&state, &headers).await?;
    identity.require_admin()?;
    let mut tx = state.db.begin().await?;
    let (size, received, upload_state, protected, name): (i64, i64, String, bool, String) = sqlx::query_as("SELECT size,received,state,protected,name FROM uploads WHERE id=$1 AND profile_id=$2 FOR UPDATE")
        .bind(id)
        .bind(identity.profile_id)
        .fetch_optional(&mut *tx)
        .await?
        .ok_or(ApiError(StatusCode::NOT_FOUND, "unavailable"))?;
    if protected && !identity.unlocked {
        return Err(ApiError(StatusCode::NOT_FOUND, "unavailable"));
    }
    if upload_state != "receiving" {
        return Err(ApiError(StatusCode::CONFLICT, "upload_not_receiving"));
    }
    if query.offset != received as u64 {
        return Err(ApiError(StatusCode::CONFLICT, "upload_offset_mismatch"));
    }
    let next = received as u64 + body.len() as u64;
    if body.is_empty() || body.len() > CHUNK_BYTES || next > size as u64 {
        return Err(ApiError(StatusCode::BAD_REQUEST, "invalid_upload_chunk"));
    }
    let path = partial(&state, id);
    let failed = |_| {
        ApiError(
            StatusCode::INTERNAL_SERVER_ERROR,
            "upload_storage_unavailable",
        )
    };
    let mut file = tokio::fs::OpenOptions::new()
        .write(true)
        .open(&path)
        .await
        .map_err(failed)?;
    file.set_len(received as u64).await.map_err(failed)?;
    file.seek(std::io::SeekFrom::Start(received as u64))
        .await
        .map_err(failed)?;
    file.write_all(&body).await.map_err(failed)?;
    file.sync_data().await.map_err(failed)?;
    drop(file);
    let complete = next == size as u64;
    sqlx::query("UPDATE uploads SET received=$2,state=CASE WHEN $3 THEN 'queued' ELSE state END,updated_at=now() WHERE id=$1")
        .bind(id)
        .bind(next as i64)
        .bind(complete)
        .execute(&mut *tx)
        .await?;
    if complete {
        let destination = received_file(&state, id, &name);
        tokio::fs::create_dir_all(destination.parent().expect("upload directory"))
            .await
            .map_err(failed)?;
        tokio::fs::rename(&path, &destination)
            .await
            .map_err(failed)?;
        jobs::enqueue_in(
            &mut tx,
            "upload_import",
            json!({"upload_id":id}),
            format!("upload_import:{id}"),
        )
        .await?;
    }
    tx.commit().await?;
    let upload = read(&state, &identity, id).await?;
    Ok(Json(crate::api::to_camel(json!(upload))))
}

#[utoipa::path(
    get,
    path = "/uploads",
    operation_id = "list_uploads",
    tag = "uploads",
    summary = "List uploads",
    description = "Lists the caller's uploads and their progress.",
    params(crate::api::Pagination),
    responses((status = 200, description = "OK", body = Page<Upload>)),
    extensions(("x-pureportal" = json!({"mcp": "excluded", "area": "downloads", "reason": "Uploads send files from the user's device"})))
)]
pub async fn list(
    State(state): State<AppState>,
    headers: HeaderMap,
    Query(page): Query<crate::api::Pagination>,
) -> ApiResult<Json<Page<Upload>>> {
    let identity = auth::authenticate(&state, &headers).await?;
    identity.require_admin()?;
    let sql = format!(
        "SELECT {COLUMNS} FROM uploads WHERE profile_id=$1 AND (NOT protected OR $2) AND state NOT IN ('imported','cancelled') ORDER BY created_at DESC,id LIMIT 100"
    );
    let mut uploads: Vec<Upload> = sqlx::query_as(sqlx::AssertSqlSafe(sql))
        .bind(identity.profile_id)
        .bind(identity.unlocked)
        .fetch_all(&state.db)
        .await?;
    for upload in &mut uploads {
        upload.chunk_bytes = CHUNK_BYTES;
    }
    Ok(Json(page.apply(uploads, |upload| upload.id)?))
}

#[utoipa::path(
    get,
    path = "/uploads/{id}",
    operation_id = "get_upload",
    tag = "uploads",
    summary = "Get an upload",
    description = "Returns an upload's progress and the offset to continue from.",
    params(("id" = Uuid, Path)),
    responses((status = 200, description = "OK", body = Upload)),
    extensions(("x-pureportal" = json!({"mcp": "excluded", "area": "downloads", "reason": "Uploads send files from the user's device"})))
)]
pub async fn inspect(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(id): Path<Uuid>,
) -> ApiResult<Json<Upload>> {
    let identity = auth::authenticate(&state, &headers).await?;
    identity.require_admin()?;
    Ok(Json(read(&state, &identity, id).await?))
}

#[derive(Deserialize, utoipa::ToSchema)]
#[schema(rename_all = "camelCase")]
#[serde(deny_unknown_fields)]
pub struct EpisodeInput {
    season: u32,
    episode: u32,
}

#[utoipa::path(
    put,
    path = "/uploads/{id}/episode",
    operation_id = "set_upload_episode",
    tag = "uploads",
    summary = "Set an uploaded episode",
    description = "Sets which series episode an uploaded file is.",
    params(("id" = Uuid, Path)),
    request_body = EpisodeInput,
    responses((status = 200, description = "OK", body = Upload)),
    extensions(("x-pureportal" = json!({"mcp": "excluded", "area": "downloads", "reason": "Uploads send files from the user's device"})))
)]
pub async fn episode(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(id): Path<Uuid>,
    Json(input): Json<EpisodeInput>,
) -> ApiResult<Json<Upload>> {
    let identity = auth::authenticate(&state, &headers).await?;
    identity.require_admin()?;
    if input.season > 10000 || input.episode == 0 || input.episode > 100000 {
        return Err(ApiError(StatusCode::BAD_REQUEST, "invalid_episode"));
    }
    let mut tx = state.db.begin().await?;
    let updated = sqlx::query("UPDATE uploads SET season=$4,episode=$5,state='queued',error_code=NULL,updated_at=now() WHERE id=$1 AND profile_id=$2 AND (NOT protected OR $3) AND state='needs_attention' AND (target->>'type'='series' OR (target->>'type'='title' AND target->>'kind' IN ('series','anime')))")
        .bind(id)
        .bind(identity.profile_id)
        .bind(identity.unlocked)
        .bind(input.season as i32)
        .bind(input.episode as i32)
        .execute(&mut *tx)
        .await?
        .rows_affected();
    if updated != 1 {
        return Err(ApiError(StatusCode::CONFLICT, "upload_not_ready"));
    }
    jobs::enqueue_in(
        &mut tx,
        "upload_import",
        json!({"upload_id":id}),
        format!("upload_import:{id}"),
    )
    .await?;
    tx.commit().await?;
    Ok(Json(read(&state, &identity, id).await?))
}

#[utoipa::path(
    delete,
    path = "/uploads/{id}",
    operation_id = "cancel_upload",
    tag = "uploads",
    summary = "Cancel an upload",
    description = "Stops an upload and deletes what was sent.",
    params(("id" = Uuid, Path)),
    responses((status = 204, description = "No Content")),
    extensions(("x-pureportal" = json!({"mcp": "excluded", "area": "downloads", "reason": "Uploads send files from the user's device"})))
)]
pub async fn cancel(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(id): Path<Uuid>,
) -> ApiResult<StatusCode> {
    let identity = auth::authenticate(&state, &headers).await?;
    identity.require_admin()?;
    let name: String = sqlx::query_scalar("UPDATE uploads SET state='cancelled',updated_at=now() WHERE id=$1 AND profile_id=$2 AND (NOT protected OR $3) AND state IN ('receiving','needs_attention','failed') RETURNING name")
        .bind(id)
        .bind(identity.profile_id)
        .bind(identity.unlocked)
        .fetch_optional(&state.db)
        .await?
        .ok_or(ApiError(StatusCode::CONFLICT, "upload_not_cancellable"))?;
    remove(&state, id, &name).await;
    Ok(StatusCode::NO_CONTENT)
}

pub(crate) async fn remove(state: &AppState, id: Uuid, name: &str) {
    for path in [partial(state, id), received_file(state, id, name)] {
        if let Err(error) = tokio::fs::remove_file(&path).await
            && error.kind() != std::io::ErrorKind::NotFound
        {
            tracing::warn!(
                error_code = "upload_cleanup_failed",
                "Upload staging file could not be removed"
            );
        }
    }
    if let Some(directory) = received_file(state, id, name).parent()
        && let Err(error) = tokio::fs::remove_dir(directory).await
        && error.kind() != std::io::ErrorKind::NotFound
    {
        tracing::warn!(
            error_code = "upload_cleanup_failed",
            "Upload staging folder could not be removed"
        );
    }
}
