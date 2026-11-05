use crate::{
    AppState,
    error::{ApiError, ApiResult},
};
use axum::http::StatusCode;
use sqlx::{Postgres, Transaction};
use std::path::{Path, PathBuf};

pub(crate) async fn resolve_library(
    config: &crate::config::Config,
    path: &Path,
) -> anyhow::Result<PathBuf> {
    resolve_roots(&config.data_root, &config.library_roots, path).await
}

async fn resolve_roots(
    data_root: &Path,
    library_roots: &[PathBuf],
    path: &Path,
) -> anyhow::Result<PathBuf> {
    if library_roots.is_empty() {
        return crate::jobs::safe_path(data_root, path).await;
    }
    for root in library_roots {
        if let Ok(path) = crate::jobs::safe_path(root, path).await {
            return Ok(path);
        }
    }
    anyhow::bail!("Path outside configured libraries")
}

pub(crate) async fn resolve_download(
    config: &crate::config::Config,
    path: &Path,
) -> anyhow::Result<PathBuf> {
    for root in &config.download_roots {
        if let Ok(path) = crate::jobs::safe_path(root, path).await {
            return Ok(path);
        }
    }
    crate::jobs::safe_path(&config.data_root, path).await
}

pub(crate) async fn lock(state: &AppState, tx: &mut Transaction<'_, Postgres>) -> ApiResult<()> {
    sqlx::query("SELECT pg_advisory_xact_lock(hashtextextended($1,0))")
        .bind(format!("foxytail:{}:storage_roots", state.config.schema))
        .execute(&mut **tx)
        .await?;
    Ok(())
}

pub(crate) async fn validate_library(
    state: &AppState,
    tx: &mut Transaction<'_, Postgres>,
    root: &Path,
) -> ApiResult<()> {
    validate_reserved(state, root).await?;
    let libraries: Vec<String> = sqlx::query_scalar("SELECT path FROM library_folders")
        .fetch_all(&mut **tx)
        .await?;
    let downloads:Vec<String>=sqlx::query_scalar("SELECT options->'download_path'->>'local_root' FROM integrations WHERE kind IN ('foxytail','sabnzbd') AND options->'download_path'->>'local_root' IS NOT NULL").fetch_all(&mut **tx).await?;
    if libraries
        .iter()
        .chain(downloads.iter())
        .any(|existing| overlaps(root, Path::new(existing)))
    {
        return Err(ApiError(StatusCode::CONFLICT, "overlapping_storage_root"));
    }
    Ok(())
}

pub(crate) async fn validate_downloads(
    state: &AppState,
    tx: &mut Transaction<'_, Postgres>,
    root: &Path,
) -> ApiResult<()> {
    validate_reserved(state, root).await?;
    let libraries: Vec<String> = sqlx::query_scalar("SELECT path FROM library_folders")
        .fetch_all(&mut **tx)
        .await?;
    if libraries
        .iter()
        .any(|existing| overlaps(root, Path::new(existing)))
    {
        return Err(ApiError(StatusCode::CONFLICT, "overlapping_storage_root"));
    }
    Ok(())
}

async fn validate_reserved(state: &AppState, root: &Path) -> ApiResult<()> {
    let data_root = crate::jobs::safe_path(&state.config.data_root, &state.config.data_root)
        .await
        .map_err(|_| ApiError(StatusCode::BAD_REQUEST, "invalid_root"))?;
    let artwork_root = state.config.artwork_directory();
    let artwork_root = if tokio::fs::try_exists(&artwork_root)
        .await
        .map_err(|_| ApiError(StatusCode::BAD_REQUEST, "invalid_root"))?
    {
        crate::jobs::safe_path(&artwork_root, &artwork_root)
            .await
            .map_err(|_| ApiError(StatusCode::BAD_REQUEST, "invalid_root"))?
    } else {
        std::path::absolute(&artwork_root)
            .map_err(|_| ApiError(StatusCode::BAD_REQUEST, "invalid_root"))?
    };
    if [data_root.join("cache"), artwork_root]
        .iter()
        .any(|reserved| overlaps(root, reserved))
    {
        return Err(ApiError(StatusCode::CONFLICT, "reserved_storage_root"));
    }
    Ok(())
}

pub(crate) fn overlaps(left: &Path, right: &Path) -> bool {
    #[cfg(windows)]
    let (left, right) = (normalized_windows(left), normalized_windows(right));
    #[cfg(windows)]
    let (left, right) = (Path::new(&left), Path::new(&right));
    left.starts_with(right) || right.starts_with(left)
}

#[cfg(windows)]
fn normalized_windows(path: &Path) -> std::path::PathBuf {
    let path = path.to_string_lossy().replace('/', "\\").to_lowercase();
    if let Some(unc) = path.strip_prefix("\\\\?\\unc\\") {
        return std::path::PathBuf::from(format!("\\\\{unc}"));
    }
    std::path::PathBuf::from(path.strip_prefix("\\\\?\\").unwrap_or(&path))
}

#[cfg(test)]
mod tests {
    use super::*;
    #[tokio::test]
    async fn configured_library_roots_allow_external_media_and_reject_other_paths() {
        let data = tempfile::tempdir().unwrap();
        let first = tempfile::tempdir().unwrap();
        let second = tempfile::tempdir().unwrap();
        let roots = vec![first.path().to_owned(), second.path().to_owned()];
        for root in &roots {
            let library = root.join("movies");
            tokio::fs::create_dir(&library).await.unwrap();
            assert_eq!(
                resolve_roots(data.path(), &roots, &library).await.unwrap(),
                tokio::fs::canonicalize(library).await.unwrap()
            );
        }
        assert!(
            resolve_roots(data.path(), &roots, data.path())
                .await
                .is_err()
        );
        assert!(
            resolve_roots(data.path(), &roots, first.path().parent().unwrap())
                .await
                .is_err()
        );
        assert!(resolve_roots(data.path(), &[], data.path()).await.is_ok());
        assert!(resolve_roots(data.path(), &[], first.path()).await.is_err());
        let roots = vec![data.path().join("offline"), second.path().to_owned()];
        assert!(
            resolve_roots(data.path(), &roots, second.path())
                .await
                .is_ok()
        );
    }

    #[test]
    fn reserved_root_matching_uses_components() {
        assert!(overlaps(Path::new("storage/cache"), Path::new("storage")));
        assert!(overlaps(
            Path::new("storage/cache"),
            Path::new("storage/cache/output")
        ));
        assert!(!overlaps(
            Path::new("storage/cache"),
            Path::new("storage/cached-movies")
        ));
    }
    #[cfg(windows)]
    #[test]
    fn windows_roots_match_extended_drive_and_unc_prefixes() {
        assert!(overlaps(
            Path::new(r"\\?\C:\Storage\Cache"),
            Path::new("c:/storage/cache/fragment")
        ));
        assert!(overlaps(
            Path::new(r"\\?\UNC\server\share\cache"),
            Path::new(r"\\SERVER\Share\CACHE\fragment")
        ));
        assert!(!overlaps(
            Path::new(r"\\?\C:\Storage\Cache"),
            Path::new(r"C:\Storage\Cached-movies")
        ));
    }
}
