use super::roots;
use crate::{
    AppState, auth,
    error::{ApiError, ApiResult},
    media::disk,
};
use axum::{Json, extract::State, http::HeaderMap, http::StatusCode};
use serde::Serialize;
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

async fn reserved(state: &AppState) -> sqlx::Result<Vec<PathBuf>> {
    let downloads: Vec<String> = sqlx::query_scalar("SELECT options->'download_path'->>'local_root' FROM integrations WHERE kind IN ('foxytail','sabnzbd') AND options->'download_path'->>'local_root' IS NOT NULL")
        .fetch_all(&state.db)
        .await?;
    Ok(state
        .config
        .download_roots
        .iter()
        .cloned()
        .chain(downloads.into_iter().map(PathBuf::from))
        .chain([
            state.config.artwork_directory(),
            state.config.data_root.join("cache"),
        ])
        .collect())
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
    let reserved = reserved(state).await?;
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

pub(crate) async fn folder_on(state: &AppState, disk: &str, folder: &str) -> ApiResult<PathBuf> {
    let invalid = || ApiError(StatusCode::BAD_REQUEST, "invalid_library_path");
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
        return Err(invalid());
    }
    let path = Path::new(&disk.path).join(relative);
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
