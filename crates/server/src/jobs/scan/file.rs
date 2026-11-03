use super::LibraryScan;
use crate::{
    AppState,
    jobs::{InvalidMedia, fingerprint, probe, safe_path},
    media::file_revision,
};
use anyhow::{Context, Result};
use serde_json::{Value, json};
use std::{
    collections::HashMap,
    path::{Path, PathBuf},
};
use uuid::Uuid;

#[derive(Default)]
pub(super) struct Metadata {
    episodes: crate::television::sidecars::Cache,
    movies: HashMap<PathBuf, Option<Value>>,
}

#[derive(sqlx::FromRow)]
struct CachedFile {
    id: Uuid,
    size: i64,
    file_revision: Option<String>,
    probe: Value,
    fingerprint: String,
}

async fn exclude(state: &AppState, old: Option<&CachedFile>) -> Result<()> {
    if let Some(old) = old {
        let mut tx = state.db.begin().await?;
        crate::media::source::invalidate_in(
            &mut tx,
            old.id,
            old.file_revision.as_deref(),
            &old.probe,
        )
        .await?;
        tx.commit().await?;
    }
    Ok(())
}

impl LibraryScan<'_> {
    pub(super) async fn file(
        &self,
        path: PathBuf,
        subtitle_paths: Vec<PathBuf>,
        metadata: &mut Metadata,
    ) -> Result<String> {
        let state = self.state;
        let root = self.root;
        let kind = self.kind;
        let id = self.id;
        let path = safe_path(Path::new(&root), &path).await?;
        let snapshot = file_revision::capture(&path).await?;
        let size = snapshot.size;
        let path_text = path.to_str().context("Invalid media path")?.to_owned();
        let old: Option<CachedFile> = sqlx::query_as(
            "SELECT id,size,file_revision,probe,fingerprint FROM media_files WHERE path=$1",
        )
        .bind(&path_text)
        .fetch_optional(&state.db)
        .await?;
        let cached = old.as_ref().filter(|old| {
            old.size == size && old.file_revision.as_deref() == Some(snapshot.revision.as_str())
        });
        let imported_checksum = self.imported_checksums.get(&path_text);
        let fingerprint = if let Some(old) = cached
            .filter(|old| imported_checksum.is_none_or(|expected| expected == &old.fingerprint))
        {
            old.fingerprint.clone()
        } else if imported_checksum.is_some() {
            fingerprint(&path).await?
        } else {
            snapshot.revision.clone()
        };
        let reusable = old.as_ref().filter(|old| {
            old.file_revision.is_some()
                && old.fingerprint == fingerprint
                && crate::media::input::supported(&old.probe)
        });
        let probe = if let Some(old) = reusable {
            old.probe.clone()
        } else {
            match probe(state, &path).await {
                Ok(probe) => probe,
                Err(error) if error.is::<InvalidMedia>() => {
                    exclude(state, old.as_ref()).await?;
                    tracing::warn!(error_code = "invalid_media", "File excluded from scan");
                    return Ok(path_text);
                }
                Err(error) => return Err(error),
            }
        };
        let local_metadata = if matches!(kind, "series" | "anime") {
            metadata
                .episodes
                .inspect(Path::new(&root), &path, kind)
                .await
                .map(|inspection| inspection.patch)
        } else {
            crate::metadata::local::sidecar(Path::new(&root), &path).await
        };
        let nfo = match local_metadata {
            Ok(value) => value,
            Err(_) => {
                tracing::warn!(
                    error_code = "invalid_local_metadata",
                    "Local metadata excluded from scan"
                );
                return Ok(path_text);
            }
        };
        let nfo = if kind == "movie" {
            match crate::movies::local::discover(Path::new(&root), &path, nfo, &mut metadata.movies)
                .await
            {
                Ok(nfo) => nfo,
                Err(_) => {
                    tracing::warn!(
                        error_code = "invalid_movie_metadata",
                        "Movie metadata excluded from scan"
                    );
                    return Ok(path_text);
                }
            }
        } else {
            nfo
        };
        let streams = probe["streams"].as_array().context("No media streams")?;
        if !streams
            .iter()
            .any(|s| matches!(s["codec_type"].as_str(), Some("video" | "audio")))
        {
            exclude(state, old.as_ref()).await?;
            return Ok(path_text);
        }
        let tags = probe["format"]["tags"].clone();
        let title = tags["title"]
            .as_str()
            .or_else(|| path.file_stem().and_then(|s| s.to_str()))
            .unwrap_or("Untitled")
            .to_owned();
        let file_id = old.as_ref().map(|row| row.id).unwrap_or_else(Uuid::new_v4);
        let captions = if !subtitle_paths.is_empty() || self.indexed_subtitles.contains(&file_id) {
            Some(
                crate::media::subtitles::inspect(
                    state,
                    file_id,
                    Path::new(&root),
                    &path,
                    &subtitle_paths,
                )
                .await?,
            )
        } else {
            None
        };
        if file_revision::capture(&path).await? != snapshot {
            exclude(state, old.as_ref()).await?;
            crate::jobs::enqueue(
                state,
                "scan",
                json!({"library_id":id}),
                format!("scan:{id}"),
            )
            .await
            .map_err(|_| anyhow::anyhow!("Scan rescheduling failed"))?;
            tracing::warn!(
                error_code = "media_changed_during_scan",
                "Changed file deferred for another scan"
            );
            return Ok(path_text);
        }
        let mut tx = state.db.begin().await?;
        if let Some(old) = &old
            && !crate::media::input::supported(&old.probe)
        {
            crate::media::source::invalidate_in(
                &mut tx,
                old.id,
                old.file_revision.as_deref(),
                &old.probe,
            )
            .await?;
        }
        let item: Option<Uuid> =
            sqlx::query_scalar("SELECT item_id FROM media_files WHERE path=$1")
                .bind(&path_text)
                .fetch_optional(&mut *tx)
                .await?;
        let item = item.unwrap_or_else(Uuid::new_v4);
        sqlx::query("INSERT INTO items(id,library_id,kind,title,sort_title) VALUES($1,$2,$3,$4,lower($4)) ON CONFLICT(id) DO NOTHING").bind(item).bind(id).bind(kind).bind(&title).execute(&mut *tx).await?;
        let mut file_metadata = crate::metadata::filename::inspect(Path::new(&root), &path, kind);
        let file_fields = &mut file_metadata["fields"];
        if !nfo.as_ref().is_some_and(|payload| {
            crate::television::numbering::has_explicit_numbering(&payload["fields"])
        }) && let Some(numbering) = crate::television::filename::parse(&path, kind)
        {
            if let Some(season) = numbering.season {
                file_fields["season"] = json!(season);
                file_fields["episode_numbers"] = json!(numbering.episodes);
            }
            if !numbering.absolute.is_empty() {
                file_fields["absolute_episode_numbers"] = json!(numbering.absolute);
            }
        }
        let mut tag_fields = crate::music::tags::fields(&tags, &probe["format"]["duration"]);
        let named_by_folder = kind == "movie"
            && file_metadata["external_ids"]
                .as_object()
                .is_some_and(|ids| !ids.is_empty());
        if kind != "music"
            && (named_by_folder
                || tag_fields["title"]
                    .as_str()
                    .is_some_and(crate::metadata::filename::release_title))
        {
            tag_fields.as_object_mut().unwrap().remove("title");
        }
        crate::metadata::apply_sources(
            &mut tx,
            item,
            vec![
                ("file", Some(file_metadata)),
                ("tags", Some(json!({"fields":tag_fields}))),
                ("nfo", nfo),
            ],
        )
        .await?;
        let changed=sqlx::query("INSERT INTO media_files(id,item_id,path,size,file_revision,fingerprint,probe) VALUES($1,$2,$3,$4,$5,$6,$7) ON CONFLICT(path) DO UPDATE SET size=$4,file_revision=$5,fingerprint=$6,probe=$7,available=true WHERE media_files.size<>$4 OR media_files.file_revision IS DISTINCT FROM $5 OR media_files.fingerprint<>$6 OR media_files.probe<>$7 OR NOT media_files.available").bind(file_id).bind(item).bind(&path_text).bind(size).bind(&snapshot.revision).bind(&fingerprint).bind(&probe).execute(&mut *tx).await?.rows_affected()!=0;
        if let Some(captions) = captions {
            let actual_file: Uuid = sqlx::query_scalar("SELECT id FROM media_files WHERE path=$1")
                .bind(&path_text)
                .fetch_one(&mut *tx)
                .await?;
            crate::media::subtitles::persist(&mut tx, actual_file, captions).await?;
        }
        if kind == "music" {
            let missing: bool = sqlx::query_scalar(
                "SELECT NOT EXISTS(SELECT 1 FROM music_tracks WHERE item_id=$1)",
            )
            .bind(item)
            .fetch_one(&mut *tx)
            .await?;
            if changed || missing {
                crate::music::index::sync(&mut tx, item).await?;
            }
        }
        if matches!(kind, "series" | "anime") {
            crate::television::index::sync(&mut tx, item).await?;
        }
        if kind == "movie" {
            crate::movies::index::sync(&mut tx, item).await?;
        }
        tx.commit().await?;
        if let Some(artwork) = self.artwork
            && artwork
                .refresh(
                    state,
                    item,
                    Path::new(&root),
                    crate::artwork::source::Media {
                        path: &path,
                        probe: &probe,
                        revision: &snapshot.revision,
                    },
                    self.images,
                )
                .await
                .is_err()
        {
            tracing::warn!(
                error_code = "artwork_unavailable",
                "Artwork excluded from scan"
            );
        }
        Ok(path_text)
    }
}
