use super::roots;
use crate::{
    AppState, auth,
    error::{ApiError, ApiResult},
    media::disk,
};
use axum::{
    Json,
    extract::{Query, State},
    http::HeaderMap,
    http::StatusCode,
};
use serde::{Deserialize, Serialize};
use std::path::{Component, Path, PathBuf};

const SEARCH_DEPTH: usize = 2;

#[derive(Serialize, utoipa::ToSchema)]
pub struct StorageDisk {
    pub path: String,
    pub name: String,
    pub total_bytes: u64,
    pub free_bytes: u64,
}

fn search_roots(state: &AppState) -> Vec<PathBuf> {
    if state.config.library_roots.is_empty() {
        vec![state.config.data_root.clone()]
    } else {
        state.config.library_roots.clone()
    }
}

fn reserved(state: &AppState) -> [PathBuf; 3] {
    [
        state.config.downloads_directory(),
        state.config.artwork_directory(),
        state.config.data_root.join("cache"),
    ]
}

async fn children(path: &Path) -> Vec<PathBuf> {
    let Ok(mut entries) = tokio::fs::read_dir(path).await else {
        return Vec::new();
    };
    let mut found = Vec::new();
    while let Ok(Some(entry)) = entries.next_entry().await {
        if entry.file_type().await.is_ok_and(|kind| kind.is_dir())
            && !entry.file_name().to_string_lossy().starts_with('.')
        {
            found.push(entry.path());
        }
    }
    found.sort();
    found
}

async fn mounts_below(root: &Path, reserved: &[PathBuf]) -> Vec<PathBuf> {
    let Ok(base) = disk::volume(root).await else {
        return Vec::new();
    };
    let mut found = Vec::new();
    let mut level = vec![root.to_path_buf()];
    for _ in 0..SEARCH_DEPTH {
        let mut next = Vec::new();
        for directory in level {
            for child in children(&directory).await {
                if reserved
                    .iter()
                    .any(|reserved| roots::overlaps(&child, reserved))
                {
                    continue;
                }
                match disk::volume(&child).await {
                    Ok(volume) if volume.id != base.id && volume.mount == child => {
                        found.push(child)
                    }
                    Ok(_) => next.push(child),
                    Err(_) => {}
                }
            }
        }
        level = next;
    }
    found
}

pub(crate) async fn list(state: &AppState) -> ApiResult<Vec<StorageDisk>> {
    let reserved = reserved(state);
    let mut paths = Vec::new();
    for root in search_roots(state) {
        let Ok(root) = crate::jobs::safe_path(&root, &root).await else {
            continue;
        };
        let mounts = mounts_below(&root, &reserved).await;
        if mounts.is_empty() {
            paths.push(root);
        } else {
            paths.extend(mounts);
        }
    }
    let mut disks = Vec::new();
    for path in paths {
        if let Ok(usage) = disk::usage(&path).await {
            disks.push(StorageDisk {
                name: path
                    .file_name()
                    .map(|name| name.to_string_lossy().into_owned())
                    .unwrap_or_else(|| path.to_string_lossy().into_owned()),
                path: path.to_string_lossy().into_owned(),
                total_bytes: usage.total,
                free_bytes: usage.available,
            });
        }
    }
    Ok(disks)
}

async fn path_on(state: &AppState, disk: &str, folder: &str) -> ApiResult<PathBuf> {
    let disks = list(state).await?;
    let disk = disks
        .iter()
        .find(|candidate| candidate.path == disk)
        .ok_or(ApiError(StatusCode::BAD_REQUEST, "unknown_storage_disk"))?;
    let relative = Path::new(folder.trim().trim_matches(['/', '\\']));
    if folder.len() > 1024
        || relative
            .components()
            .any(|component| !matches!(component, Component::Normal(_)))
    {
        return Err(ApiError(StatusCode::BAD_REQUEST, "invalid_library_path"));
    }
    Ok(Path::new(&disk.path).join(relative))
}

pub(crate) async fn folder_on(state: &AppState, disk: &str, folder: &str) -> ApiResult<PathBuf> {
    let path = path_on(state, disk, folder).await?;
    tokio::fs::create_dir_all(&path)
        .await
        .map_err(|_| ApiError(StatusCode::CONFLICT, "library_directory_unwritable"))?;
    Ok(path)
}

#[utoipa::path(get, path = "/api/v1/storage/disks", operation_id = "storage_disks", tag = "catalog", responses((status = 200, body = Vec<StorageDisk>), (status = "default", body = crate::api::models::Error)), security(("bearer" = []), ("cookie" = [])))]
pub async fn inspect(
    State(state): State<AppState>,
    headers: HeaderMap,
) -> ApiResult<Json<Vec<StorageDisk>>> {
    auth::authenticate(&state, &headers)
        .await?
        .require_settings()?;
    Ok(Json(list(&state).await?))
}

#[derive(Deserialize, utoipa::IntoParams)]
#[into_params(parameter_in = Query)]
pub struct FolderQuery {
    disk: String,
    #[serde(default)]
    path: String,
}

#[utoipa::path(get, path = "/api/v1/storage/disks/folders", operation_id = "storage_disk_folders", tag = "catalog", params(FolderQuery), responses((status = 200, body = Vec<String>), (status = "default", body = crate::api::models::Error)), security(("bearer" = []), ("cookie" = [])))]
pub async fn folders(
    State(state): State<AppState>,
    headers: HeaderMap,
    Query(query): Query<FolderQuery>,
) -> ApiResult<Json<Vec<String>>> {
    auth::authenticate(&state, &headers)
        .await?
        .require_settings()?;
    let path = path_on(&state, &query.disk, &query.path).await?;
    let reserved = reserved(&state);
    Ok(Json(
        children(&path)
            .await
            .into_iter()
            .filter(|child| {
                !reserved
                    .iter()
                    .any(|reserved| roots::overlaps(child, reserved))
            })
            .filter_map(|child| {
                child
                    .file_name()
                    .map(|name| name.to_string_lossy().into_owned())
            })
            .collect(),
    ))
}
