use crate::{AppState, security};
use anyhow::{Context, Result, ensure};
use sha2::{Digest, Sha256};
use std::{
    path::{Path, PathBuf},
    time::Duration,
};
use tokio::io::AsyncReadExt;

pub(crate) struct EncoderIdentity {
    path: PathBuf,
    revision: String,
    signature: String,
}

pub(super) async fn profile(state: &AppState, mode: &str) -> Result<String> {
    let encoder = (mode == "video-transcode").then(|| {
        state
            .config
            .encoder
            .as_deref()
            .unwrap_or(crate::hardware::SOFTWARE_ENCODER)
    });
    Ok(security::digest(
        &serde_json::json!([signature(state).await?, encoder]).to_string(),
    ))
}

fn executable(configured: &str) -> Result<PathBuf> {
    let path = Path::new(configured);
    if path.components().count() > 1 || path.is_absolute() {
        return Ok(std::fs::canonicalize(path)?);
    }
    let executable = if cfg!(windows) && path.extension().is_none() {
        format!("{configured}.exe")
    } else {
        configured.to_owned()
    };
    for directory in
        std::env::split_paths(&std::env::var_os("PATH").context("Encoder search path unavailable")?)
    {
        let candidate = directory.join(&executable);
        if candidate.is_file() {
            return Ok(std::fs::canonicalize(candidate)?);
        }
    }
    anyhow::bail!("Encoder unavailable")
}

pub(super) async fn signature(state: &AppState) -> Result<String> {
    let identity = state
        .encoder_identity
        .get_or_try_init(|| async {
            let path = executable(&state.config.ffmpeg)?;
            let (mut file, initial) = crate::media::file_revision::open(&path).await?;
            let mut hash = Sha256::new();
            let mut buffer = vec![0; 128 * 1024];
            loop {
                let read = file.read(&mut buffer).await?;
                if read == 0 {
                    break;
                }
                hash.update(&buffer[..read]);
            }
            ensure!(
                crate::media::file_revision::from_file(&file).await? == initial,
                "Encoder changed during verification"
            );
            let mut child = tokio::process::Command::new(&path)
                .arg("-version")
                .kill_on_drop(true)
                .stdout(std::process::Stdio::piped())
                .stderr(std::process::Stdio::null())
                .spawn()?;
            let stdout = child.stdout.take().context("Encoder version unavailable")?;
            let bytes = tokio::time::timeout(Duration::from_secs(30), async {
                let mut bytes = Vec::new();
                stdout.take(64 * 1024 + 1).read_to_end(&mut bytes).await?;
                ensure!(
                    bytes.len() <= 64 * 1024 && child.wait().await?.success(),
                    "Encoder version unavailable"
                );
                Ok::<_, anyhow::Error>(bytes)
            })
            .await??;
            hash.update(bytes);
            hash.update(security::digest(concat!(
                include_str!("generation.rs"),
                include_str!("../subtitles.rs"),
                include_str!("../planner.rs"),
                include_str!("../../hardware.rs"),
                include_str!("../../media/subtitles/webvtt.rs"),
                include_str!("../../media/file_revision.rs"),
                include_str!("../../media/input.rs")
            )));
            ensure!(
                crate::media::file_revision::capture(&path).await? == initial,
                "Encoder changed during verification"
            );
            Ok::<_, anyhow::Error>(EncoderIdentity {
                path,
                revision: initial.revision,
                signature: hex::encode(hash.finalize()),
            })
        })
        .await?;
    ensure!(
        executable(&state.config.ffmpeg)? == identity.path
            && crate::media::file_revision::capture(&identity.path)
                .await?
                .revision
                == identity.revision,
        "Encoder changed; restart the API and workers together"
    );
    Ok(identity.signature.clone())
}
