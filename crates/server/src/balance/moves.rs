use super::{
    layout::Located,
    transfer::{self, Copied, Failure, Progress},
};
use crate::{AppState, media::disk, media::file_revision};
use anyhow::{Context, Result};
use std::{
    collections::HashMap,
    path::{MAIN_SEPARATOR, Path, PathBuf},
};
use uuid::Uuid;

pub(super) enum Outcome {
    Moved(u64),
    Skipped,
    Cancelled,
}

#[derive(Clone, Copy)]
pub(super) struct Request<'a> {
    pub source: &'a Located,
    pub destination: &'a Located,
    pub name: &'a str,
    pub estimate: u64,
}

struct Paths {
    source: PathBuf,
    destination: PathBuf,
    staging: PathBuf,
    trash: PathBuf,
    name: String,
}

impl Paths {
    fn new(id: Uuid, source: PathBuf, destination: PathBuf, name: &str) -> Self {
        Self {
            staging: transfer::sibling(&destination, id),
            trash: transfer::sibling(&source, id),
            source,
            destination,
            name: name.to_owned(),
        }
    }

    fn staged(&self) -> PathBuf {
        self.staging.join(&self.name)
    }

    fn trashed(&self) -> PathBuf {
        self.trash.join(&self.name)
    }
}

fn text(path: &Path) -> Result<&str> {
    path.to_str().context("Unsupported media path")
}

async fn mark(state: &AppState, id: Uuid, next: &str, error: Option<&str>) -> Result<()> {
    sqlx::query("UPDATE storage_moves SET state=$2,error_code=$3,updated_at=now() WHERE id=$1")
        .bind(id)
        .bind(next)
        .bind(error)
        .execute(&state.db)
        .await?;
    Ok(())
}

pub(super) async fn perform(state: &AppState, request: Request<'_>) -> Result<Outcome> {
    let id = Uuid::new_v4();
    let paths = Paths::new(
        id,
        Path::new(&request.source.path).join(request.name),
        Path::new(&request.destination.path).join(request.name),
        request.name,
    );
    sqlx::query("INSERT INTO storage_moves(id,library_id,source,destination,name,bytes,state) VALUES($1,$2,$3,$4,$5,$6,'copying')")
        .bind(id)
        .bind(request.source.library_id)
        .bind(text(&paths.source)?)
        .bind(text(&paths.destination)?)
        .bind(request.name)
        .bind(i64::try_from(request.estimate)?)
        .execute(&state.db)
        .await?;
    let (bytes, files) = match stage(state, id, &paths).await {
        Ok(staged) => staged,
        Err(failure) => return abandon(state, id, &paths, failure).await,
    };
    if let Err(failure) = publish(state, id, &paths, request, bytes, &files).await? {
        return abandon(state, id, &paths, failure).await;
    }
    cleanup(state, id, &paths).await?;
    tracing::info!(move_id=%id, bytes, "Title moved between library folders");
    Ok(Outcome::Moved(bytes))
}

async fn abandon(state: &AppState, id: Uuid, paths: &Paths, failure: Failure) -> Result<Outcome> {
    tracing::warn!(move_id=%id, error_code=failure.code(), "Title move abandoned");
    transfer::remove_tree(&paths.staging).await?;
    transfer::remove_empty(&paths.trash).await?;
    let cancelled = matches!(failure, Failure::Cancelled);
    mark(
        state,
        id,
        if cancelled { "cancelled" } else { "failed" },
        Some(failure.code()),
    )
    .await?;
    Ok(if cancelled {
        Outcome::Cancelled
    } else {
        Outcome::Skipped
    })
}

async fn stage(state: &AppState, id: Uuid, paths: &Paths) -> Result<(u64, Vec<Copied>), Failure> {
    if !tokio::fs::symlink_metadata(&paths.source).await?.is_dir() {
        return Err(Failure::Unsupported);
    }
    if transfer::exists(&paths.destination).await? {
        return Err(Failure::Exists);
    }
    let entries = transfer::survey(&paths.source).await?;
    let bytes = entries.bytes();
    sqlx::query("UPDATE storage_moves SET bytes=$2,updated_at=now() WHERE id=$1")
        .bind(id)
        .bind(i64::try_from(bytes).map_err(|_| Failure::Unsupported)?)
        .execute(&state.db)
        .await?;
    let room = disk::usage(paths.destination.parent().ok_or(Failure::Unsupported)?)
        .await
        .map_err(|_| Failure::Io)?;
    if room.available.saturating_sub(room.total / 100) < bytes {
        return Err(Failure::NoSpace);
    }
    tokio::fs::create_dir(&paths.staging).await?;
    let mut progress = Progress::new(state, id);
    let copied = transfer::copy(&paths.source, &paths.staged(), &entries, &mut progress).await?;
    Ok((bytes, copied))
}

async fn publish(
    state: &AppState,
    id: Uuid,
    paths: &Paths,
    request: Request<'_>,
    bytes: u64,
    files: &[Copied],
) -> Result<Result<(), Failure>> {
    let revisions: HashMap<&Path, &str> = files
        .iter()
        .map(|file| (file.relative.as_path(), file.revision.as_str()))
        .collect();
    let prefix = format!("{}{MAIN_SEPARATOR}", text(&paths.source)?);
    let mut tx = state.db.begin().await?;
    crate::catalog::roots::lock(state, &mut tx)
        .await
        .map_err(|error| anyhow::anyhow!(error.1))?;
    let folders: i64 =
        sqlx::query_scalar("SELECT count(*) FROM library_folders WHERE id=ANY($1) AND available")
            .bind(vec![request.source.id, request.destination.id])
            .fetch_one(&mut *tx)
            .await?;
    if folders != 2 {
        return Ok(Err(Failure::Changed));
    }
    let media: Vec<(Uuid, String, Option<String>)> = sqlx::query_as(
        "SELECT id,path,file_revision FROM media_files WHERE starts_with(path,$1) AND available ORDER BY id FOR UPDATE",
    )
    .bind(&prefix)
    .fetch_all(&mut *tx)
    .await?;
    let unchanged = media.iter().all(|(_, path, revision)| {
        Path::new(path)
            .strip_prefix(&paths.source)
            .ok()
            .and_then(|relative| revisions.get(relative))
            .is_some_and(|copied| revision.as_deref() == Some(*copied))
    });
    if !unchanged {
        return Ok(Err(Failure::Changed));
    }
    let ids: Vec<Uuid> = media.iter().map(|(id, _, _)| *id).collect();
    let in_use: bool = sqlx::query_scalar("SELECT EXISTS(SELECT 1 FROM playback_sessions WHERE file_id=ANY($1) AND NOT cancelled AND expires_at>now())")
        .bind(&ids)
        .fetch_one(&mut *tx)
        .await?;
    if in_use {
        return Ok(Err(Failure::InUse));
    }
    sqlx::query("UPDATE storage_moves SET state='publishing',updated_at=now() WHERE id=$1")
        .bind(id)
        .execute(&mut *tx)
        .await?;
    tx.commit().await?;
    if let Err(failure) = swap(paths).await? {
        return Ok(Err(failure));
    }
    match record(state, id, paths, &media, files, bytes).await {
        Ok(()) => Ok(Ok(())),
        Err(_) => {
            let current: String = sqlx::query_scalar("SELECT state FROM storage_moves WHERE id=$1")
                .bind(id)
                .fetch_one(&state.db)
                .await?;
            if current == "cleanup" {
                return Ok(Ok(()));
            }
            tracing::warn!(move_id=%id, error_code="move_record_failed", "Title move could not be recorded");
            restore(paths).await?;
            Ok(Err(Failure::Unrecorded))
        }
    }
}

async fn swap(paths: &Paths) -> Result<Result<(), Failure>> {
    if let Err(error) = tokio::fs::create_dir(&paths.trash).await {
        return Ok(Err(error.into()));
    }
    if let Err(error) = tokio::fs::rename(&paths.source, paths.trashed()).await {
        transfer::remove_empty(&paths.trash).await?;
        return Ok(Err(error.into()));
    }
    if let Err(error) = tokio::fs::rename(paths.staged(), &paths.destination).await {
        tokio::fs::rename(paths.trashed(), &paths.source).await?;
        transfer::remove_empty(&paths.trash).await?;
        return Ok(Err(error.into()));
    }
    for parent in [paths.destination.parent(), paths.source.parent()]
        .into_iter()
        .flatten()
    {
        transfer::sync_directory(parent).await?;
    }
    Ok(Ok(()))
}

async fn restore(paths: &Paths) -> Result<()> {
    let trashed = paths.trashed();
    if transfer::exists(&trashed).await? {
        if transfer::exists(&paths.destination).await? && !transfer::exists(&paths.staged()).await?
        {
            tokio::fs::create_dir_all(&paths.staging).await?;
            tokio::fs::rename(&paths.destination, paths.staged()).await?;
        }
        if !transfer::exists(&paths.source).await? {
            tokio::fs::rename(&trashed, &paths.source).await?;
        }
    }
    transfer::remove_empty(&paths.trash).await?;
    Ok(())
}

async fn record(
    state: &AppState,
    id: Uuid,
    paths: &Paths,
    media: &[(Uuid, String, Option<String>)],
    files: &[Copied],
    bytes: u64,
) -> Result<()> {
    let mut current = HashMap::with_capacity(files.len());
    for file in files {
        let snapshot = file_revision::capture(&paths.destination.join(&file.relative)).await?;
        current.insert(
            file.relative.as_path(),
            (file.revision.as_str(), snapshot.revision),
        );
    }
    let relocate = |path: &str| -> Option<(String, String, String)> {
        let relative = Path::new(path).strip_prefix(&paths.source).ok()?;
        let (copied, revision) = current.get(relative)?;
        Some((
            paths.destination.join(relative).to_str()?.to_owned(),
            (*copied).to_owned(),
            revision.clone(),
        ))
    };
    let prefix = format!("{}{MAIN_SEPARATOR}", text(&paths.source)?);
    let mut tx = state.db.begin().await?;
    for (file, path, _) in media {
        let (moved, _, revision) = relocate(path).context("Moved file missing")?;
        sqlx::query("UPDATE media_files SET path=$2,file_revision=$3 WHERE id=$1")
            .bind(file)
            .bind(moved)
            .bind(revision)
            .execute(&mut *tx)
            .await?;
    }
    let subtitles: Vec<(Uuid, String, Option<String>)> = sqlx::query_as(
        "SELECT id,path,file_revision FROM media_subtitles WHERE starts_with(path,$1) FOR UPDATE",
    )
    .bind(&prefix)
    .fetch_all(&mut *tx)
    .await?;
    for (subtitle, path, previous) in subtitles {
        let Some((moved, copied, revision)) = relocate(&path) else {
            continue;
        };
        let revision = if previous.as_deref() == Some(copied.as_str()) {
            Some(revision)
        } else {
            previous
        };
        sqlx::query("UPDATE media_subtitles SET path=$2,file_revision=$3 WHERE id=$1")
            .bind(subtitle)
            .bind(moved)
            .bind(revision)
            .execute(&mut *tx)
            .await?;
    }
    let (sources, destinations): (Vec<String>, Vec<String>) = files
        .iter()
        .filter_map(|file| {
            Some((
                paths.source.join(&file.relative).to_str()?.to_owned(),
                paths.destination.join(&file.relative).to_str()?.to_owned(),
            ))
        })
        .unzip();
    sqlx::query("UPDATE import_journal j SET destination=moved.destination,updated_at=now() FROM unnest($1::text[],$2::text[]) AS moved(source,destination) WHERE j.destination=moved.source")
        .bind(&sources)
        .bind(&destinations)
        .execute(&mut *tx)
        .await?;
    let ids: Vec<Uuid> = media.iter().map(|(id, _, _)| *id).collect();
    sqlx::query(
        "UPDATE playback_sessions SET cancelled=true WHERE file_id=ANY($1) AND NOT cancelled",
    )
    .bind(&ids)
    .execute(&mut *tx)
    .await?;
    sqlx::query(
        "UPDATE storage_moves SET state='cleanup',processed_bytes=$2,updated_at=now() WHERE id=$1",
    )
    .bind(id)
    .bind(i64::try_from(bytes.saturating_mul(2))?)
    .execute(&mut *tx)
    .await?;
    tx.commit().await?;
    Ok(())
}

async fn cleanup(state: &AppState, id: Uuid, paths: &Paths) -> Result<()> {
    let removed = async {
        transfer::remove_tree(&paths.trash).await?;
        transfer::remove_empty(&paths.staging).await
    }
    .await;
    match removed {
        Ok(()) => mark(state, id, "done", None).await,
        Err(error) => {
            sqlx::query(
                "UPDATE storage_moves SET error_code='cleanup_failed',updated_at=now() WHERE id=$1",
            )
            .bind(id)
            .execute(&state.db)
            .await?;
            Err(error).context("Moved title's previous copy could not be removed")
        }
    }
}

pub(super) async fn recover(state: &AppState) -> Result<()> {
    let pending: Vec<(Uuid, String, String, String, String)> = sqlx::query_as("SELECT id,source,destination,name,state FROM storage_moves WHERE state IN ('copying','publishing','cleanup') ORDER BY created_at,id")
        .fetch_all(&state.db)
        .await?;
    for (id, source, destination, name, phase) in pending {
        let paths = Paths::new(id, source.into(), destination.into(), &name);
        if phase == "cleanup" {
            cleanup(state, id, &paths).await?;
            continue;
        }
        if phase == "publishing" {
            restore(&paths).await?;
        }
        transfer::remove_tree(&paths.staging).await?;
        transfer::remove_empty(&paths.trash).await?;
        mark(state, id, "failed", Some("interrupted")).await?;
    }
    Ok(())
}
