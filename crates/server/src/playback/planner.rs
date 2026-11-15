use super::tracks;
use crate::error::{ApiError, ApiResult};
use axum::http::StatusCode;
use serde::{Deserialize, Serialize};
use serde_json::Value;
use uuid::Uuid;

#[derive(Clone, Serialize, Deserialize, Default, utoipa::ToSchema)]
pub struct Capabilities {
    pub containers: Vec<String>,
    pub video_codecs: Vec<String>,
    pub audio_codecs: Vec<String>,
    #[serde(default)]
    pub hdr: bool,
    #[serde(default)]
    pub max_bitrate: u64,
    #[serde(default)]
    pub max_width: u64,
    #[serde(default)]
    pub max_height: u64,
}
#[derive(Clone, Copy, Default, Deserialize, PartialEq, PartialOrd, utoipa::ToSchema)]
#[serde(rename_all = "lowercase")]
pub enum Conversion {
    #[default]
    Auto,
    Audio,
    Video,
}
#[derive(Clone, Copy, Default)]
pub struct Selection {
    pub video_track: Option<u32>,
    pub audio_track: Option<u32>,
    pub subtitle_track: Option<u32>,
    pub conversion: Conversion,
}
#[derive(Deserialize, utoipa::ToSchema)]
pub struct PlanInput {
    #[serde(default)]
    pub music_only: bool,
    pub item_id: Uuid,
    pub capabilities: Capabilities,
    pub file_id: Option<Uuid>,
    pub expected_fingerprint: Option<String>,
    pub video_track: Option<u32>,
    pub audio_track: Option<u32>,
    pub subtitle_track: Option<u32>,
    pub subtitle_file_id: Option<Uuid>,
    #[serde(default)]
    pub subtitle_offset_ms: i32,
    #[serde(default)]
    pub conversion: Conversion,
    pub start_position: Option<f64>,
}
#[derive(Clone, Serialize, Deserialize, utoipa::ToSchema)]
pub struct Decision {
    pub mode: String,
    pub delivery: String,
    pub reason_codes: Vec<String>,
    pub video_codec: String,
    pub audio_codec: String,
    pub duration: f64,
    pub output: OutputLimits,
    pub video_track: Option<u32>,
    pub audio_track: Option<u32>,
    pub subtitle_track: Option<u32>,
    pub subtitle_file_id: Option<Uuid>,
    pub subtitle_offset_ms: i32,
    #[serde(default)]
    pub subtitle_burn_in: bool,
    #[serde(default)]
    pub start_position: f64,
}

impl Decision {
    pub(crate) fn text_subtitles(&self) -> bool {
        !self.subtitle_burn_in && (self.subtitle_track.is_some() || self.subtitle_file_id.is_some())
    }
}
#[derive(Clone, Serialize, Deserialize, utoipa::ToSchema)]
pub struct OutputLimits {
    pub width: u64,
    pub height: u64,
    pub video_bitrate: u64,
    pub audio_bitrate: u64,
}
impl OutputLimits {
    pub(crate) fn bounded(self, max_width: u64, max_height: u64) -> Self {
        let scale = (max_width as f64 / self.width.max(1) as f64)
            .min(max_height as f64 / self.height.max(1) as f64);
        if scale >= 1. {
            return self;
        }
        let width = ((self.width as f64 * scale) as u64 / 2 * 2).max(2);
        let height = ((self.height as f64 * scale) as u64 / 2 * 2).max(2);
        Self {
            width,
            height,
            video_bitrate: self.video_bitrate.min(target_bitrate(width, height)),
            audio_bitrate: self.audio_bitrate,
        }
    }
}
fn target_bitrate(width: u64, height: u64) -> u64 {
    if width > 1920 || height > 1080 {
        20_000_000
    } else {
        4_000_000
    }
}
pub(crate) fn cost(decision: &Decision) -> u8 {
    match decision.mode.as_str() {
        "direct" => 0,
        "remux" => 1,
        "audio-transcode" => 2,
        _ => 3,
    }
}
fn output_limits(video: Option<&Value>, caps: &Capabilities) -> OutputLimits {
    let width = video.and_then(|v| v["width"].as_u64()).unwrap_or(1920);
    let height = video.and_then(|v| v["height"].as_u64()).unwrap_or(1080);
    let max_width = if caps.max_width == 0 {
        1920
    } else {
        caps.max_width.min(3840)
    };
    let max_height = if caps.max_height == 0 {
        1080
    } else {
        caps.max_height.min(2160)
    };
    let scale = (max_width as f64 / width.max(1) as f64)
        .min(max_height as f64 / height.max(1) as f64)
        .min(1.);
    let audio_bitrate = if caps.max_bitrate == 0 {
        192_000
    } else {
        (caps.max_bitrate / 5).clamp(32_000, 192_000)
    };
    let output_width = ((width as f64 * scale) as u64 / 2 * 2).max(2);
    let output_height = ((height as f64 * scale) as u64 / 2 * 2).max(2);
    let target = target_bitrate(output_width, output_height);
    let video_bitrate = if caps.max_bitrate == 0 {
        target
    } else {
        (caps
            .max_bitrate
            .saturating_sub(audio_bitrate)
            .saturating_mul(9)
            / 10)
            .min(target)
    };
    OutputLimits {
        width: output_width,
        height: output_height,
        video_bitrate,
        audio_bitrate,
    }
}
fn converted_audio(audio: Option<&Value>, caps: &Capabilities) -> &'static str {
    let surround = audio
        .and_then(|stream| stream["channels"].as_u64())
        .is_some_and(|channels| channels > 2);
    let supported = |codec: &str| caps.audio_codecs.iter().any(|value| value == codec);
    if surround && supported("eac3") {
        "eac3"
    } else if surround && supported("ac3") {
        "ac3"
    } else {
        "aac"
    }
}
pub fn decide(probe: &Value, caps: &Capabilities, selection: Selection) -> ApiResult<Decision> {
    if !crate::media::input::supported(probe) {
        return Err(ApiError(
            StatusCode::UNPROCESSABLE_ENTITY,
            "unsupported_media_format",
        ));
    }
    let streams = probe["streams"]
        .as_array()
        .map(Vec::as_slice)
        .unwrap_or(&[]);
    let video = tracks::select(probe, "video", selection.video_track)?;
    let audio = tracks::select(probe, "audio", selection.audio_track)?;
    let subtitle = tracks::select(probe, "subtitle", selection.subtitle_track)?;
    let subtitle_codec = subtitle.map(|track| track["codec_name"].as_str().unwrap_or(""));
    let subtitle_burn_in = subtitle_codec.is_some_and(tracks::bitmap_subtitle);
    if subtitle_codec.is_some_and(|codec| !tracks::basic_subtitle(codec) && !subtitle_burn_in)
        || subtitle_burn_in && video.is_none()
    {
        return Err(ApiError(
            StatusCode::UNPROCESSABLE_ENTITY,
            "subtitle_renderer_unavailable",
        ));
    }
    let v = video.and_then(|s| s["codec_name"].as_str()).unwrap_or("");
    let a = audio.and_then(|s| s["codec_name"].as_str()).unwrap_or("");
    let format = probe["format"]["format_name"].as_str().unwrap_or("");
    let container = if format.contains("mp4") {
        "mp4"
    } else if format.contains("matroska") {
        "mkv"
    } else {
        format
    };
    let mut reasons = vec![];
    if subtitle_burn_in {
        reasons.push("SUBTITLE_BURN_IN".to_owned());
    }
    if selection.conversion == Conversion::Video {
        reasons.push("VIDEO_CONVERSION_REQUESTED".to_owned());
    }
    if !v.is_empty() && !caps.video_codecs.iter().any(|s| s == v) {
        reasons.push("VIDEO_CODEC_UNSUPPORTED".to_owned());
    }
    if let Some(video) = video {
        if caps.max_width > 0 && video["width"].as_u64().unwrap_or(0) > caps.max_width
            || caps.max_height > 0 && video["height"].as_u64().unwrap_or(0) > caps.max_height
        {
            reasons.push("RESOLUTION_LIMIT".to_owned());
        }
        if !caps.hdr
            && matches!(
                video["color_transfer"].as_str(),
                Some("smpte2084" | "arib-std-b67")
            )
        {
            reasons.push("HDR_OUTPUT_UNAVAILABLE".to_owned());
        }
    }
    let bitrate = probe["format"]["bit_rate"]
        .as_str()
        .and_then(|s| s.parse::<u64>().ok())
        .unwrap_or(0);
    if caps.max_bitrate > 0 && bitrate > caps.max_bitrate {
        reasons.push("BITRATE_LIMIT".to_owned());
    }
    let video_conversion = !reasons.is_empty();
    let first = |kind: &str| {
        streams
            .iter()
            .find(|s| s["codec_type"] == kind && s["disposition"]["attached_pic"] != 1)
    };
    let video_selected = video != first("video");
    let audio_selected = audio != first("audio");
    let container_unsupported = !caps.containers.iter().any(|s| s == container);
    let requested_audio = selection.conversion >= Conversion::Audio;
    let container_conversion =
        container_unsupported || video_selected || audio_selected || requested_audio;
    if audio_selected {
        reasons.push("AUDIO_TRACK_SELECTION".into());
    }
    if video_selected {
        reasons.push("VIDEO_TRACK_SELECTION".into());
    }
    if requested_audio && !a.is_empty() && selection.conversion == Conversion::Audio {
        reasons.push("AUDIO_CONVERSION_REQUESTED".into());
    }
    let transport_audio_conversion = container_conversion
        && !a.is_empty()
        && !matches!(a, "aac" | "mp3" | "ac3" | "eac3" | "alac");
    let audio_conversion = !a.is_empty()
        && (requested_audio
            || !caps.audio_codecs.iter().any(|s| s == a)
            || transport_audio_conversion);
    if !a.is_empty() && !caps.audio_codecs.iter().any(|s| s == a) {
        reasons.push("AUDIO_CODEC_UNSUPPORTED".to_owned());
    }
    if transport_audio_conversion {
        reasons.push("HLS_AUDIO_CODEC_UNSUPPORTED".to_owned());
    }
    if container_unsupported {
        reasons.push("CONTAINER_UNSUPPORTED".to_owned());
    }
    let mode = if video_conversion && !v.is_empty() {
        "video-transcode"
    } else if audio_conversion || video_conversion {
        "audio-transcode"
    } else if container_conversion {
        "remux"
    } else {
        "direct"
    };
    if mode == "video-transcode"
        && video.is_some_and(|video| {
            matches!(
                video["color_transfer"].as_str(),
                Some("smpte2084" | "arib-std-b67")
            )
        })
    {
        reasons.push("HDR_TONE_MAPPING".into());
    }
    Ok(Decision {
        mode: mode.into(),
        delivery: if mode == "direct" {
            "original"
        } else {
            "hls-fmp4"
        }
        .into(),
        reason_codes: reasons,
        video_codec: if mode == "video-transcode" { "h264" } else { v }.into(),
        audio_codec: if a.is_empty() {
            ""
        } else if audio_conversion || mode == "video-transcode" {
            converted_audio(audio, caps)
        } else {
            a
        }
        .into(),
        duration: probe["format"]["duration"]
            .as_str()
            .and_then(|v| v.parse().ok())
            .unwrap_or(0.),
        output: output_limits(video, caps),
        video_track: video
            .and_then(|s| s["index"].as_u64())
            .and_then(|v| u32::try_from(v).ok()),
        audio_track: audio
            .and_then(|s| s["index"].as_u64())
            .and_then(|v| u32::try_from(v).ok()),
        subtitle_track: selection.subtitle_track,
        subtitle_file_id: None,
        subtitle_offset_ms: 0,
        subtitle_burn_in,
        start_position: 0.,
    })
}
