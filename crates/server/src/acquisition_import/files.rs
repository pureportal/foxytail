use super::{identity::Match, naming};
use crate::{AppState, imports, jobs, media::subtitles};
use anyhow::{Result, ensure};
use serde_json::Value;
use std::collections::HashSet;
use std::path::{Path, PathBuf};
use uuid::Uuid;

pub(super) struct InspectedFile {
    pub path: PathBuf,
    pub probe: serde_json::Value,
    pub subtitles: Vec<InspectedSubtitle>,
    pub nfo: Option<Value>,
    pub metadata_files: Vec<crate::television::sidecars::MetadataFile>,
}

pub(super) struct InspectedSubtitle {
    pub path: PathBuf,
    pub fingerprint: String,
}

fn is_supplementary(path: &Path) -> bool {
    path.components().any(|component| {
        let name = component.as_os_str().to_string_lossy().to_ascii_lowercase();
        let stem = name
            .rsplit_once('.')
            .map_or(name.as_str(), |(stem, _)| stem);
        matches!(
            name.as_str(),
            "sample"
                | "samples"
                | "extras"
                | "featurettes"
                | "trailers"
                | "behind the scenes"
                | "deleted scenes"
                | "interviews"
                | "bonus"
                | "special features"
                | "ncop"
                | "nced"
                | "creditless"
        ) || stem == "sample"
            || stem.ends_with(".sample")
            || stem.ends_with("-sample")
            || stem.ends_with("_sample")
    })
}

fn largest(paths: Vec<PathBuf>) -> Result<PathBuf> {
    let mut best = None;
    for path in paths {
        let size = std::fs::metadata(&path)?.len();
        if best.as_ref().is_none_or(|(known, _)| size > *known) {
            best = Some((size, path));
        }
    }
    best.map(|(_, path)| path)
        .ok_or_else(|| anyhow::anyhow!("Download has no playable media"))
}

pub(super) async fn media_files(
    state: &AppState,
    source: &Path,
    kind: &str,
    main_file_only: bool,
) -> Result<Vec<InspectedFile>> {
    let directory = source.to_owned();
    let (paths, mut captions) = tokio::task::spawn_blocking(move || -> Result<_> {
        let mut paths = Vec::new();
        let mut captions = Vec::new();
        for (index, entry) in walkdir::WalkDir::new(directory)
            .follow_links(false)
            .into_iter()
            .enumerate()
        {
            ensure!(index < 10000, "Download file limit exceeded");
            let entry = entry?;
            ensure!(
                !entry.file_type().is_symlink(),
                "Download links are forbidden"
            );
            if entry.file_type().is_file()
                && crate::media::supported_file(entry.path())
                && !is_supplementary(entry.path())
            {
                ensure!(paths.len() < 1000, "Too many media files");
                paths.push(entry.into_path());
            } else if entry.file_type().is_file()
                && matches!(subtitles::codec(entry.path()), Some("subrip" | "webvtt"))
            {
                captions.push(entry.into_path());
            }
        }
        ensure!(!paths.is_empty(), "Download has no playable media");
        paths.sort();
        if main_file_only {
            paths = vec![largest(paths)?];
        }
        Ok((paths, captions))
    })
    .await??;
    let source_root = if source.is_file() {
        source.parent().unwrap()
    } else {
        source
    };
    let mut association_paths = paths.clone();
    if source.is_file() {
        let mut entries = tokio::fs::read_dir(source_root).await?;
        let mut count = 0;
        association_paths.clear();
        while let Some(entry) = entries.next_entry().await? {
            count += 1;
            ensure!(count <= 10000, "Download file limit exceeded");
            let path = entry.path();
            if crate::media::supported_file(&path) {
                association_paths.push(path);
            } else if matches!(subtitles::codec(&path), Some("subrip" | "webvtt")) {
                captions.push(path);
            }
        }
    }
    let mut grouped = subtitles::group(&association_paths, captions);
    let mut files = Vec::with_capacity(paths.len());
    let mut metadata = crate::television::sidecars::Cache::default();
    let mut metadata_bytes = 0;
    for path in paths {
        let adjacent = grouped.remove(&path).unwrap_or_default();
        let path = jobs::safe_path(source, &path).await?;
        ensure!(path.to_str().is_some(), "Unsupported media filename");
        let probe = jobs::probe(state, &path).await?;
        let (nfo, metadata_files) = if matches!(kind, "series" | "anime") {
            let inspection = metadata.inspect(source_root, &path, kind).await?;
            (inspection.patch, inspection.files)
        } else {
            (
                crate::metadata::local::sidecar(source_root, &path).await?,
                Vec::new(),
            )
        };
        metadata_bytes += nfo.as_ref().map_or(0, |payload| payload.to_string().len());
        ensure!(
            metadata_bytes <= 8 * 1024 * 1024,
            "Download NFO metadata size exceeded"
        );
        if !imports::matches_kind(&probe, kind) {
            return Err(super::UnusableDownload::Damaged.into());
        }
        ensure!(adjacent.len() <= 32, "Too many acquired subtitles");
        let mut captions = Vec::new();
        for caption in adjacent {
            let caption = jobs::safe_path(source_root, &caption).await?;
            let caption_codec = subtitles::codec(&caption).unwrap();
            match subtitles::import_fingerprint(state, &caption, caption_codec).await {
                Ok(fingerprint) => captions.push(InspectedSubtitle {
                    path: caption,
                    fingerprint,
                }),
                Err(_) => tracing::warn!(
                    error_code = "invalid_import_subtitle",
                    "Subtitle excluded from import"
                ),
            }
        }
        files.push(InspectedFile {
            path,
            probe,
            subtitles: captions,
            nfo,
            metadata_files,
        });
    }
    Ok(files)
}

async fn release_earlier_import(
    state: &AppState,
    acquisition: Uuid,
    destination: &Path,
) -> Result<()> {
    let destination = destination
        .to_str()
        .ok_or_else(|| anyhow::anyhow!("Unsupported destination name"))?;
    sqlx::query("UPDATE import_journal SET destination=destination||'.superseded-'||id::text,updated_at=now() WHERE destination=$1 AND acquisition_id IS DISTINCT FROM $2")
        .bind(destination)
        .bind(acquisition)
        .execute(&state.db)
        .await?;
    Ok(())
}

pub(super) struct Destination<'a> {
    pub acquisition: Uuid,
    pub library: Uuid,
    pub root: &'a Path,
    pub directory: &'a Path,
    pub source_root: &'a Path,
    pub renamed: bool,
}

pub(super) async fn copy_selected(
    state: &AppState,
    target: Destination<'_>,
    files: &[InspectedFile],
    matches: &[Match],
    manifest: &[Value],
    names: &std::collections::HashMap<usize, String>,
) -> Result<usize> {
    let mut copied = HashSet::new();
    for selected in matches {
        let file = &files[selected.file_index];
        let name = names
            .get(&selected.file_index)
            .ok_or_else(|| anyhow::anyhow!("Import file name unavailable"))?;
        let destination = target.directory.join(name);
        imports::prepare_parent(target.root, destination.parent().unwrap()).await?;
        release_earlier_import(state, target.acquisition, &destination).await?;
        let id: Uuid = sqlx::query_scalar("INSERT INTO import_journal(id,acquisition_id,library_id,source,destination,state,fingerprint) VALUES($1,$2,$3,$4,$5,'approved',$6) ON CONFLICT(acquisition_id,source) WHERE acquisition_id IS NOT NULL DO UPDATE SET updated_at=now() RETURNING id")
            .bind(Uuid::new_v4()).bind(target.acquisition).bind(target.library).bind(file.path.to_str().unwrap()).bind(destination.to_str().unwrap()).bind(manifest[selected.file_index]["fingerprint"].as_str()).fetch_one(&state.db).await?;
        imports::copy_file(state, id).await?;
        copied.insert(file.path.clone());
        for caption in &file.subtitles {
            if !copied.insert(caption.path.clone()) {
                continue;
            }
            let caption_destination = if target.renamed {
                destination.with_file_name(
                    naming::sidecar_file(&file.path, &caption.path, &destination)
                        .ok_or_else(|| anyhow::anyhow!("Subtitle name unavailable"))?,
                )
            } else {
                target
                    .directory
                    .join(caption.path.strip_prefix(target.source_root)?)
            };
            release_earlier_import(state, target.acquisition, &caption_destination).await?;
            let caption_id: Uuid = sqlx::query_scalar("INSERT INTO import_journal(id,acquisition_id,library_id,source,destination,state,fingerprint,asset_kind,media_import_id) VALUES($1,$2,$3,$4,$5,'approved',$6,'subtitle',$7) ON CONFLICT(acquisition_id,source) WHERE acquisition_id IS NOT NULL DO UPDATE SET updated_at=now() RETURNING id")
                .bind(Uuid::new_v4()).bind(target.acquisition).bind(target.library).bind(caption.path.to_str().ok_or_else(|| anyhow::anyhow!("Unsupported subtitle filename"))?).bind(caption_destination.to_str().unwrap()).bind(&caption.fingerprint).bind(id).fetch_one(&state.db).await?;
            imports::copy_file(state, caption_id).await?;
        }
        for metadata in &file.metadata_files {
            let series_file = metadata
                .path
                .file_name()
                .is_some_and(|name| name.eq_ignore_ascii_case("tvshow.nfo"));
            if target.renamed
                && series_file
                && tokio::fs::try_exists(target.directory.join("tvshow.nfo")).await?
            {
                continue;
            }
            if !copied.insert(metadata.path.clone()) {
                continue;
            }
            let metadata_destination = if !target.renamed {
                target
                    .directory
                    .join(metadata.path.strip_prefix(target.source_root)?)
            } else if series_file {
                target.directory.join("tvshow.nfo")
            } else {
                destination.with_file_name(
                    naming::sidecar_file(&file.path, &metadata.path, &destination)
                        .ok_or_else(|| anyhow::anyhow!("NFO name unavailable"))?,
                )
            };
            imports::prepare_parent(target.root, metadata_destination.parent().unwrap()).await?;
            release_earlier_import(state, target.acquisition, &metadata_destination).await?;
            let metadata_id:Uuid=sqlx::query_scalar("INSERT INTO import_journal(id,acquisition_id,library_id,source,destination,state,fingerprint,asset_kind,media_import_id) VALUES($1,$2,$3,$4,$5,'approved',$6,'metadata',$7) ON CONFLICT(acquisition_id,source) WHERE acquisition_id IS NOT NULL DO UPDATE SET updated_at=now() RETURNING id")
                .bind(Uuid::new_v4()).bind(target.acquisition).bind(target.library).bind(metadata.path.to_str().ok_or_else(||anyhow::anyhow!("Unsupported NFO filename"))?).bind(metadata_destination.to_str().unwrap()).bind(&metadata.fingerprint).bind(id).fetch_one(&state.db).await?;
            imports::copy_file(state, metadata_id).await?;
        }
    }
    Ok(copied.len())
}
