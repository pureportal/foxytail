use crate::{AppState, catalog::folders::Folder};
use anyhow::{Context, Result, ensure};
use futures_util::StreamExt;
use serde_json::json;
use std::collections::{HashMap, HashSet};
use std::path::{Path, PathBuf};
use uuid::Uuid;

mod book;
mod file;

struct LibraryScan<'a> {
    state: &'a AppState,
    id: Uuid,
    root: &'a str,
    kind: &'a str,
    section: &'a str,
    artwork: Option<&'a crate::artwork::Scan>,
    images: &'a crate::artwork::source::Images,
    indexed_subtitles: &'a HashSet<Uuid>,
    imported_checksums: &'a HashMap<String, String>,
}

struct DiscoveredFiles {
    paths: Vec<PathBuf>,
    subtitles: Vec<PathBuf>,
    images: Vec<PathBuf>,
    complete: bool,
}

fn discover_files(root: String, kind: &str) -> DiscoveredFiles {
    let reading = crate::books::is_book_kind(kind);
    let mut discovered = DiscoveredFiles {
        paths: Vec::new(),
        subtitles: Vec::new(),
        images: Vec::new(),
        complete: true,
    };
    for entry in walkdir::WalkDir::new(root)
        .follow_links(false)
        .into_iter()
        .filter_entry(|entry| {
            entry.depth() != 1
                || !entry
                    .file_name()
                    .to_str()
                    .is_some_and(|name| name.starts_with(crate::balance::STAGING_PREFIX))
        })
    {
        let entry = match entry {
            Ok(entry) => entry,
            Err(_) => {
                discovered.complete = false;
                tracing::warn!(
                    error_code = "library_directory_unreadable",
                    "Library directory could not be read"
                );
                continue;
            }
        };
        if !entry.file_type().is_file() {
            continue;
        }
        if crate::artwork::source::supported(entry.path()) {
            discovered.images.push(entry.into_path());
        } else if reading {
            if crate::books::format(entry.path()).is_some() {
                discovered.paths.push(entry.into_path());
            }
        } else if crate::media::supported_file(entry.path()) {
            discovered.paths.push(entry.into_path());
        } else if crate::media::subtitles::codec(entry.path()).is_some() {
            discovered.subtitles.push(entry.into_path());
        }
    }
    discovered
}

async fn refresh_folder_availability(
    state: &AppState,
    id: Uuid,
    folders: Vec<Folder>,
) -> Result<Vec<Folder>> {
    let mut present = Vec::new();
    let mut missing = Vec::new();
    for folder in folders {
        if tokio::fs::metadata(&folder.root)
            .await
            .is_ok_and(|metadata| metadata.is_dir())
            && let Err(error) = tokio::fs::create_dir_all(&folder.path).await
        {
            tracing::warn!(error_code = "library_section_unwritable", cause = %error, "Library section folder not created");
        }
        if tokio::fs::metadata(&folder.path)
            .await
            .is_ok_and(|metadata| metadata.is_dir())
        {
            present.push(folder);
        } else {
            missing.push(folder);
        }
    }
    let files: Vec<(Uuid, String)> = sqlx::query_as("SELECT f.id,f.path FROM media_files f JOIN items i ON i.id=f.item_id WHERE i.library_id=$1 AND f.available")
        .bind(id)
        .fetch_all(&state.db)
        .await?;
    let detached: Vec<Uuid> = files
        .into_iter()
        .filter(|(_, path)| {
            crate::catalog::folders::containing(&missing, Path::new(path)).is_some()
        })
        .map(|(file, _)| file)
        .collect();
    let mut tx = state.db.begin().await?;
    sqlx::query("UPDATE media_files SET available=false WHERE id=ANY($1)")
        .bind(&detached)
        .execute(&mut *tx)
        .await?;
    sqlx::query("UPDATE library_folders SET available=(id=ANY($2)) WHERE library_id=$1")
        .bind(id)
        .bind(present.iter().map(|folder| folder.id).collect::<Vec<_>>())
        .execute(&mut *tx)
        .await?;
    sqlx::query("UPDATE libraries SET available=$2 WHERE id=$1")
        .bind(id)
        .bind(!present.is_empty())
        .execute(&mut *tx)
        .await?;
    tx.commit().await?;
    Ok(present)
}

async fn enqueue_followups(state: &AppState, id: Uuid) -> Result<()> {
    for (kind, key) in [
        ("request_coverage", format!("request-coverage:{id}")),
        ("title_details", format!("title-details:{id}")),
    ] {
        crate::jobs::enqueue(state, kind, json!({"library_id":id}), key)
            .await
            .map_err(|error| anyhow::anyhow!(error.1))?;
    }
    crate::notifications::episodes_arrived(state, id).await?;
    crate::segments::detection::schedule(state)
        .await
        .map_err(|error| anyhow::anyhow!(error.1))
}

pub async fn scan_library(state: &AppState, id: Uuid) -> Result<()> {
    let folders = {
        let mut connection = state.db.acquire().await?;
        crate::catalog::folders::of_library(&mut connection, id).await?
    };
    let folders = refresh_folder_availability(state, id, folders).await?;
    if folders.is_empty() {
        return enqueue_followups(state, id).await;
    }
    let artwork = match crate::artwork::Scan::begin(state, id).await {
        Ok(scan) => Some(scan),
        Err(_) => {
            tracing::warn!(
                error_code = "artwork_unavailable",
                "Artwork writer unavailable"
            );
            None
        }
    };
    let availability = crate::catalog::availability::capture(state, id).await?;
    let mut discoveries = Vec::with_capacity(folders.len());
    for folder in &folders {
        let root = folder.path.clone();
        let kind = folder.kind.clone();
        discoveries.push(tokio::task::spawn_blocking(move || discover_files(root, &kind)).await?);
    }
    let complete = discoveries.iter().all(|discovered| discovered.complete);
    let images = crate::artwork::source::Images::new(
        discoveries
            .iter_mut()
            .flat_map(|discovered| std::mem::take(&mut discovered.images))
            .collect(),
    );
    let indexed_subtitles: HashSet<Uuid> = sqlx::query_scalar::<_, Uuid>("SELECT DISTINCT s.file_id FROM media_subtitles s JOIN media_files f ON f.id=s.file_id JOIN items i ON i.id=f.item_id WHERE i.library_id=$1 AND s.available")
        .bind(id)
        .fetch_all(&state.db)
        .await?
        .into_iter()
        .collect();
    let imported_checksums: HashMap<String, String> = sqlx::query_as::<_, (String, String)>("SELECT DISTINCT ON (destination) destination,fingerprint FROM import_journal WHERE library_id=$1 AND asset_kind='media' AND state IN ('copied','published') AND fingerprint IS NOT NULL ORDER BY destination,updated_at DESC,id DESC")
        .bind(id)
        .fetch_all(&state.db)
        .await?
        .into_iter()
        .collect();
    let mut seen = HashSet::new();
    let mut failed = 0;
    for (folder, discovered) in folders.iter().zip(discoveries) {
        let scan = LibraryScan {
            state,
            id,
            root: &folder.path,
            kind: &folder.kind,
            section: &folder.section,
            artwork: artwork.as_ref(),
            images: &images,
            indexed_subtitles: &indexed_subtitles,
            imported_checksums: &imported_checksums,
        };
        failed += if crate::books::is_book_kind(&folder.kind) {
            book::scan(&scan, discovered.paths, &mut seen).await
        } else {
            scan_folder(&scan, discovered, &mut seen).await
        };
    }
    if complete && failed == 0 {
        crate::catalog::availability::reconcile(state, availability, &seen).await?;
    }
    if folders.iter().any(|folder| folder.kind == "music") {
        crate::music::sources::refresh_library(state, id).await?;
    }
    let roots: Vec<PathBuf> = folders
        .iter()
        .map(|folder| PathBuf::from(&folder.path))
        .collect();
    let kinds: Vec<&str> = folders.iter().map(|folder| folder.kind.as_str()).collect();
    if let Some(artwork) = artwork
        && artwork
            .finish(state, &roots, &kinds, &images)
            .await
            .is_err()
    {
        tracing::warn!(
            error_code = "artwork_maintenance_failed",
            "Artwork cleanup deferred"
        );
    }
    sqlx::query(
        "UPDATE libraries SET scanned_at=CASE WHEN $2 THEN now() ELSE scanned_at END WHERE id=$1",
    )
    .bind(id)
    .bind(complete && failed == 0)
    .execute(&state.db)
    .await?;
    enqueue_followups(state, id).await?;
    ensure!(
        complete && failed == 0,
        "Library scan incomplete; existing availability retained"
    );
    Ok(())
}

async fn scan_folder(
    scan: &LibraryScan<'_>,
    discovered: DiscoveredFiles,
    seen: &mut HashSet<String>,
) -> usize {
    let DiscoveredFiles {
        paths, subtitles, ..
    } = discovered;
    let id = scan.id;
    let mut subtitles = crate::media::subtitles::group(&paths, subtitles);
    let mut directories =
        std::collections::BTreeMap::<PathBuf, Vec<(PathBuf, Vec<PathBuf>)>>::new();
    for path in paths {
        directories
            .entry(path.parent().unwrap_or(Path::new(scan.root)).to_owned())
            .or_default()
            .push((path.clone(), subtitles.remove(&path).unwrap_or_default()));
    }
    let discovered: usize = directories.values().map(Vec::len).sum();
    tracing::info!(library_id=%id, discovered, "Library files discovered");
    let mut results = futures_util::stream::iter(directories.into_values())
        .map(|files| async move {
            let mut metadata = file::Metadata::default();
            let mut results = Vec::new();
            for (path, subtitles) in files {
                let imported = path
                    .to_str()
                    .is_some_and(|path| scan.imported_checksums.contains_key(path));
                let operation = scan.file(path, subtitles, &mut metadata);
                results.push(if imported {
                    operation.await
                } else {
                    tokio::time::timeout(std::time::Duration::from_secs(120), operation)
                        .await
                        .context("Media indexing timed out")
                        .and_then(|result| result)
                });
            }
            results
        })
        .buffer_unordered(8);
    let mut processed = 0;
    let mut failed = 0;
    while let Some(batch) = results.next().await {
        for result in batch {
            processed += 1;
            match result {
                Ok(path) => {
                    seen.insert(path);
                }
                Err(_) => {
                    failed += 1;
                    tracing::warn!(library_id=%id,error_code="media_index_failed", "File deferred; library scan continuing");
                }
            }
        }
        if processed % 100 < 8 || processed == discovered {
            tracing::info!(library_id=%id, processed, discovered, failed, "Library scan progress");
        }
    }
    failed
}
