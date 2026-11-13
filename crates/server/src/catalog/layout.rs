use super::{disks, roots, sections};
use crate::{
    AppState, auth,
    error::{ApiError, ApiResult},
    jobs,
};
use axum::{
    Json,
    extract::{Path, State},
    http::{HeaderMap, StatusCode},
};
use serde::Deserialize;
use serde_json::json;
use sqlx::{Postgres, Transaction};
use std::path::PathBuf;
use uuid::Uuid;

const MOST_ROOTS: usize = 16;

#[derive(Deserialize, utoipa::ToSchema)]
#[serde(deny_unknown_fields)]
pub struct StandardLibraryInput {
    name: String,
    roots: Vec<LibraryRootInput>,
}

#[derive(Deserialize, utoipa::ToSchema)]
#[serde(deny_unknown_fields)]
pub struct LibraryRootInput {
    disk: String,
    #[serde(default)]
    folder: String,
}

async fn resolve_root(state: &AppState, input: &LibraryRootInput) -> ApiResult<PathBuf> {
    let path = disks::folder_on(state, &input.disk, &input.folder).await?;
    let path = roots::resolve_library(&state.config, &path)
        .await
        .map_err(|_| ApiError(StatusCode::BAD_REQUEST, "invalid_library_path"))?;
    if !path.is_dir() {
        return Err(ApiError(
            StatusCode::BAD_REQUEST,
            "library_directory_required",
        ));
    }
    Ok(path)
}

async fn insert_sections(
    state: &AppState,
    tx: &mut Transaction<'_, Postgres>,
    library: Uuid,
    private: Uuid,
    root: &std::path::Path,
) -> ApiResult<()> {
    let root_text = root.to_string_lossy().into_owned();
    for section in sections::ALL {
        let owner = if section.protected() {
            private
        } else {
            library
        };
        let path = section
            .directories()
            .iter()
            .fold(root.to_path_buf(), |path, part| path.join(part));
        roots::validate_library(state, tx, &path).await?;
        tokio::fs::create_dir_all(&path)
            .await
            .map_err(|_| ApiError(StatusCode::CONFLICT, "library_directory_unwritable"))?;
        sqlx::query("INSERT INTO library_folders(id,library_id,kind,path,section,root) VALUES($1,$2,$3,$4,$5,$6)")
            .bind(Uuid::new_v4())
            .bind(owner)
            .bind(section.kind())
            .bind(path.to_string_lossy().as_ref())
            .bind(section.value())
            .bind(&root_text)
            .execute(&mut **tx)
            .await
            .map_err(|error| match &error {
                sqlx::Error::Database(database) if database.is_unique_violation() => {
                    ApiError(StatusCode::CONFLICT, "overlapping_storage_root")
                }
                _ => ApiError::from(error),
            })?;
    }
    Ok(())
}

pub(crate) async fn private_partition(
    tx: &mut Transaction<'_, Postgres>,
    library: Uuid,
) -> ApiResult<Uuid> {
    let existing: Option<Uuid> =
        sqlx::query_scalar("SELECT id FROM libraries WHERE parent_id=$1 FOR UPDATE")
            .bind(library)
            .fetch_optional(&mut **tx)
            .await?;
    if let Some(existing) = existing {
        return Ok(existing);
    }
    let id = Uuid::new_v4();
    sqlx::query("INSERT INTO libraries(id,name,managed,balanced,decision_profile_id,metadata_policy,scan_interval_seconds,protected,parent_id) SELECT $1,name || ' (Private)',managed,balanced,decision_profile_id,metadata_policy,scan_interval_seconds,true,id FROM libraries WHERE id=$2")
        .bind(id)
        .bind(library)
        .execute(&mut **tx)
        .await?;
    Ok(id)
}

async fn scan(state: &AppState, libraries: &[Uuid]) -> ApiResult<()> {
    for library in libraries {
        jobs::enqueue(
            state,
            "scan",
            json!({"library_id":library}),
            format!("scan:{library}"),
        )
        .await?;
    }
    Ok(())
}

#[utoipa::path(post, path = "/api/v1/libraries/standard", operation_id = "catalog_create_standard_library", tag = "catalog", request_body = StandardLibraryInput, responses((status = 200, body = crate::api::models::Id), (status = "default", body = crate::api::models::Error)), security(("bearer" = []), ("cookie" = [], "csrf" = [])))]
pub async fn create(
    State(state): State<AppState>,
    headers: HeaderMap,
    Json(input): Json<StandardLibraryInput>,
) -> ApiResult<Json<crate::api::models::Id>> {
    let identity = auth::authenticate(&state, &headers).await?;
    identity.require_settings()?;
    if !super::libraries::valid_name(&input.name)
        || input.roots.is_empty()
        || input.roots.len() > MOST_ROOTS
    {
        return Err(ApiError(StatusCode::BAD_REQUEST, "invalid_library"));
    }
    let mut resolved = Vec::with_capacity(input.roots.len());
    for root in &input.roots {
        let root = resolve_root(&state, root).await?;
        if resolved
            .iter()
            .any(|other: &PathBuf| roots::overlaps(&root, other))
        {
            return Err(ApiError(StatusCode::CONFLICT, "overlapping_storage_root"));
        }
        resolved.push(root);
    }
    let id = Uuid::new_v4();
    let mut tx = state.db.begin().await?;
    roots::lock(&state, &mut tx).await?;
    sqlx::query("INSERT INTO libraries(id,name,managed,protected) VALUES($1,$2,true,false)")
        .bind(id)
        .bind(input.name.trim())
        .execute(&mut *tx)
        .await?;
    let private = private_partition(&mut tx, id).await?;
    for root in &resolved {
        insert_sections(&state, &mut tx, id, private, root).await?;
    }
    tx.commit().await?;
    scan(&state, &[id, private]).await?;
    crate::api::response(json!({"id":id}))
}

#[utoipa::path(post, path = "/api/v1/libraries/{id}/roots", operation_id = "catalog_add_library_root", tag = "catalog", request_body = LibraryRootInput, params(("id" = Uuid, Path)), responses((status = 204), (status = "default", body = crate::api::models::Error)), security(("bearer" = []), ("cookie" = [], "csrf" = [])))]
pub async fn add_root(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(id): Path<Uuid>,
    Json(input): Json<LibraryRootInput>,
) -> ApiResult<StatusCode> {
    let identity = auth::authenticate(&state, &headers).await?;
    identity.require_settings()?;
    let root = resolve_root(&state, &input).await?;
    let mut tx = state.db.begin().await?;
    roots::lock(&state, &mut tx).await?;
    let standard: bool = sqlx::query_scalar("SELECT EXISTS(SELECT 1 FROM library_folders f WHERE f.library_id=l.id AND f.section IS NOT NULL) FROM libraries l WHERE l.id=$1 AND l.parent_id IS NULL AND NOT l.protected FOR UPDATE")
        .bind(id)
        .fetch_optional(&mut *tx)
        .await?
        .ok_or(ApiError(StatusCode::NOT_FOUND, "unavailable"))?;
    if !standard {
        return Err(ApiError(StatusCode::CONFLICT, "standard_library_required"));
    }
    let private = private_partition(&mut tx, id).await?;
    insert_sections(&state, &mut tx, id, private, &root).await?;
    tx.commit().await?;
    scan(&state, &[id, private]).await?;
    Ok(StatusCode::NO_CONTENT)
}
