use super::source::{INPUT_LIMIT, Input, Source, dimensions, image_header};
use crate::{AppState, media::file_revision};
use anyhow::{Context, Result, ensure};
use std::{path::Path, process::Stdio, time::Duration};
use tokio::io::{AsyncRead, AsyncReadExt, AsyncWriteExt, BufReader};

pub(super) const OUTPUT_LIMIT: u64 = 2 * 1024 * 1024;

#[derive(Clone, Copy)]
struct Bounds {
    width: u32,
    height: u32,
    fill: bool,
}

const POSTER: Bounds = Bounds {
    width: 512,
    height: 768,
    fill: false,
};
const BACKDROP: Bounds = Bounds {
    width: 1920,
    height: 1080,
    fill: false,
};
const AVATAR: Bounds = Bounds {
    width: 256,
    height: 256,
    fill: true,
};

pub(super) struct Rendered {
    pub bytes: Vec<u8>,
    pub width: i32,
    pub height: i32,
}

enum DecodeInput<'a> {
    Image(Vec<u8>, &'static str),
    Embedded(&'a Path, u64),
}

pub(super) async fn render(state: &AppState, source: &Source) -> Result<Rendered> {
    let rendered = if matches!(source.input, Input::Image) {
        let (file, snapshot) = file_revision::open(&source.path).await?;
        ensure!(snapshot == source.snapshot, "Artwork source changed");
        let mut bytes = Vec::new();
        file.take(INPUT_LIMIT + 1).read_to_end(&mut bytes).await?;
        ensure!(
            bytes.len() as u64 <= INPUT_LIMIT,
            "Artwork source too large"
        );
        image(state, bytes).await?
    } else if let Input::Embedded { path, stream } = &source.input {
        execute(state, DecodeInput::Embedded(path, *stream), POSTER).await?
    } else if let Input::Book { format } = &source.input {
        let bytes = crate::books::inspect::cover(state, &source.path, format)
            .await?
            .context("Book cover unavailable")?;
        image(state, bytes).await?
    } else {
        anyhow::bail!("Artwork input unavailable")
    };
    ensure!(
        file_revision::capture(&source.path).await? == source.snapshot,
        "Artwork source changed"
    );
    Ok(rendered)
}

pub(super) async fn image(state: &AppState, bytes: Vec<u8>) -> Result<Rendered> {
    decode_image(state, bytes, POSTER).await
}

pub(super) async fn backdrop(state: &AppState, bytes: Vec<u8>) -> Result<Rendered> {
    decode_image(state, bytes, BACKDROP).await
}

pub(crate) async fn avatar(state: &AppState, bytes: Vec<u8>) -> Result<Vec<u8>> {
    Ok(decode_image(state, bytes, AVATAR).await?.bytes)
}

async fn decode_image(state: &AppState, bytes: Vec<u8>, bounds: Bounds) -> Result<Rendered> {
    ensure!(
        bytes.len() as u64 <= INPUT_LIMIT,
        "Artwork source too large"
    );
    let (codec, width, height) = image_header(&bytes)?;
    dimensions(width, height)?;
    execute(state, DecodeInput::Image(bytes, codec), bounds).await
}

async fn execute(state: &AppState, input: DecodeInput<'_>, bounds: Bounds) -> Result<Rendered> {
    let mut command = tokio::process::Command::new(&state.config.ffmpeg);
    command.args([
        "-hide_banner",
        "-loglevel",
        "error",
        "-nostdin",
        "-threads",
        "2",
        "-max_alloc",
        "67108864",
    ]);
    match &input {
        DecodeInput::Image(_, codec) => {
            command.args([
                "-protocol_whitelist",
                "pipe",
                "-f",
                "image2pipe",
                "-c:v",
                *codec,
                "-i",
                "pipe:0",
            ]);
        }
        DecodeInput::Embedded(path, stream) => {
            command
                .args(crate::media::input::ARGUMENTS)
                .arg("-i")
                .arg(path)
                .arg("-map")
                .arg(format!("0:{stream}"));
        }
    }
    let filter = if bounds.fill {
        format!(
            "scale=w={0}:h={1}:force_original_aspect_ratio=increase,crop={0}:{1},setsar=1",
            bounds.width, bounds.height
        )
    } else {
        format!(
            "scale=w='min({},iw)':h='min({},ih)':force_original_aspect_ratio=decrease,setsar=1",
            bounds.width, bounds.height
        )
    };
    command.args([
        "-map_metadata",
        "-1",
        "-frames:v",
        "1",
        "-vf",
        &filter,
        "-threads",
        "2",
        "-c:v",
        "mjpeg",
        "-q:v",
        "3",
        "-f",
        "mpjpeg",
        "pipe:1",
    ]);
    let mut child = command
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::null())
        .kill_on_drop(true)
        .spawn()?;
    let mut stdin = child.stdin.take().context("Artwork input unavailable")?;
    let stdout = child.stdout.take().context("Artwork output unavailable")?;
    let bytes = tokio::time::timeout(Duration::from_secs(20), async {
        let write = async {
            if let DecodeInput::Image(bytes, _) = &input {
                stdin.write_all(bytes).await?;
            }
            stdin.shutdown().await?;
            drop(stdin);
            Ok::<_, anyhow::Error>(())
        };
        let (_, bytes) = tokio::try_join!(write, read_frame(stdout))?;
        child.start_kill()?;
        child.wait().await?;
        Ok::<_, anyhow::Error>(bytes)
    })
    .await??;
    let (codec, width, height) = image_header(&bytes)?;
    ensure!(
        codec == "mjpeg"
            && (1..=u64::from(bounds.width)).contains(&width)
            && (1..=u64::from(bounds.height)).contains(&height),
        "Artwork output invalid"
    );
    Ok(Rendered {
        bytes,
        width: width as i32,
        height: height as i32,
    })
}

async fn read_frame(input: impl AsyncRead + Unpin) -> Result<Vec<u8>> {
    let mut reader = BufReader::new(input);
    let mut header = Vec::new();
    while !header.ends_with(b"\r\n\r\n") {
        ensure!(header.len() < 256, "Artwork frame header exceeds limits");
        header.push(reader.read_u8().await?);
    }
    let header = std::str::from_utf8(&header)?;
    let length: usize = header
        .strip_prefix("--ffmpeg\r\nContent-type: image/jpeg\r\nContent-length: ")
        .and_then(|value| value.strip_suffix("\r\n\r\n"))
        .context("Artwork frame header invalid")?
        .parse()?;
    ensure!(
        (4..=OUTPUT_LIMIT as usize).contains(&length),
        "Artwork output exceeds limits"
    );
    let mut bytes = vec![0; length];
    reader.read_exact(&mut bytes).await?;
    ensure!(
        bytes.starts_with(&[0xff, 0xd8]) && bytes.ends_with(&[0xff, 0xd9]),
        "Artwork frame incomplete"
    );
    Ok(bytes)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[tokio::test]
    async fn frame_read_finishes_without_waiting_for_video_end() {
        let (mut writer, reader) = tokio::io::duplex(128);
        writer
            .write_all(b"--ffmpeg\r\nContent-type: image/jpeg\r\nContent-length: 4\r\n\r\n\xff\xd8\xff\xd9")
            .await
            .unwrap();
        let bytes = tokio::time::timeout(Duration::from_secs(1), read_frame(reader))
            .await
            .expect("The video input can remain open after the image is complete")
            .unwrap();
        assert_eq!(bytes, [0xff, 0xd8, 0xff, 0xd9]);
    }

    #[tokio::test]
    async fn frame_read_rejects_unbounded_and_incomplete_output() {
        for bytes in [
            b"--ffmpeg\r\nContent-type: image/jpeg\r\nContent-length: 524289\r\n\r\n".as_slice(),
            b"--ffmpeg\r\nContent-type: image/jpeg\r\nContent-length: 4\r\n\r\n\xff\xd8",
            b"--ffmpeg\r\nContent-type: image/jpeg\r\nContent-length: 4\r\n\r\nxxxx",
            &[b'x'; 257],
        ] {
            assert!(read_frame(bytes).await.is_err());
        }
    }
}
