use crate::{AppState, playback::OutputLimits};
use anyhow::{Result, ensure};
use serde_json::{Value, json};
use std::time::Duration;
use tokio::process::Command;

pub const SOFTWARE_ENCODER: &str = "libopenh264";
pub const SOFTWARE_MAX_WIDTH: u64 = 1920;
pub const SOFTWARE_MAX_HEIGHT: u64 = 1080;

pub fn decode_arguments(encoder: &str) -> &'static [&'static str] {
    match encoder {
        "h264_vaapi" => &[
            "-hwaccel",
            "vaapi",
            "-hwaccel_device",
            "/dev/dri/renderD128",
            "-hwaccel_output_format",
            "vaapi",
        ],
        "h264_qsv" => &["-hwaccel", "qsv", "-hwaccel_output_format", "qsv"],
        "h264_nvenc" => &["-hwaccel", "cuda", "-hwaccel_output_format", "cuda"],
        "h264_amf" => &["-hwaccel", "amf", "-hwaccel_output_format", "amf"],
        _ => &[],
    }
}
pub fn scale_filter(encoder: &str, output: &OutputLimits) -> String {
    let (width, height) = (output.width, output.height);
    match encoder {
        "h264_vaapi" => format!("scale_vaapi=w={width}:h={height}:format=nv12"),
        "h264_qsv" => format!("scale_qsv=w={width}:h={height}:format=nv12"),
        "h264_nvenc" => format!("scale_cuda=w={width}:h={height}:format=nv12"),
        "h264_amf" => format!("vpp_amf=w={width}:h={height}:format=nv12"),
        _ => format!("scale={width}:{height}:flags=fast_bilinear,format=yuv420p"),
    }
}
fn software_output_format(encoder: &str) -> &'static str {
    if encoder == "h264_vaapi" {
        "format=nv12,hwupload"
    } else {
        "format=yuv420p"
    }
}
fn tone_map_chain(output: &OutputLimits) -> String {
    format!(
        "zscale=w={}:h={}:f=bilinear:t=linear:npl=100,format=gbrpf32le,tonemap=tonemap=hable:desat=0,zscale=p=bt709:t=bt709:m=bt709:r=limited",
        output.width, output.height
    )
}
pub fn tone_map_filter(encoder: &str, output: &OutputLimits) -> String {
    format!(
        "{},{}",
        tone_map_chain(output),
        software_output_format(encoder)
    )
}
pub fn burn_in_filter(
    encoder: &str,
    output: &OutputLimits,
    tone_map: bool,
    video: u32,
    subtitle: u32,
) -> String {
    let (width, height) = (output.width, output.height);
    let base = if tone_map {
        tone_map_chain(output)
    } else {
        format!("scale={width}:{height}:flags=fast_bilinear")
    };
    format!(
        "[0:{video}]{base}[base];[0:{subtitle}]scale={width}:{height}[captions];[base][captions]overlay=eof_action=pass:repeatlast=0,{}[video]",
        software_output_format(encoder)
    )
}
async fn sample(command: &mut Command) -> Result<()> {
    command
        .kill_on_drop(true)
        .stdout(std::process::Stdio::null())
        .stderr(std::process::Stdio::null());
    let status = tokio::time::timeout(Duration::from_secs(30), command.status()).await??;
    ensure!(status.success(), "Hardware pipeline sample failed");
    Ok(())
}

pub async fn diagnose(state: &AppState) -> Result<Value> {
    let output = tokio::process::Command::new(&state.config.ffmpeg)
        .kill_on_drop(true)
        .args(["-hide_banner", "-encoders"])
        .output()
        .await?;
    ensure!(output.status.success(), "FFmpeg unavailable");
    let encoders = String::from_utf8_lossy(&output.stdout);
    let available: Vec<_> = ["h264_qsv", "h264_vaapi", "h264_nvenc", "h264_amf"]
        .into_iter()
        .filter(|name| {
            encoders
                .lines()
                .any(|line| line.split_whitespace().nth(1) == Some(*name))
        })
        .collect();
    let Some(selected) = state.config.encoder.as_deref() else {
        return Ok(
            json!({"available_encoders":available,"selected_encoder":null,"sample_passed":false}),
        );
    };
    ensure!(
        available.contains(&selected),
        "Configured encoder unavailable"
    );
    let directory = state
        .config
        .data_root
        .join("cache")
        .join(format!("qualification-{}", uuid::Uuid::new_v4()));
    tokio::fs::create_dir_all(&directory).await?;
    crate::jobs::safe_path(&state.config.data_root, &directory).await?;
    let source = directory.join("input.mp4");
    let destination = directory.join("output.mp4");
    let started = std::time::Instant::now();
    let result = async {
        let mut generate = Command::new(&state.config.ffmpeg);
        generate.args([
            "-hide_banner",
            "-loglevel",
            "error",
            "-nostdin",
            "-f",
            "lavfi",
            "-i",
            "color=c=black:s=256x256:r=24",
            "-t",
            "0.5",
        ]);
        if selected == "h264_vaapi" {
            generate.args([
                "-vaapi_device",
                "/dev/dri/renderD128",
                "-vf",
                "format=nv12,hwupload",
            ]);
        }
        generate.args(["-c:v", selected]).arg(&source);
        sample(&mut generate).await?;
        let mut pipeline = Command::new(&state.config.ffmpeg);
        pipeline
            .args(["-hide_banner", "-loglevel", "error", "-nostdin"])
            .args(crate::media::input::ARGUMENTS)
            .args(decode_arguments(selected))
            .arg("-i")
            .arg(&source)
            .arg("-vf")
            .arg(scale_filter(
                selected,
                &OutputLimits {
                    width: 128,
                    height: 128,
                    video_bitrate: 500_000,
                    audio_bitrate: 0,
                    audio_channels: 0,
                },
            ))
            .args(["-c:v", selected])
            .arg(&destination);
        sample(&mut pipeline).await?;
        let probe = crate::jobs::probe(state, &destination).await?;
        ensure!(
            probe["streams"].as_array().is_some_and(|streams| streams
                .iter()
                .any(|s| s["codec_name"] == "h264" && s["width"] == 128 && s["height"] == 128)),
            "Hardware output validation failed"
        );
        Ok::<_, anyhow::Error>(())
    }
    .await;
    for file in [&source, &destination] {
        if tokio::fs::try_exists(file).await? {
            tokio::fs::remove_file(file).await?;
        }
    }
    tokio::fs::remove_dir(&directory).await?;
    result?;
    Ok(
        json!({"available_encoders":available,"selected_encoder":selected,"sample_passed":true,"decode_filter_encode_passed":true,"elapsed_ms":started.elapsed().as_millis(),"fixture":"synthetic-black-h264-256x256-to-128x128-24fps-0.5s"}),
    )
}
