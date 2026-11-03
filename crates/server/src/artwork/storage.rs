use super::{cleanup, render::Rendered};
use crate::{
    AppState, jobs,
    media::{disk, file_revision},
};
use anyhow::{Context, Result, ensure};
use sha2::{Digest, Sha256};
use std::path::PathBuf;
use tokio::io::{AsyncReadExt, AsyncWriteExt};
use uuid::Uuid;

mod root;
pub(super) use root::validate_root;

#[derive(sqlx::FromRow)]
pub(super) struct Blob {
    pub library_id: Uuid,
    pub fingerprint: String,
    pub bytes: i64,
    pub width: i32,
    pub height: i32,
}

pub(super) fn directory(state: &AppState, library: Uuid) -> PathBuf {
    state
        .config
        .artwork_directory()
        .join(state.server_id.to_string())
        .join(library.to_string())
}

pub(super) fn path(state: &AppState, library: Uuid, fingerprint: &str) -> PathBuf {
    directory(state, library).join(format!("{fingerprint}.jpg"))
}

pub(super) async fn read(state: &AppState, blob: &Blob) -> Result<Vec<u8>> {
    let path = jobs::safe_path(
        &state.config.artwork_directory(),
        &path(state, blob.library_id, &blob.fingerprint),
    )
    .await?;
    let (file, initial) = file_revision::open(&path).await?;
    ensure!(
        initial.size == blob.bytes
            && blob.bytes > 0
            && blob.bytes as u64 <= super::render::OUTPUT_LIMIT,
        "Artwork cache invalid"
    );
    let mut bytes = Vec::new();
    file.take(super::render::OUTPUT_LIMIT + 1)
        .read_to_end(&mut bytes)
        .await?;
    ensure!(
        bytes.len() as i64 == blob.bytes && hex::encode(Sha256::digest(&bytes)) == blob.fingerprint,
        "Artwork cache invalid"
    );
    Ok(bytes)
}

pub(super) async fn store(state: &AppState, library: Uuid, image: Rendered) -> Result<Blob> {
    let fingerprint = hex::encode(Sha256::digest(&image.bytes));
    let existing: Option<Blob> = sqlx::query_as("SELECT library_id,fingerprint,bytes,width,height FROM artwork_blobs WHERE library_id=$1 AND fingerprint=$2").bind(library).bind(&fingerprint).fetch_optional(&state.db).await?;
    if let Some(blob) = existing {
        if read(state, &blob).await.is_ok() {
            sqlx::query("UPDATE artwork_blobs SET ready=true WHERE library_id=$1 AND fingerprint=$2 AND NOT ready")
                .bind(library)
                .bind(&fingerprint)
                .execute(&state.db)
                .await?;
            return Ok(blob);
        }
        sqlx::query("UPDATE artwork_blobs SET ready=false WHERE library_id=$1 AND fingerprint=$2")
            .bind(library)
            .bind(&fingerprint)
            .execute(&state.db)
            .await?;
        cleanup::collect(state, library, Some(std::slice::from_ref(&fingerprint))).await?;
    }
    let used: i64 = sqlx::query_scalar("SELECT used_bytes FROM artwork_storage WHERE id")
        .fetch_one(&state.db)
        .await?;
    let bytes = image.bytes.len() as i64;
    ensure!(
        (used as u64).saturating_add(bytes as u64) <= state.config.artwork_max_bytes,
        "Artwork cache full"
    );
    let artwork_root = validate_root(state).await?;
    tokio::fs::create_dir_all(&artwork_root).await?;
    let mut directory = jobs::safe_path(&artwork_root, &artwork_root).await?;
    for component in [state.server_id.to_string(), library.to_string()] {
        directory.push(component);
        match tokio::fs::create_dir(&directory).await {
            Ok(()) => {}
            Err(error) if error.kind() == std::io::ErrorKind::AlreadyExists => {}
            Err(error) => return Err(error.into()),
        }
        directory = jobs::safe_path(&artwork_root, &directory).await?;
        ensure!(
            tokio::fs::metadata(&directory).await?.is_dir(),
            "Artwork directory unavailable"
        );
    }
    ensure!(
        disk::available(&directory)
            .await?
            .saturating_sub(bytes as u64)
            >= state.config.cache.min_free_bytes,
        "Artwork free space reserve"
    );
    sqlx::query("INSERT INTO artwork_blobs(library_id,fingerprint,bytes,width,height) VALUES($1,$2,$3,$4,$5)").bind(library).bind(&fingerprint).bind(bytes).bind(image.width).bind(image.height).execute(&state.db).await?;
    let destination = directory.join(format!("{fingerprint}.jpg"));
    let mut file = tokio::fs::OpenOptions::new()
        .create_new(true)
        .write(true)
        .open(&destination)
        .await
        .context("Artwork cache unavailable")?;
    file.write_all(&image.bytes).await?;
    file.sync_all().await?;
    drop(file);
    sqlx::query("UPDATE artwork_blobs SET ready=true WHERE library_id=$1 AND fingerprint=$2")
        .bind(library)
        .bind(&fingerprint)
        .execute(&state.db)
        .await?;
    Ok(Blob {
        library_id: library,
        fingerprint,
        bytes,
        width: image.width,
        height: image.height,
    })
}

#[cfg(test)]
mod tests;
