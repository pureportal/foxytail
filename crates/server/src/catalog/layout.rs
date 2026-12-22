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
#[schema(rename_all = "camelCase")]
#[serde(deny_unknown_fields)]
pub struct LibraryInput {
    #[schema(max_length = 120)]
    name: String,
    #[schema(max_items = 16)]
    roots: Vec<LibraryRootInput>,
}

#[derive(Deserialize, utoipa::ToSchema)]
#[schema(rename_all = "camelCase")]
#[serde(deny_unknown_fields)]
pub struct LibraryRootInput {
    #[serde(default)]
    #[schema(max_length = 255)]
    disk: Option<String>,
    #[serde(default)]
    #[schema(max_length = 4096)]
    folder: String,
}

async fn resolve_root(state: &AppState, input: &LibraryRootInput) -> ApiResult<PathBuf> {
    let path = match &input.disk {
        Some(disk) => disks::folder_on(state, disk, &input.folder).await?,
        None => PathBuf::from(input.folder.trim()),
    };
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
    roots::validate_library(state, tx, root).await?;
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
    sqlx::query("INSERT INTO libraries(id,name,balanced,metadata_policy,scan_interval_seconds,protected,parent_id) SELECT $1,name || ' (Private)',balanced,metadata_policy,scan_interval_seconds,true,id FROM libraries WHERE id=$2")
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

#[utoipa::path(
    post,
    path = "/libraries",
    operation_id = "create_library",
    tag = "libraries",
    summary = "Create a library",
    description = "Creates a library from folders on the server's disks and starts the first scan. Administrators with approved settings access only.",
    request_body = LibraryInput,
    responses((status = 201, description = "Created", body = crate::api::models::Id)),
    extensions(("x-pureportal" = json!({"mcp": "excluded", "area": "server", "reason": "Server settings take the administrator's PIN or password"})))
)]
pub async fn create(
    State(state): State<AppState>,
    headers: HeaderMap,
    Json(input): Json<LibraryInput>,
) -> ApiResult<axum::response::Response> {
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
    sqlx::query("INSERT INTO libraries(id,name,protected) VALUES($1,$2,false)")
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
    Ok(crate::api::created(
        format!("/api/v1/libraries/{id}"),
        crate::api::models::Id { id },
    ))
}

#[utoipa::path(
    post,
    path = "/libraries/{id}/folders",
    operation_id = "add_library_folder",
    tag = "libraries",
    summary = "Add a folder to a library",
    description = "Adds a folder of the server's disks to a library and scans it. Administrators with approved settings access only.",
    params(("id" = Uuid, Path)),
    request_body = LibraryRootInput,
    responses((status = 201, description = "Created", body = crate::api::models::Library)),
    extensions(("x-pureportal" = json!({"mcp": "excluded", "area": "server", "reason": "Server settings take the administrator's PIN or password"})))
)]
pub async fn add_root(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(id): Path<Uuid>,
    Json(input): Json<LibraryRootInput>,
) -> ApiResult<axum::response::Response> {
    let identity = auth::authenticate(&state, &headers).await?;
    identity.require_settings()?;
    let root = resolve_root(&state, &input).await?;
    let mut tx = state.db.begin().await?;
    roots::lock(&state, &mut tx).await?;
    sqlx::query_scalar::<_, Uuid>(
        "SELECT id FROM libraries WHERE id=$1 AND parent_id IS NULL AND NOT protected FOR UPDATE",
    )
    .bind(id)
    .fetch_optional(&mut *tx)
    .await?
    .ok_or(ApiError(StatusCode::NOT_FOUND, "unavailable"))?;
    let private = private_partition(&mut tx, id).await?;
    insert_sections(&state, &mut tx, id, private, &root).await?;
    tx.commit().await?;
    scan(&state, &[id, private]).await?;
    let Json(library) = super::libraries::library(&state, &identity, id).await?;
    Ok(crate::api::created(
        format!("/api/v1/libraries/{id}"),
        library,
    ))
}
