use crate::{AppState, media::file_revision};
use sha2::{Digest, Sha256};
use std::{
    io::ErrorKind,
    path::{Path, PathBuf},
    time::{Duration, Instant},
};
use tokio::io::{AsyncReadExt, AsyncWriteExt};
use uuid::Uuid;

pub(crate) const STAGING_PREFIX: &str = ".foxytail-balance-";
const BUFFER_BYTES: usize = 1 << 20;

pub(super) fn sibling(path: &Path, id: Uuid) -> PathBuf {
    path.with_file_name(format!("{STAGING_PREFIX}{}", id.simple()))
}

#[derive(Debug)]
pub(super) enum Failure {
    Cancelled,
    Changed,
    Exists,
    InUse,
    Mismatch,
    NoSpace,
    Unrecorded,
    Unsupported,
    Io,
    Database,
}

impl Failure {
    pub fn code(&self) -> &'static str {
        match self {
            Self::Cancelled => "stopped",
            Self::Changed => "source_changed",
            Self::Exists => "destination_exists",
            Self::InUse => "in_use",
            Self::Mismatch => "verification_failed",
            Self::NoSpace => "insufficient_space",
            Self::Unrecorded => "publish_failed",
            Self::Unsupported => "unsupported_entry",
            Self::Io => "copy_failed",
            Self::Database => "database_unavailable",
        }
    }
}

impl From<std::io::Error> for Failure {
    fn from(error: std::io::Error) -> Self {
        if error.kind() == ErrorKind::NotFound {
            Self::Changed
        } else {
            Self::Io
        }
    }
}

impl From<sqlx::Error> for Failure {
    fn from(_: sqlx::Error) -> Self {
        Self::Database
    }
}

pub(super) struct Entries {
    directories: Vec<PathBuf>,
    pub files: Vec<(PathBuf, u64)>,
}

impl Entries {
    pub fn bytes(&self) -> u64 {
        self.files.iter().map(|(_, bytes)| bytes).sum()
    }
}

pub(super) struct Copied {
    pub relative: PathBuf,
    pub revision: String,
}

pub(super) async fn survey(source: &Path) -> Result<Entries, Failure> {
    let source = source.to_owned();
    tokio::task::spawn_blocking(move || {
        let mut entries = Entries {
            directories: Vec::new(),
            files: Vec::new(),
        };
        for entry in walkdir::WalkDir::new(&source)
            .follow_links(false)
            .sort_by_file_name()
        {
            let entry = entry.map_err(|error| {
                error
                    .into_io_error()
                    .map(Failure::from)
                    .unwrap_or(Failure::Unsupported)
            })?;
            let relative = entry
                .path()
                .strip_prefix(&source)
                .map_err(|_| Failure::Unsupported)?
                .to_owned();
            if entry.file_type().is_dir() {
                entries.directories.push(relative);
            } else if entry.file_type().is_file() {
                entries.files.push((
                    relative,
                    entry.metadata().map_err(|_| Failure::Changed)?.len(),
                ));
            } else {
                return Err(Failure::Unsupported);
            }
        }
        Ok(entries)
    })
    .await
    .map_err(|_| Failure::Io)?
}

pub(super) struct Progress<'a> {
    state: &'a AppState,
    id: Uuid,
    processed: u64,
    reported: Instant,
}

impl<'a> Progress<'a> {
    pub fn new(state: &'a AppState, id: Uuid) -> Self {
        Self {
            state,
            id,
            processed: 0,
            reported: Instant::now(),
        }
    }

    async fn advance(&mut self, bytes: usize) -> Result<(), Failure> {
        self.processed += bytes as u64;
        if self.reported.elapsed() < Duration::from_secs(2) {
            return Ok(());
        }
        self.reported = Instant::now();
        let active: bool = sqlx::query_scalar("UPDATE storage_moves SET processed_bytes=$2,updated_at=now() WHERE id=$1 RETURNING (SELECT run_started_at IS NOT NULL AND run_finished_at IS NULL FROM storage_balance)")
            .bind(self.id)
            .bind(self.processed as i64)
            .fetch_one(&self.state.db)
            .await?;
        if active {
            Ok(())
        } else {
            Err(Failure::Cancelled)
        }
    }
}

pub(super) async fn copy(
    source: &Path,
    target: &Path,
    entries: &Entries,
    progress: &mut Progress<'_>,
) -> Result<Vec<Copied>, Failure> {
    for directory in &entries.directories {
        tokio::fs::create_dir(target.join(directory)).await?;
    }
    let mut copied = Vec::with_capacity(entries.files.len());
    for (relative, _) in &entries.files {
        let revision = copy_file(&source.join(relative), &target.join(relative), progress).await?;
        copied.push(Copied {
            relative: relative.clone(),
            revision,
        });
    }
    Ok(copied)
}

async fn copy_file(
    source: &Path,
    target: &Path,
    progress: &mut Progress<'_>,
) -> Result<String, Failure> {
    let (mut input, snapshot) = file_revision::open(source).await?;
    let mut output = tokio::fs::OpenOptions::new()
        .write(true)
        .create_new(true)
        .open(target)
        .await?;
    let mut buffer = vec![0u8; BUFFER_BYTES];
    let mut hash = Sha256::new();
    let mut bytes = 0u64;
    loop {
        let read = input.read(&mut buffer).await?;
        if read == 0 {
            break;
        }
        hash.update(&buffer[..read]);
        output.write_all(&buffer[..read]).await?;
        bytes += read as u64;
        progress.advance(read).await?;
    }
    if i64::try_from(bytes).ok() != Some(snapshot.size)
        || file_revision::from_file(&input).await? != snapshot
    {
        return Err(Failure::Changed);
    }
    output.flush().await?;
    output.sync_all().await?;
    output.into_std().await.set_modified(snapshot.modified)?;
    let expected = hash.finalize();
    let mut written = tokio::fs::File::open(target).await?;
    let mut check = Sha256::new();
    loop {
        let read = written.read(&mut buffer).await?;
        if read == 0 {
            break;
        }
        check.update(&buffer[..read]);
        progress.advance(read).await?;
    }
    if check.finalize() != expected {
        return Err(Failure::Mismatch);
    }
    Ok(snapshot.revision)
}

#[cfg(unix)]
pub(super) async fn sync_directory(path: &Path) -> std::io::Result<()> {
    let path = path.to_owned();
    tokio::task::spawn_blocking(move || std::fs::File::open(path)?.sync_all()).await?
}

#[cfg(not(unix))]
pub(super) async fn sync_directory(_: &Path) -> std::io::Result<()> {
    Ok(())
}

pub(super) async fn remove_tree(path: &Path) -> std::io::Result<()> {
    match tokio::fs::remove_dir_all(path).await {
        Err(error) if error.kind() != ErrorKind::NotFound => Err(error),
        _ => Ok(()),
    }
}

pub(super) async fn remove_empty(path: &Path) -> std::io::Result<()> {
    match tokio::fs::remove_dir(path).await {
        Err(error) if error.kind() != ErrorKind::NotFound => Err(error),
        _ => Ok(()),
    }
}

pub(super) async fn exists(path: &Path) -> std::io::Result<bool> {
    match tokio::fs::symlink_metadata(path).await {
        Ok(_) => Ok(true),
        Err(error) if error.kind() == ErrorKind::NotFound => Ok(false),
        Err(error) => Err(error),
    }
}
