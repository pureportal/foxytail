use anyhow::{Context, Result, ensure};
use std::{
    collections::{HashSet, VecDeque},
    path::{Path, PathBuf},
    process::Stdio,
    time::Duration,
};
use tokio::{
    io::{AsyncReadExt, AsyncWriteExt},
    process::Command,
};

const NESTED_ARCHIVE_LEVELS: usize = 2;
const MAX_ARCHIVES: usize = 1000;

struct Entry {
    path: PathBuf,
    size: u64,
}

fn is_first_archive_volume(name: &str) -> bool {
    let name = name.to_lowercase();
    let first_rar = name.ends_with(".rar")
        && name.rsplit_once(".part").is_none_or(|(_, part)| {
            part.strip_suffix(".rar")
                .and_then(|part| part.parse::<u32>().ok())
                .is_none_or(|part| part == 1)
        });
    first_rar || name.ends_with(".7z") || name.ends_with(".zip") || name.ends_with(".7z.001")
}

async fn nested_archives(directory: &Path) -> Result<Vec<PathBuf>> {
    let mut archives = Vec::new();
    let mut directories = vec![directory.to_owned()];
    while let Some(directory) = directories.pop() {
        let mut entries = tokio::fs::read_dir(&directory).await?;
        while let Some(entry) = entries.next_entry().await? {
            let file_type = entry.file_type().await?;
            if file_type.is_dir() {
                directories.push(entry.path());
            } else if file_type.is_file()
                && is_first_archive_volume(&entry.file_name().to_string_lossy())
            {
                archives.push(entry.path());
            }
        }
    }
    archives.sort();
    Ok(archives)
}

pub async fn process(
    directory: &Path,
    config: &crate::config::Config,
    password: Option<&str>,
) -> Result<()> {
    let mut entries = tokio::fs::read_dir(directory).await?;
    let mut archives = Vec::new();
    while let Some(entry) = entries.next_entry().await? {
        if entry.file_type().await?.is_file()
            && is_first_archive_volume(&entry.file_name().to_string_lossy())
        {
            archives.push(entry.path());
        }
    }
    archives.sort();
    if archives.is_empty() {
        return Ok(());
    }
    let ready = directory.join("unpacked");
    if tokio::fs::try_exists(ready.join(".ready")).await? {
        return Ok(());
    }
    let staging = tempfile::Builder::new()
        .prefix(".unpack-")
        .tempdir_in(directory)?;
    let mut pending: VecDeque<(PathBuf, usize)> =
        archives.into_iter().map(|archive| (archive, 0)).collect();
    let mut remaining_bytes = config.max_unpacked_bytes;
    let mut extracted = 0usize;
    while let Some((archive, level)) = pending.pop_front() {
        ensure!(
            extracted < MAX_ARCHIVES,
            "Download contains too many archives"
        );
        let destination = staging.path().join(extracted.to_string());
        extracted += 1;
        remaining_bytes -= extract(
            &archive,
            &destination,
            &config.archive_tool,
            password,
            remaining_bytes,
        )
        .await?;
        if level < NESTED_ARCHIVE_LEVELS {
            pending.extend(
                nested_archives(&destination)
                    .await?
                    .into_iter()
                    .map(|nested| (nested, level + 1)),
            );
        }
    }
    tokio::fs::write(staging.path().join(".ready"), b"verified").await?;
    tokio::fs::rename(staging.path(), ready).await?;
    Ok(())
}

pub fn relative_path(value: &str) -> Result<PathBuf> {
    ensure!(
        !value.is_empty() && !value.starts_with(['/', '\\']) && !value.contains(':'),
        "Unsafe archive path"
    );
    let mut path = PathBuf::new();
    for part in value.split(['/', '\\']) {
        crate::manifest::safe_filename(part)?;
        path.push(part);
    }
    Ok(path)
}

fn listing(output: &str, maximum: u64) -> Result<Vec<Entry>> {
    let mut entries = Vec::new();
    let mut seen = HashSet::new();
    let mut total = 0u64;
    for block in output.replace("\r\n", "\n").split("\n\n") {
        let fields: std::collections::HashMap<_, _> = block
            .lines()
            .filter_map(|line| line.split_once(" = "))
            .collect();
        let Some(name) = fields.get("Path") else {
            continue;
        };
        ensure!(
            !["Symbolic Link", "Hard Link", "Copy Link"]
                .iter()
                .any(|field| { fields.get(field).is_some_and(|value| !value.is_empty()) })
                && !fields.get("Attributes").is_some_and(|value| value
                    .split_whitespace()
                    .any(|part| part.starts_with('l'))),
            "Archive links are not permitted"
        );
        let path = relative_path(name)?;
        ensure!(
            seen.insert(name.replace('\\', "/").to_lowercase()),
            "Duplicate archive path"
        );
        if fields.get("Folder") == Some(&"+")
            || fields
                .get("Attributes")
                .is_some_and(|value| value.starts_with('D'))
        {
            continue;
        }
        let size: u64 = fields
            .get("Size")
            .context("Missing archive file size")?
            .parse()?;
        total = total.checked_add(size).context("Archive size overflow")?;
        ensure!(
            total <= maximum && entries.len() < 100_000,
            "Archive exceeds extraction limit"
        );
        entries.push(Entry { path, size });
    }
    ensure!(!entries.is_empty(), "Archive contains no regular files");
    Ok(entries)
}

fn command(tool: &str) -> Command {
    let mut command = Command::new(tool);
    command
        .kill_on_drop(true)
        .stdin(Stdio::null())
        .stderr(Stdio::piped());
    #[cfg(windows)]
    command.creation_flags(0x08000000);
    command
}

pub async fn extract(
    archive: &Path,
    destination: &Path,
    tool: &str,
    password: Option<&str>,
    maximum: u64,
) -> Result<u64> {
    let password = format!("-p{}", password.unwrap_or(""));
    let mut child = command(tool)
        .args(["l", "-slt", "-ba", "-sccUTF-8", &password, "--"])
        .arg(archive)
        .stdout(Stdio::piped())
        .spawn()?;
    let mut output = child.stdout.take().unwrap().take(32 * 1024 * 1024 + 1);
    let mut errors = child.stderr.take().unwrap();
    let inspect = async {
        let read = async {
            let mut bytes = Vec::new();
            output.read_to_end(&mut bytes).await?;
            ensure!(
                bytes.len() <= 32 * 1024 * 1024,
                "Archive listing exceeds limit"
            );
            Ok::<_, anyhow::Error>(bytes)
        };
        let drain = async {
            let mut buffer = [0u8; 4096];
            while errors.read(&mut buffer).await? != 0 {}
            Ok::<_, anyhow::Error>(())
        };
        let (bytes, ()) = tokio::try_join!(read, drain)?;
        ensure!(
            child.wait().await?.success(),
            "Archive inspection failed; check the archive password and volume files"
        );
        Ok::<_, anyhow::Error>(bytes)
    };
    let output = tokio::time::timeout(Duration::from_secs(120), inspect)
        .await
        .context("Archive inspection timed out")??;
    let entries = listing(std::str::from_utf8(&output)?, maximum)?;
    let unpacked_bytes = entries.iter().map(|entry| entry.size).sum();
    tokio::fs::create_dir_all(destination).await?;
    for entry in entries {
        let output_path = destination.join(&entry.path);
        tokio::fs::create_dir_all(output_path.parent().unwrap()).await?;
        let mut file = tokio::fs::OpenOptions::new()
            .write(true)
            .create_new(true)
            .open(&output_path)
            .await?;
        let mut child = command(tool)
            .args(["x", "-so", "-spd", "-y", "-sccUTF-8", &password, "--"])
            .arg(archive)
            .arg(&entry.path)
            .stdout(Stdio::piped())
            .spawn()
            .context("Archive tool could not start")?;
        let mut stdout = child.stdout.take().unwrap();
        let mut stderr = child.stderr.take().unwrap();
        let process = async {
            let copy = async {
                let mut bytes = 0u64;
                let mut unflushed = 0u64;
                let mut buffer = vec![0u8; 64 * 1024];
                loop {
                    let read = stdout.read(&mut buffer).await?;
                    if read == 0 {
                        break;
                    }
                    bytes += read as u64;
                    ensure!(bytes <= entry.size, "Archive entry exceeds declared size");
                    file.write_all(&buffer[..read]).await?;
                    unflushed += read as u64;
                    if unflushed >= crate::WRITE_FLUSH_BYTES {
                        file.sync_data().await?;
                        unflushed = 0;
                    }
                }
                ensure!(bytes == entry.size, "Archive entry is truncated");
                file.sync_all().await?;
                Ok::<_, anyhow::Error>(())
            };
            let drain = async {
                let mut buffer = [0u8; 4096];
                while stderr.read(&mut buffer).await? != 0 {}
                Ok::<_, std::io::Error>(())
            };
            tokio::try_join!(copy, async { drain.await.map_err(anyhow::Error::from) })?;
            ensure!(
                child.wait().await?.success(),
                "Archive verification failed; check the password or repair data"
            );
            Ok::<_, anyhow::Error>(())
        };
        tokio::time::timeout(Duration::from_secs(3600), process)
            .await
            .context("Archive extraction timed out")??;
    }
    Ok(unpacked_bytes)
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn archive_paths_links_duplicates_and_bombs_are_rejected() {
        for path in [
            "../outside",
            "/absolute",
            "C:\\outside",
            "safe/../../outside",
            "safe\\..\\outside",
            "CON",
            "a:stream",
        ] {
            assert!(relative_path(path).is_err());
        }
        assert!(relative_path("Season 1/Episode.mkv").is_ok());
        assert!(listing("Path = a\nSize = 1000\n", 100).is_err());
        assert!(listing("Path = a\nSize = 10\nSymbolic Link = /secret\n", 100).is_err());
        assert!(listing("Path = a\nSize = 10\nHard Link = target\n", 100).is_err());
        assert!(listing("Path = a\nSize = 10\nCopy Link = target\n", 100).is_err());
        assert!(
            listing(
                "Path = a\nSize = 10\nSymbolic Link = \nHard Link = \nCopy Link = \n",
                100
            )
            .is_ok()
        );
        assert!(listing("Path = a\nSize = 10\n\nPath = A\nSize = 10\n", 100).is_err());
    }
}
