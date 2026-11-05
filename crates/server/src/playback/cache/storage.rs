use super::{Artifact, CachedAsset};
use crate::{AppState, jobs, media::file_revision};
use anyhow::{Context, Result, ensure};
use std::{
    collections::BTreeMap,
    path::{Path, PathBuf},
};

pub(super) async fn validate(
    state: &AppState,
    tx: &mut sqlx::Transaction<'_, sqlx::Postgres>,
) -> crate::error::ApiResult<()> {
    let roots:Vec<String>=sqlx::query_scalar("SELECT path FROM library_folders UNION ALL SELECT options->'download_path'->>'local_root' FROM integrations WHERE kind IN ('foxytail','sabnzbd') AND options->'download_path'->>'local_root' IS NOT NULL").fetch_all(&mut **tx).await?;
    let root = jobs::safe_path(&state.config.data_root, &state.config.data_root)
        .await
        .map_err(|_| {
            crate::error::ApiError(
                axum::http::StatusCode::SERVICE_UNAVAILABLE,
                "cache_storage_unavailable",
            )
        })?
        .join("cache");
    if roots
        .iter()
        .any(|candidate| crate::catalog::roots::overlaps(&root, Path::new(candidate)))
    {
        return Err(crate::error::ApiError(
            axum::http::StatusCode::SERVICE_UNAVAILABLE,
            "cache_storage_overlap",
        ));
    }
    match tokio::fs::symlink_metadata(&root).await {
        Ok(metadata) if metadata.is_dir() && !metadata.file_type().is_symlink() => {
            jobs::safe_path(&state.config.data_root, &root)
                .await
                .map_err(|_| {
                    crate::error::ApiError(
                        axum::http::StatusCode::SERVICE_UNAVAILABLE,
                        "cache_storage_unavailable",
                    )
                })?;
        }
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => {}
        _ => {
            return Err(crate::error::ApiError(
                axum::http::StatusCode::SERVICE_UNAVAILABLE,
                "cache_storage_unavailable",
            ));
        }
    }
    Ok(())
}

const MAX_FILES: usize = 100_000;

pub(super) fn directory(state: &AppState, artifact: &Artifact) -> PathBuf {
    state
        .config
        .data_root
        .join("cache")
        .join(state.server_id.to_string())
        .join(artifact.id.to_string())
        .join(artifact.generation.to_string())
}

pub(super) async fn prepare(state: &AppState, artifact: &Artifact) -> Result<PathBuf> {
    let mut path = jobs::safe_path(&state.config.data_root, &state.config.data_root).await?;
    for component in [
        "cache".to_owned(),
        state.server_id.to_string(),
        artifact.id.to_string(),
        artifact.generation.to_string(),
    ] {
        path.push(component);
        match tokio::fs::create_dir(&path).await {
            Ok(()) => {}
            Err(error) if error.kind() == std::io::ErrorKind::AlreadyExists => {}
            Err(error) => return Err(error.into()),
        }
        path = jobs::safe_path(&state.config.data_root, &path).await?;
        ensure!(
            tokio::fs::metadata(&path).await?.is_dir(),
            "Cache directory required"
        );
    }
    Ok(path)
}

pub(super) async fn remove(state: &AppState, path: &Path) -> Result<()> {
    match tokio::fs::symlink_metadata(path).await {
        Ok(_) => {}
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => return Ok(()),
        Err(error) => return Err(error.into()),
    }
    let path = jobs::safe_path(&state.config.data_root, path).await?;
    let cache = jobs::safe_path(
        &state.config.data_root,
        &state.config.data_root.join("cache"),
    )
    .await?;
    ensure!(
        path.starts_with(&cache) && path != cache,
        "Invalid cache removal target"
    );
    tokio::fs::remove_dir_all(path).await?;
    Ok(())
}

pub(super) fn asset_name(name: &str) -> bool {
    matches!(name, "index.m3u8" | "init.mp4" | "subtitles.vtt")
        || name
            .strip_prefix("segment_")
            .and_then(|value| value.strip_suffix(".m4s"))
            .is_some_and(|value| {
                value.len() == 6 && value.bytes().all(|byte| byte.is_ascii_digit())
            })
}

pub(super) async fn measure(path: &Path) -> Result<u64> {
    let mut entries = tokio::fs::read_dir(path).await?;
    let mut size = 0u64;
    let mut count = 0;
    while let Some(entry) = entries.next_entry().await? {
        count += 1;
        ensure!(count <= MAX_FILES, "Cache file limit exceeded");
        let metadata = match tokio::fs::symlink_metadata(entry.path()).await {
            Ok(metadata) => metadata,
            Err(error) if error.kind() == std::io::ErrorKind::NotFound => continue,
            Err(error) => return Err(error.into()),
        };
        ensure!(
            metadata.is_file() && !metadata.file_type().is_symlink(),
            "Invalid cache entry"
        );
        size = size
            .checked_add(metadata.len())
            .context("Cache size overflow")?;
    }
    Ok(size)
}

pub(super) async fn inspect(path: &Path) -> Result<(u64, BTreeMap<String, CachedAsset>)> {
    let mut entries = tokio::fs::read_dir(path).await?;
    let mut assets = BTreeMap::new();
    let mut size = 0u64;
    while let Some(entry) = entries.next_entry().await? {
        ensure!(assets.len() < MAX_FILES, "Cache file limit exceeded");
        let name = entry
            .file_name()
            .into_string()
            .map_err(|_| anyhow::anyhow!("Invalid cache asset name"))?;
        ensure!(asset_name(&name), "Unexpected cache asset");
        let snapshot = file_revision::capture(&entry.path()).await?;
        ensure!(snapshot.size > 0, "Empty cache asset");
        size = size
            .checked_add(snapshot.size as u64)
            .context("Cache size overflow")?;
        assets.insert(
            name,
            CachedAsset {
                size: snapshot.size,
                revision: snapshot.revision,
            },
        );
    }
    Ok((size, assets))
}

pub(super) async fn available(state: &AppState) -> Result<u64> {
    let root = jobs::safe_path(&state.config.data_root, &state.config.data_root).await?;
    let mut candidate = root.join("cache").join(state.server_id.to_string());
    let target = loop {
        match tokio::fs::symlink_metadata(&candidate).await {
            Ok(_) => break jobs::safe_path(&root, &candidate).await?,
            Err(error) if error.kind() == std::io::ErrorKind::NotFound => {
                ensure!(
                    candidate != root && candidate.pop(),
                    "Cache filesystem unavailable"
                );
            }
            Err(error) => return Err(error.into()),
        }
    };
    crate::media::disk::available(&target).await
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn cache_assets_exclude_paths_queries_and_temporary_output() {
        for name in [
            "index.m3u8",
            "init.mp4",
            "subtitles.vtt",
            "segment_000000.m4s",
            "segment_999999.m4s",
        ] {
            assert!(asset_name(name));
        }
        for name in [
            "../init.mp4",
            "subtitles.vtt.tmp",
            "segment_1.m4s",
            "segment_000000.m4s?ticket=secret",
            "%2e%2e/init.mp4",
            "/init.mp4",
            "init.mp4:stream",
        ] {
            assert!(!asset_name(name));
        }
    }
}
