use super::storage::{self, Blob};
use crate::{AppState, jobs};
use anyhow::{Result, ensure};
use std::collections::HashSet;
use uuid::Uuid;

pub(super) async fn collect(
    state: &AppState,
    library: Uuid,
    candidates: Option<&[String]>,
) -> Result<()> {
    if candidates.is_some_and(|values| values.is_empty()) {
        return Ok(());
    }
    storage::validate_root(state).await?;
    let subset = if candidates.is_some() {
        "AND b.fingerprint=ANY($2)"
    } else {
        ""
    };
    let sql = format!(
        "SELECT library_id,fingerprint,bytes FROM artwork_blobs b WHERE b.library_id=$1 AND (NOT ready OR (NOT EXISTS(SELECT 1 FROM artwork_links a WHERE a.library_id=b.library_id AND a.fingerprint=b.fingerprint) AND NOT EXISTS(SELECT 1 FROM artwork_links a WHERE a.library_id=b.library_id AND a.backdrop_fingerprint=b.fingerprint))) {subset}"
    );
    let query = sqlx::query_as::<_, Blob>(sqlx::AssertSqlSafe(sql)).bind(library);
    let stale = if let Some(candidates) = candidates {
        query.bind(candidates).fetch_all(&state.db).await?
    } else {
        query.fetch_all(&state.db).await?
    };
    for blob in stale {
        sqlx::query("UPDATE artwork_links SET backdrop_fingerprint=NULL WHERE library_id=$1 AND backdrop_fingerprint=$2")
            .bind(blob.library_id).bind(&blob.fingerprint).execute(&state.db).await?;
        let path = storage::path(state, blob.library_id, &blob.fingerprint);
        match tokio::fs::symlink_metadata(&path).await {
            Ok(_) => {
                let path = jobs::safe_path(&state.config.artwork_directory(), &path).await?;
                tokio::fs::remove_file(path).await?;
            }
            Err(error) if error.kind() == std::io::ErrorKind::NotFound => {}
            Err(error) => return Err(error.into()),
        }
        sqlx::query("DELETE FROM artwork_blobs WHERE library_id=$1 AND fingerprint=$2")
            .bind(blob.library_id)
            .bind(blob.fingerprint)
            .execute(&state.db)
            .await?;
    }
    Ok(())
}

pub(super) async fn sweep_library(state: &AppState, library: Uuid) -> Result<()> {
    collect(state, library, None).await?;
    let directory = storage::directory(state, library);
    if !tokio::fs::try_exists(&directory).await? {
        return Ok(());
    }
    let directory = jobs::safe_path(&state.config.artwork_directory(), &directory).await?;
    let known: HashSet<String> =
        sqlx::query_scalar("SELECT fingerprint FROM artwork_blobs WHERE library_id=$1")
            .bind(library)
            .fetch_all(&state.db)
            .await?
            .into_iter()
            .collect();
    let mut files = tokio::fs::read_dir(&directory).await?;
    let mut retained = false;
    while let Some(file) = files.next_entry().await? {
        let name = file.file_name().to_string_lossy().into_owned();
        let Some(fingerprint) = name.strip_suffix(".jpg") else {
            retained = true;
            continue;
        };
        ensure!(
            fingerprint.len() == 64
                && fingerprint
                    .bytes()
                    .all(|byte| byte.is_ascii_digit() || (b'a'..=b'f').contains(&byte)),
            "Invalid artwork cache filename"
        );
        if known.contains(fingerprint) {
            retained = true;
        } else {
            let path = jobs::safe_path(&directory, &file.path()).await?;
            tokio::fs::remove_file(path).await?;
        }
    }
    drop(files);
    if !retained {
        tokio::fs::remove_dir(directory).await?;
    }
    Ok(())
}

pub(super) async fn sweep(state: &AppState) -> Result<()> {
    let mut libraries: HashSet<Uuid> =
        sqlx::query_scalar("SELECT DISTINCT library_id FROM artwork_blobs")
            .fetch_all(&state.db)
            .await?
            .into_iter()
            .collect();
    let root = state
        .config
        .artwork_directory()
        .join(state.server_id.to_string());
    if tokio::fs::try_exists(&root).await? {
        let root = jobs::safe_path(&state.config.artwork_directory(), &root).await?;
        let mut directories = tokio::fs::read_dir(&root).await?;
        while let Some(directory) = directories.next_entry().await? {
            let name = directory.file_name().to_string_lossy().into_owned();
            let Ok(id) = name.parse::<Uuid>() else {
                continue;
            };
            ensure!(id.to_string() == name, "Invalid artwork directory");
            libraries.insert(id);
        }
    }
    for library in libraries {
        sweep_library(state, library).await?;
    }
    Ok(())
}
