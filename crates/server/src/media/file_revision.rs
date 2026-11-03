use sha2::{Digest, Sha256};
use std::{io, path::Path, time::SystemTime};
use tokio::fs::File;

#[derive(Debug, PartialEq, Eq)]
pub(crate) struct Snapshot {
    pub size: i64,
    pub revision: String,
    pub modified: SystemTime,
}

pub(crate) async fn open(path: &Path) -> io::Result<(File, Snapshot)> {
    let mut options = tokio::fs::OpenOptions::new();
    options.read(true);
    #[cfg(unix)]
    options.custom_flags(libc::O_NOFOLLOW | libc::O_NONBLOCK);
    #[cfg(windows)]
    options
        .custom_flags(windows_sys::Win32::Storage::FileSystem::FILE_FLAG_OPEN_REPARSE_POINT)
        .share_mode(
            windows_sys::Win32::Storage::FileSystem::FILE_SHARE_READ
                | windows_sys::Win32::Storage::FileSystem::FILE_SHARE_DELETE,
        );
    let file = options.open(path).await?;
    let snapshot = from_file(&file).await?;
    Ok((file, snapshot))
}

pub(crate) async fn from_file(file: &File) -> io::Result<Snapshot> {
    #[cfg(target_os = "linux")]
    let metadata = settled_metadata(|| file.metadata()).await?;
    #[cfg(not(target_os = "linux"))]
    let metadata = file.metadata().await?;
    #[cfg(unix)]
    let revision = revision(&metadata)?;
    #[cfg(windows)]
    let revision = revision(file, &metadata)?;
    Ok(Snapshot {
        size: i64::try_from(metadata.len()).map_err(io::Error::other)?,
        revision,
        modified: metadata.modified()?,
    })
}

pub(crate) async fn capture(path: &Path) -> io::Result<Snapshot> {
    #[cfg(unix)]
    {
        #[cfg(target_os = "linux")]
        let metadata = settled_metadata(|| tokio::fs::symlink_metadata(path)).await?;
        #[cfg(not(target_os = "linux"))]
        let metadata = tokio::fs::symlink_metadata(path).await?;
        Ok(Snapshot {
            size: i64::try_from(metadata.len()).map_err(io::Error::other)?,
            revision: revision(&metadata)?,
            modified: metadata.modified()?,
        })
    }
    #[cfg(windows)]
    {
        Ok(open(path).await?.1)
    }
}

#[cfg(target_os = "linux")]
fn coarse_time() -> io::Result<(i64, i64)> {
    let mut time = libc::timespec {
        tv_sec: 0,
        tv_nsec: 0,
    };
    if unsafe { libc::clock_gettime(libc::CLOCK_REALTIME_COARSE, &mut time) } != 0 {
        return Err(io::Error::last_os_error());
    }
    Ok((time.tv_sec, time.tv_nsec))
}

#[cfg(target_os = "linux")]
async fn settled_metadata<F, Fut>(mut read: F) -> io::Result<std::fs::Metadata>
where
    F: FnMut() -> Fut + Send,
    Fut: std::future::Future<Output = io::Result<std::fs::Metadata>> + Send,
{
    use std::{os::unix::fs::MetadataExt, time::Duration};
    let deadline = tokio::time::Instant::now() + Duration::from_millis(250);
    loop {
        let before = coarse_time()?;
        let metadata = read().await?;
        if !metadata.is_file() || (metadata.ctime(), metadata.ctime_nsec()) < before {
            return Ok(metadata);
        }
        if tokio::time::Instant::now() >= deadline {
            return Err(io::Error::new(
                io::ErrorKind::WouldBlock,
                "File change timestamp has not settled",
            ));
        }
        tokio::time::sleep(Duration::from_millis(1)).await;
    }
}

#[cfg(unix)]
fn revision(metadata: &std::fs::Metadata) -> io::Result<String> {
    use std::os::unix::fs::MetadataExt;
    if !metadata.is_file() {
        return Err(io::Error::new(
            io::ErrorKind::InvalidInput,
            "Regular file required",
        ));
    }
    let mut hash = Sha256::new();
    hash.update(b"foxytail.file.unix");
    hash.update(metadata.dev().to_le_bytes());
    hash.update(metadata.ino().to_le_bytes());
    hash.update(metadata.len().to_le_bytes());
    hash.update(metadata.mtime().to_le_bytes());
    hash.update(metadata.mtime_nsec().to_le_bytes());
    hash.update(metadata.ctime().to_le_bytes());
    hash.update(metadata.ctime_nsec().to_le_bytes());
    Ok(hex::encode(hash.finalize()))
}

#[cfg(windows)]
fn revision(file: &File, metadata: &std::fs::Metadata) -> io::Result<String> {
    use std::os::windows::io::AsRawHandle;
    use windows_sys::Win32::Storage::FileSystem::{
        BY_HANDLE_FILE_INFORMATION, FILE_BASIC_INFO, FileBasicInfo, GetFileInformationByHandle,
        GetFileInformationByHandleEx,
    };
    if !metadata.is_file() || metadata.file_type().is_symlink() {
        return Err(io::Error::new(
            io::ErrorKind::InvalidInput,
            "Regular file required",
        ));
    }
    let mut basic = FILE_BASIC_INFO::default();
    let mut identity = BY_HANDLE_FILE_INFORMATION::default();
    let basic_result = unsafe {
        GetFileInformationByHandleEx(
            file.as_raw_handle(),
            FileBasicInfo,
            (&mut basic as *mut FILE_BASIC_INFO).cast(),
            std::mem::size_of::<FILE_BASIC_INFO>() as u32,
        )
    };
    if basic_result == 0 {
        return Err(io::Error::last_os_error());
    }
    let identity_result =
        unsafe { GetFileInformationByHandle(file.as_raw_handle(), &mut identity) };
    if identity_result == 0 {
        return Err(io::Error::last_os_error());
    }
    let mut hash = Sha256::new();
    hash.update(b"foxytail.file.windows");
    hash.update(identity.dwVolumeSerialNumber.to_le_bytes());
    hash.update(identity.nFileIndexHigh.to_le_bytes());
    hash.update(identity.nFileIndexLow.to_le_bytes());
    hash.update(metadata.len().to_le_bytes());
    hash.update(basic.LastWriteTime.to_le_bytes());
    hash.update(basic.ChangeTime.to_le_bytes());
    Ok(hex::encode(hash.finalize()))
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::fs::FileTimes;

    #[tokio::test]
    async fn revisions_detect_same_size_writes_restored_times_and_replacements() {
        let root = tempfile::tempdir().unwrap();
        let path = root.path().join("source.bin");
        std::fs::write(&path, b"first").unwrap();
        let initial = capture(&path).await.unwrap();
        assert_eq!(initial, capture(&path).await.unwrap());
        std::fs::write(&path, b"other").unwrap();
        std::fs::OpenOptions::new()
            .write(true)
            .open(&path)
            .unwrap()
            .set_times(FileTimes::new().set_modified(initial.modified))
            .unwrap();
        let changed = capture(&path).await.unwrap();
        assert_eq!(changed.size, initial.size);
        assert_eq!(changed.modified, initial.modified);
        assert_ne!(changed.revision, initial.revision);
        let replacement = root.path().join("replacement.bin");
        std::fs::write(&replacement, b"other").unwrap();
        std::fs::File::options()
            .write(true)
            .open(&replacement)
            .unwrap()
            .set_times(FileTimes::new().set_modified(initial.modified))
            .unwrap();
        std::fs::remove_file(&path).unwrap();
        std::fs::rename(replacement, &path).unwrap();
        let replaced = capture(&path).await.unwrap();
        assert_eq!(replaced.size, changed.size);
        assert_eq!(replaced.modified, changed.modified);
        assert_ne!(replaced.revision, changed.revision);
        let (file, opened) = open(&path).await.unwrap();
        assert_eq!(opened, replaced);
        assert_eq!(from_file(&file).await.unwrap(), replaced);
        assert!(capture(root.path()).await.is_err());
    }

    #[cfg(unix)]
    #[tokio::test]
    async fn captures_and_open_handles_reject_symbolic_links() {
        let root = tempfile::tempdir().unwrap();
        let path = root.path().join("source.bin");
        let link = root.path().join("link.bin");
        std::fs::write(&path, b"first").unwrap();
        std::os::unix::fs::symlink(&path, &link).unwrap();
        assert!(capture(&link).await.is_err());
        assert!(open(&link).await.is_err());
    }

    #[cfg(target_os = "linux")]
    #[tokio::test]
    async fn fresh_snapshots_separate_rapid_restored_timestamp_edits() {
        let root = tempfile::tempdir().unwrap();
        let path = root.path().join("source.bin");
        std::fs::write(&path, b"first").unwrap();
        let (file, mut previous) = open(&path).await.unwrap();
        for iteration in 0..64 {
            let bytes = if iteration % 2 == 0 {
                b"other"
            } else {
                b"first"
            };
            std::fs::write(&path, bytes).unwrap();
            std::fs::OpenOptions::new()
                .write(true)
                .open(&path)
                .unwrap()
                .set_times(FileTimes::new().set_modified(previous.modified))
                .unwrap();
            let current = from_file(&file).await.unwrap();
            assert_ne!(current.revision, previous.revision);
            assert_eq!(current.modified, previous.modified);
            assert_eq!(capture(&path).await.unwrap(), current);
            previous = current;
        }
    }
}
