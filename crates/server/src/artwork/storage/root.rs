use crate::{AppState, catalog::roots::overlaps, jobs};
use anyhow::{Context, Result, ensure};
use std::path::{Path, PathBuf};

pub(crate) async fn validate_root(state: &AppState) -> Result<PathBuf> {
    let configured = std::path::absolute(state.config.artwork_directory())?;
    let mut ancestor = configured.as_path();
    while !tokio::fs::try_exists(ancestor).await? {
        ancestor = ancestor
            .parent()
            .context("Artwork parent directory unavailable")?;
    }
    let parent = jobs::safe_path(ancestor, ancestor).await?;
    let directory = parent.join(configured.strip_prefix(ancestor)?);
    let roots: Vec<String> = sqlx::query_scalar("SELECT path FROM library_folders UNION ALL SELECT options->'download_path'->>'local_root' FROM integrations WHERE kind IN ('foxytail','sabnzbd') AND options->'download_path'->>'local_root' IS NOT NULL")
        .fetch_all(&state.db)
        .await?;
    ensure!(
        !roots
            .iter()
            .any(|root| overlaps(&directory, Path::new(root))),
        "Artwork storage overlaps media"
    );
    let cache = std::path::absolute(state.config.data_root.join("cache"))?;
    ensure!(
        !overlaps(&directory, &cache),
        "Artwork storage overlaps playback cache"
    );
    Ok(directory)
}
