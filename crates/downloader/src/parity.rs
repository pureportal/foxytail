use anyhow::{Context, Result, ensure};
use std::{
    collections::{HashMap, HashSet},
    ffi::OsStr,
    path::{Path, PathBuf},
    process::Stdio,
    time::Duration,
};
use tokio::{
    fs::File,
    io::{AsyncReadExt, AsyncSeekExt},
    process::Command,
};

struct Inspection {
    sets: HashSet<[u8; 16]>,
    names: Vec<([u8; 16], PathBuf)>,
    lengths: HashMap<[u8; 16], u64>,
    recoverable: HashSet<[u8; 16]>,
}

pub struct Recovery {
    pub available: bool,
    pub files: HashMap<PathBuf, u64>,
}

impl Recovery {
    pub async fn restored(&self, directory: &Path, name: &str, size: Option<u64>) -> Result<bool> {
        if !self.available {
            return Ok(false);
        }
        for (path, bytes) in &self.files {
            let matches = path.file_name() == Some(OsStr::new(name)) || size == Some(*bytes);
            if matches && tokio::fs::try_exists(directory.join(path)).await? {
                return Ok(true);
            }
        }
        Ok(false)
    }
}

async fn inspect(path: &Path, maximum: u64) -> Result<Inspection> {
    let mut input = File::open(path).await?;
    let length = input.metadata().await?.len();
    let mut offset = 0u64;
    let mut sets = HashSet::new();
    let mut lengths = HashMap::new();
    let mut names = Vec::new();
    let mut recoverable = HashSet::new();
    while offset < length {
        let mut header = [0u8; 64];
        input.read_exact(&mut header).await?;
        ensure!(&header[..8] == b"PAR2\0PKT", "Invalid PAR2 packet");
        let size = u64::from_le_bytes(header[8..16].try_into().unwrap());
        ensure!(
            size >= 64 && size.is_multiple_of(4) && size <= length - offset,
            "Invalid PAR2 packet size"
        );
        sets.insert(header[32..48].try_into().unwrap());
        let kind = &header[48..64];
        if kind == b"PAR 2.0\0FileDesc" || kind == b"PAR 2.0\0UniFileN" {
            ensure!(size <= 8192, "PAR2 filename packet exceeds limit");
            let mut body = vec![0u8; (size - 64) as usize];
            input.read_exact(&mut body).await?;
            let name = if kind == b"PAR 2.0\0FileDesc" {
                ensure!(body.len() > 56, "Invalid PAR2 file description");
                let bytes = u64::from_le_bytes(body[48..56].try_into().unwrap());
                ensure!(bytes <= maximum, "PAR2 recovery file exceeds size limit");
                lengths.insert(body[..16].try_into().unwrap(), bytes);
                std::str::from_utf8(&body[56..])?
                    .trim_end_matches('\0')
                    .to_owned()
            } else {
                ensure!(
                    body.len() > 16 && body.len().is_multiple_of(2),
                    "Invalid PAR2 Unicode filename"
                );
                let words: Vec<u16> = body[16..]
                    .as_chunks::<2>()
                    .0
                    .iter()
                    .map(|word| u16::from_le_bytes(*word))
                    .collect();
                String::from_utf16(&words)?
                    .trim_end_matches('\0')
                    .to_owned()
            };
            names.push((
                body[..16].try_into().unwrap(),
                crate::postprocess::relative_path(&name)?,
            ));
        } else if kind == b"PAR 2.0\0Main\0\0\0\0" {
            ensure!(size <= 2 * 1024 * 1024, "PAR2 recovery list exceeds limit");
            let mut body = vec![0u8; (size - 64) as usize];
            input.read_exact(&mut body).await?;
            ensure!(body.len() >= 12, "Invalid PAR2 main packet");
            let count = u32::from_le_bytes(body[8..12].try_into().unwrap()) as usize;
            ensure!(
                count <= 100_000 && body.len() >= 12 + count * 16,
                "Invalid PAR2 recovery list"
            );
            for id in body[12..12 + count * 16].as_chunks::<16>().0 {
                recoverable.insert(*id);
            }
        }
        offset += size;
        input.seek(std::io::SeekFrom::Start(offset)).await?;
    }
    ensure!(
        lengths
            .values()
            .try_fold(0u64, |total, size| total.checked_add(*size))
            .is_some_and(|total| total <= maximum),
        "PAR2 recovery set exceeds size limit"
    );
    Ok(Inspection {
        sets,
        names,
        lengths,
        recoverable,
    })
}

pub async fn repair(directory: &Path, tool: &str, maximum: u64) -> Result<Recovery> {
    let mut entries = tokio::fs::read_dir(directory).await?;
    let mut candidates = Vec::<PathBuf>::new();
    let mut sets = HashMap::new();
    let mut names = Vec::new();
    let mut lengths = HashMap::new();
    let mut recoverable = HashSet::new();
    while let Some(entry) = entries.next_entry().await? {
        if !entry.file_type().await?.is_file() {
            continue;
        }
        let path = entry.path();
        let mut input = File::open(&path).await?;
        let mut magic = [0u8; 8];
        let length = input.metadata().await?.len();
        if length >= 8 {
            input.read_exact(&mut magic).await?;
        }
        if &magic == b"PAR2\0PKT" {
            let filename = entry.file_name();
            let filename = filename.to_string_lossy();
            if filename.starts_with(".file-") && filename.ends_with(".partial") {
                continue;
            }
            let inspected = inspect(&path, maximum).await?;
            names.extend(inspected.names);
            lengths.extend(inspected.lengths);
            recoverable.extend(inspected.recoverable);
            for id in inspected.sets {
                sets.entry(id).or_insert_with(|| path.clone());
            }
        }
        candidates.push(path);
    }
    for (_, name) in &names {
        if let Some(parent) = name.parent() {
            tokio::fs::create_dir_all(directory.join(parent)).await?;
        }
    }
    for archive in sets.values() {
        let mut command = Command::new(tool);
        command
            .kill_on_drop(true)
            .current_dir(directory)
            .args(["r", "-q", "-m256", "-t2", "-T1"])
            .arg(format!("-B{}", directory.display()))
            .arg("--")
            .arg(archive)
            .args(&candidates)
            .stdin(Stdio::null())
            .stdout(Stdio::null())
            .stderr(Stdio::null());
        #[cfg(windows)]
        command.creation_flags(0x08000000);
        let status = tokio::time::timeout(Duration::from_secs(3600), command.status())
            .await
            .context("PAR2 repair timed out")??;
        ensure!(
            status.success(),
            "PAR2 verification/repair failed; recovery data may be insufficient"
        );
    }
    Ok(Recovery {
        available: !sets.is_empty(),
        files: names
            .into_iter()
            .filter(|(id, _)| recoverable.contains(id))
            .filter_map(|(id, name)| lengths.get(&id).map(|bytes| (name, *bytes)))
            .collect(),
    })
}
