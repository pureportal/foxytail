use super::{
    Provider,
    cli::{self, Package, Tool},
};
use crate::AppState;
use anyhow::{Context, Result, bail, ensure};
use base64::Engine;
use sha2::{Digest, Sha512};
use std::{
    path::{Path, PathBuf},
    time::Duration,
};
use tokio::{io::AsyncWriteExt, sync::watch};

const DOWNLOAD_LIMIT: u64 = 1024 * 1024 * 1024;

fn directory(state: &AppState, provider: Provider, package: &Package) -> PathBuf {
    cli::root(state)
        .join("tools")
        .join(provider.key())
        .join(package.version)
}

fn executable_name(package: &Package) -> &str {
    package.entry.rsplit('/').next().unwrap_or(package.entry)
}

pub(super) fn installed(state: &AppState, provider: Provider, tool: &dyn Tool) -> Option<PathBuf> {
    let package = tool.package()?;
    let path = directory(state, provider, package).join(executable_name(package));
    path.is_file().then_some(path)
}

pub(super) async fn install(
    state: &AppState,
    provider: Provider,
    tool: &dyn Tool,
    progress: Option<&watch::Sender<f64>>,
) -> Result<PathBuf> {
    let package = tool
        .package()
        .context("Provider unavailable on this platform")?;
    if let Some(path) = installed(state, provider, tool) {
        return Ok(path);
    }
    let directory = directory(state, provider, package);
    tokio::fs::create_dir_all(&directory).await?;
    let archive = directory.join("package.tgz");
    download(package, &archive, progress).await?;
    let target = directory.join(executable_name(package));
    let (source, entry, destination) = (archive.clone(), package.entry, target.clone());
    tokio::task::spawn_blocking(move || extract(&source, entry, &destination)).await??;
    tokio::fs::remove_file(&archive).await?;
    remove_other_versions(
        directory.parent().context("Tool directory unavailable")?,
        package,
    )
    .await?;
    Ok(target)
}

async fn download(
    package: &Package,
    path: &Path,
    progress: Option<&watch::Sender<f64>>,
) -> Result<()> {
    let expected = base64::engine::general_purpose::STANDARD.decode(
        package
            .integrity
            .strip_prefix("sha512-")
            .context("Unsupported package integrity")?,
    )?;
    let client = reqwest::Client::builder()
        .https_only(true)
        .connect_timeout(Duration::from_secs(30))
        .timeout(Duration::from_secs(1800))
        .user_agent("Foxytail")
        .build()?;
    let mut response = client
        .get(package.tarball)
        .send()
        .await?
        .error_for_status()?;
    ensure!(
        response
            .content_length()
            .is_none_or(|length| length <= DOWNLOAD_LIMIT),
        "Package too large"
    );
    let partial = path.with_extension("partial");
    let mut file = tokio::fs::File::create(&partial).await?;
    let mut hash = Sha512::new();
    let total = response.content_length().filter(|length| *length > 0);
    let mut size = 0u64;
    while let Some(chunk) = response.chunk().await? {
        size += chunk.len() as u64;
        ensure!(size <= DOWNLOAD_LIMIT, "Package too large");
        if let (Some(progress), Some(total)) = (progress, total) {
            progress.send_replace((size as f64 / total as f64).min(1.0));
        }
        hash.update(&chunk);
        file.write_all(&chunk).await?;
    }
    file.sync_all().await?;
    drop(file);
    if hash.finalize().as_slice() != expected.as_slice() {
        tokio::fs::remove_file(&partial).await?;
        bail!("Package integrity check failed");
    }
    tokio::fs::rename(&partial, path).await?;
    Ok(())
}

fn extract(archive: &Path, entry: &str, target: &Path) -> Result<()> {
    let mut archive =
        tar::Archive::new(flate2::read::GzDecoder::new(std::fs::File::open(archive)?));
    for item in archive.entries()? {
        let mut item = item?;
        if item.header().entry_type().is_file() && item.path_bytes().as_ref() == entry.as_bytes() {
            let partial = target.with_extension("partial");
            let mut output = std::fs::File::create(&partial)?;
            std::io::copy(&mut item, &mut output)?;
            output.sync_all()?;
            drop(output);
            #[cfg(unix)]
            std::fs::set_permissions(
                &partial,
                std::os::unix::fs::PermissionsExt::from_mode(0o755),
            )?;
            std::fs::rename(&partial, target)?;
            return Ok(());
        }
    }
    bail!("Executable missing from package")
}

async fn remove_other_versions(directory: &Path, package: &Package) -> Result<()> {
    let mut entries = tokio::fs::read_dir(directory).await?;
    while let Some(entry) = entries.next_entry().await? {
        if entry.file_name() != package.version && entry.file_type().await?.is_dir() {
            tokio::fs::remove_dir_all(entry.path()).await?;
        }
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_the_listed_executable_is_extracted() {
        let directory = tempfile::tempdir().unwrap();
        let archive = directory.path().join("package.tgz");
        let mut builder = tar::Builder::new(flate2::write::GzEncoder::new(
            std::fs::File::create(&archive).unwrap(),
            flate2::Compression::fast(),
        ));
        for (path, contents) in [("package/README.md", "readme"), ("package/tool", "binary")] {
            let mut header = tar::Header::new_gnu();
            header.set_size(contents.len() as u64);
            header.set_mode(0o755);
            header.set_cksum();
            builder
                .append_data(&mut header, path, contents.as_bytes())
                .unwrap();
        }
        builder.into_inner().unwrap().finish().unwrap();
        let target = directory.path().join("tool");
        extract(&archive, "package/tool", &target).unwrap();
        assert_eq!(std::fs::read_to_string(&target).unwrap(), "binary");
        assert!(
            extract(
                &archive,
                "package/missing",
                &directory.path().join("missing")
            )
            .is_err()
        );
        assert!(!directory.path().join("README.md").exists());
    }

    #[test]
    fn every_supported_platform_pins_a_sha512_package() {
        for provider in Provider::ALL {
            if let Some(tool) = provider.tool()
                && let Some(package) = tool.package()
            {
                assert!(package.tarball.starts_with("https://registry.npmjs.org/"));
                let digest = base64::engine::general_purpose::STANDARD
                    .decode(package.integrity.strip_prefix("sha512-").unwrap())
                    .unwrap();
                assert_eq!(digest.len(), 64);
            }
        }
    }
}
