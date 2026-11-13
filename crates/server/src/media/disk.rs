use anyhow::{Result, ensure};
use std::path::{Path, PathBuf};

#[derive(Clone, Copy)]
pub(crate) struct Usage {
    pub available: u64,
    pub total: u64,
}

pub(crate) struct Volume {
    pub id: String,
    pub mount: PathBuf,
    pub usage: Usage,
}

pub(crate) async fn available(path: &Path) -> Result<u64> {
    Ok(usage(path).await?.available)
}

pub(crate) fn available_now(path: &Path) -> Result<u64> {
    Ok(space(path)?.available)
}

pub(crate) async fn usage(path: &Path) -> Result<Usage> {
    let path = path.to_owned();
    tokio::task::spawn_blocking(move || space(&path)).await?
}

pub(crate) async fn volume(path: &Path) -> Result<Volume> {
    let path = path.to_owned();
    tokio::task::spawn_blocking(move || {
        let (id, mount) = mount_point(&path)?;
        Ok(Volume {
            id,
            mount,
            usage: space(&path)?,
        })
    })
    .await?
}

#[cfg(unix)]
fn mount_point(path: &Path) -> Result<(String, PathBuf)> {
    use std::os::unix::fs::MetadataExt;
    let device = std::fs::metadata(path)?.dev();
    let mut mount = path.to_owned();
    for ancestor in path.ancestors().skip(1) {
        match std::fs::metadata(ancestor) {
            Ok(metadata) if metadata.dev() == device => mount = ancestor.to_owned(),
            _ => break,
        }
    }
    Ok((device.to_string(), mount))
}

#[cfg(windows)]
fn mount_point(path: &Path) -> Result<(String, PathBuf)> {
    use std::os::windows::ffi::{OsStrExt, OsStringExt};
    let wide: Vec<u16> = path.as_os_str().encode_wide().chain(Some(0)).collect();
    let mut buffer = vec![0u16; 1024];
    ensure!(
        unsafe {
            windows_sys::Win32::Storage::FileSystem::GetVolumePathNameW(
                wide.as_ptr(),
                buffer.as_mut_ptr(),
                buffer.len() as u32,
            )
        } != 0,
        "Volume unavailable"
    );
    let length = buffer
        .iter()
        .position(|unit| *unit == 0)
        .unwrap_or(buffer.len());
    let mount = PathBuf::from(std::ffi::OsString::from_wide(&buffer[..length]));
    Ok((mount.to_string_lossy().to_lowercase(), mount))
}

#[cfg(unix)]
fn space(path: &Path) -> Result<Usage> {
    use std::os::unix::ffi::OsStrExt;
    let path = std::ffi::CString::new(path.as_os_str().as_bytes())?;
    let mut stat = std::mem::MaybeUninit::<libc::statvfs>::uninit();
    ensure!(
        unsafe { libc::statvfs(path.as_ptr(), stat.as_mut_ptr()) } == 0,
        "Free space unavailable"
    );
    let stat = unsafe { stat.assume_init() };
    Ok(Usage {
        available: stat.f_bavail.saturating_mul(stat.f_frsize),
        total: stat.f_blocks.saturating_mul(stat.f_frsize),
    })
}

#[cfg(windows)]
fn space(path: &Path) -> Result<Usage> {
    use std::os::windows::ffi::OsStrExt;
    let path: Vec<u16> = path.as_os_str().encode_wide().chain(Some(0)).collect();
    let mut available = 0;
    let mut total = 0;
    ensure!(
        unsafe {
            windows_sys::Win32::Storage::FileSystem::GetDiskFreeSpaceExW(
                path.as_ptr(),
                &mut available,
                &mut total,
                std::ptr::null_mut(),
            )
        } != 0,
        "Free space unavailable"
    );
    Ok(Usage { available, total })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[tokio::test]
    async fn folders_on_one_filesystem_share_a_volume_mounted_above_them() {
        let root = tempfile::tempdir().unwrap();
        let first = root.path().join("first");
        let second = root.path().join("second").join("nested");
        std::fs::create_dir_all(&first).unwrap();
        std::fs::create_dir_all(&second).unwrap();
        let (first, second) = (
            volume(&first).await.unwrap(),
            volume(&second).await.unwrap(),
        );
        assert_eq!(first.id, second.id);
        assert_eq!(first.mount, second.mount);
        assert!(root.path().starts_with(&first.mount) || first.mount.starts_with(root.path()));
        assert!(first.usage.total >= first.usage.available && first.usage.total > 0);
    }
}
