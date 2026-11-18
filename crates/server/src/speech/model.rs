use crate::AppState;
use anyhow::{Context, Result, bail, ensure};
use sha2::{Digest, Sha256};
use std::{
    path::{Path, PathBuf},
    time::Duration,
};
use tokio::{io::AsyncWriteExt, sync::watch};

const NAME: &str = "parakeet-tdt-0.6b-v3-int8";
const SOURCE: &str = "https://huggingface.co/csukuangfj/sherpa-onnx-nemo-parakeet-tdt-0.6b-v3-int8/resolve/ed5d745623472f97cfc2e6c2916ee248798fc5a8";
const DOWNLOAD: &str = "download";

pub(super) struct ModelFile {
    pub name: &'static str,
    size: u64,
    sha256: &'static str,
}

pub(super) const ENCODER: &str = "encoder.int8.onnx";
pub(super) const DECODER: &str = "decoder.int8.onnx";
pub(super) const JOINER: &str = "joiner.int8.onnx";
pub(super) const TOKENS: &str = "tokens.txt";

const FILES: [ModelFile; 4] = [
    ModelFile {
        name: TOKENS,
        size: 93_939,
        sha256: "d58544679ea4bc6ac563d1f545eb7d474bd6cfa467f0a6e2c1dc1c7d37e3c35d",
    },
    ModelFile {
        name: DECODER,
        size: 11_845_274,
        sha256: "0222a86147299d4dee90edf95b6d13827edb42ad8b7c9cf0b2582f030937c0b5",
    },
    ModelFile {
        name: JOINER,
        size: 6_355_277,
        sha256: "cbd02f3696e9944970111fb439d9c3fd365a80374565f13f2b9c7007d253fc98",
    },
    ModelFile {
        name: ENCODER,
        size: 652_282_294,
        sha256: "1afbe69c1ffdabee94755f42e4daf1d93549131a3da11356bda84fcef0f2c479",
    },
];

pub(super) const DOWNLOAD_SIZE: u64 =
    FILES[0].size + FILES[1].size + FILES[2].size + FILES[3].size;

fn root(state: &AppState) -> PathBuf {
    state.config.data_root.join("speech")
}

pub(super) fn directory(state: &AppState) -> PathBuf {
    root(state).join(NAME)
}

pub(super) fn installed(state: &AppState) -> bool {
    let directory = directory(state);
    FILES.iter().all(|file| {
        std::fs::metadata(directory.join(file.name))
            .is_ok_and(|metadata| metadata.is_file() && metadata.len() == file.size)
    })
}

pub(super) async fn install(state: &AppState, progress: &watch::Sender<f64>) -> Result<()> {
    let root = root(state);
    let staging = root.join(DOWNLOAD);
    if tokio::fs::try_exists(&staging).await? {
        tokio::fs::remove_dir_all(&staging).await?;
    }
    tokio::fs::create_dir_all(&staging).await?;
    let client = reqwest::Client::builder()
        .https_only(true)
        .connect_timeout(Duration::from_secs(30))
        .timeout(Duration::from_secs(3600))
        .user_agent("Foxytail")
        .build()?;
    let mut received = 0;
    for file in &FILES {
        download(&client, file, &staging, &mut received, progress).await?;
    }
    let target = directory(state);
    if tokio::fs::try_exists(&target).await? {
        tokio::fs::remove_dir_all(&target).await?;
    }
    tokio::fs::rename(&staging, &target).await?;
    remove_others(&root).await
}

async fn download(
    client: &reqwest::Client,
    file: &ModelFile,
    directory: &Path,
    received: &mut u64,
    progress: &watch::Sender<f64>,
) -> Result<()> {
    let mut response = client
        .get(format!("{SOURCE}/{}", file.name))
        .send()
        .await?
        .error_for_status()?;
    ensure!(
        response
            .content_length()
            .is_none_or(|length| length == file.size),
        "Unexpected size for {}",
        file.name
    );
    let path = directory.join(file.name);
    let mut output = tokio::fs::File::create(&path).await?;
    let mut hash = Sha256::new();
    let mut size = 0u64;
    while let Some(chunk) = response.chunk().await? {
        size += chunk.len() as u64;
        ensure!(size <= file.size, "{} is larger than expected", file.name);
        hash.update(&chunk);
        output.write_all(&chunk).await?;
        *received += chunk.len() as u64;
        progress.send_replace((*received as f64 / DOWNLOAD_SIZE as f64).min(1.0));
    }
    output.sync_all().await?;
    if size != file.size || hex::encode(hash.finalize()) != file.sha256 {
        bail!("{} failed the integrity check", file.name);
    }
    Ok(())
}

async fn remove_others(root: &Path) -> Result<()> {
    let mut entries = tokio::fs::read_dir(root).await?;
    while let Some(entry) = entries.next_entry().await? {
        if entry.file_name() != NAME && entry.file_type().await?.is_dir() {
            tokio::fs::remove_dir_all(entry.path()).await?;
        }
    }
    Ok(())
}

pub(super) async fn remove(state: &AppState) -> Result<()> {
    let root = root(state);
    if tokio::fs::try_exists(&root).await? {
        tokio::fs::remove_dir_all(&root)
            .await
            .context("Speech model could not be removed")?;
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn every_model_file_is_pinned_to_a_sha256_digest() {
        assert!(SOURCE.starts_with("https://huggingface.co/"));
        for file in &FILES {
            assert_eq!(hex::decode(file.sha256).unwrap().len(), 32);
            assert!(file.size > 0);
        }
        assert_eq!(DOWNLOAD_SIZE, 670_576_784);
    }
}
