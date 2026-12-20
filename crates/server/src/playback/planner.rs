use super::tracks;
use crate::error::{ApiError, ApiResult};
use axum::http::StatusCode;
use serde::{Deserialize, Serialize};
use serde_json::Value;
use uuid::Uuid;

#[derive(Clone, Serialize, Deserialize, Default, utoipa::ToSchema)]
#[schema(rename_all = "camelCase")]
pub struct Capabilities {
    #[schema(schema_with = crate::api::labels)]
    pub containers: Vec<String>,
    #[schema(schema_with = crate::api::labels)]
    pub video_codecs: Vec<String>,
    #[schema(schema_with = crate::api::labels)]
    pub audio_codecs: Vec<String>,
    #[serde(default)]
    pub hdr: bool,
    #[serde(default)]
    pub max_bitrate: u64,
    #[serde(default)]
    pub max_width: u64,
    #[serde(default)]
    pub max_height: u64,
    #[serde(default)]
    #[schema(max_items = 16)]
    pub dolby_vision: Vec<u8>,
    #[serde(default)]
    pub track_selection: bool,
    #[serde(default)]
    #[schema(schema_with = crate::api::labels)]
    pub subtitle_codecs: Vec<String>,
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
#[schema(rename_all = "camelCase")]
pub struct PlanInput {
    #[serde(default)]
    pub music_only: bool,
    pub item_id: Uuid,
    pub capabilities: Capabilities,
    pub file_id: Option<Uuid>,
    #[schema(max_length = 128)]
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
    #[serde(default)]
    pub preferred_tracks: bool,
}
#[derive(Clone, Serialize, Deserialize, utoipa::ToSchema)]
#[schema(rename_all = "camelCase")]
pub struct Decision {
    pub mode: String,
    pub delivery: String,
    pub reason_codes: Vec<String>,
    pub video_codec: String,
    pub audio_codec: String,
    pub audio_conversion: bool,
    pub duration: f64,
    pub output: OutputLimits,
    pub video_track: Option<u32>,
    pub audio_track: Option<u32>,
    pub subtitle_track: Option<u32>,
    pub subtitle_file_id: Option<Uuid>,
    pub subtitle_offset_ms: i32,
    #[serde(default)]
    pub subtitle_burn_in: bool,
    pub subtitle_embedded: bool,
    #[serde(default)]
    pub start_position: f64,
}

impl Decision {
    pub(crate) fn text_subtitles(&self) -> bool {
        !self.subtitle_burn_in
            && !self.subtitle_embedded
            && (self.subtitle_track.is_some() || self.subtitle_file_id.is_some())
    }

    pub(crate) fn dolby_vision_removed(&self) -> bool {
        self.reason_codes
            .iter()
            .any(|reason| reason == DOLBY_VISION_REMOVED)
    }
}
#[derive(Clone, Serialize, Deserialize, utoipa::ToSchema)]
#[schema(rename_all = "camelCase")]
pub struct OutputLimits {
    pub width: u64,
    pub height: u64,
    pub video_bitrate: u64,
    pub audio_bitrate: u64,
    pub audio_channels: u32,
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
            ..self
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
pub(crate) fn converts_video(decision: &Decision) -> bool {
    decision.mode == "video-transcode"
}
const DOLBY_VISION_REMOVED: &str = "DOLBY_VISION_REMOVED";
const STREAMABLE_AUDIO: [&str; 5] = ["aac", "mp3", "ac3", "eac3", "alac"];

fn dolby_codec(codec: &str) -> bool {
    matches!(codec, "ac3" | "eac3")
}

fn converted_channels(source: u32) -> u32 {
    match source {
        0 => 2,
        1 | 2 => source,
        _ => 6,
    }
}

fn audio_bitrate(codec: &str, channels: u32, max_bitrate: u64) -> u64 {
    let ceiling = if dolby_codec(codec) {
        640_000
    } else if channels > 2 {
        64_000 * u64::from(channels)
    } else {
        192_000
    };
    if max_bitrate == 0 {
        ceiling
    } else {
        (max_bitrate / 5).clamp(32_000, ceiling)
    }
}

fn output_limits(video: Option<&Value>, caps: &Capabilities, audio: (&str, u32)) -> OutputLimits {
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
    let (audio_codec, audio_channels) = audio;
    let audio_bitrate = audio_bitrate(audio_codec, audio_channels, caps.max_bitrate);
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
        audio_channels,
    }
}
fn converted_audio(channels: u32, caps: &Capabilities, recovery: bool) -> &'static str {
    let supported = |codec: &str| caps.audio_codecs.iter().any(|value| value == codec);
    if recovery || channels <= 2 {
        "aac"
    } else if supported("eac3") {
        "eac3"
    } else if supported("ac3") {
        "ac3"
    } else {
        "aac"
    }
}
fn dolby_vision(video: &Value) -> Option<(u8, u64)> {
    let record = video["side_data_list"].as_array()?.iter().find(|data| {
        data["side_data_type"]
            .as_str()
            .is_some_and(|kind| kind.starts_with("DOVI"))
    })?;
    Some((
        u8::try_from(record["dv_profile"].as_u64()?).ok()?,
        record["dv_bl_signal_compatibility_id"]
            .as_u64()
            .unwrap_or(0),
    ))
}
pub fn decide(probe: &Value, caps: &Capabilities, selection: Selection) -> ApiResult<Decision> {
    let decision = plan(probe, caps, selection, true)?;
    if decision.subtitle_embedded && decision.mode != "direct" {
        plan(probe, caps, selection, false)
    } else {
        Ok(decision)
    }
}
fn plan(
    probe: &Value,
    caps: &Capabilities,
    selection: Selection,
    embedded_subtitles: bool,
) -> ApiResult<Decision> {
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
    let subtitle_embedded = embedded_subtitles
        && caps.track_selection
        && subtitle_codec.is_some_and(|codec| caps.subtitle_codecs.iter().any(|c| c == codec));
    let subtitle_burn_in =
        !subtitle_embedded && subtitle_codec.is_some_and(tracks::bitmap_subtitle);
    if subtitle_codec.is_some_and(|codec| {
        !tracks::basic_subtitle(codec) && !subtitle_burn_in && !subtitle_embedded
    }) || subtitle_burn_in && video.is_none()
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
    let audio_selected = !caps.track_selection && audio != first("audio");
    let container_unsupported = !caps.containers.iter().any(|s| s == container);
    let requested_audio = selection.conversion == Conversion::Audio;
    let dolby_vision_removed = !video_conversion
        && video
            .and_then(dolby_vision)
            .is_some_and(|(profile, base_layer)| {
                base_layer != 0 && !caps.dolby_vision.contains(&profile)
            });
    let container_conversion = container_unsupported
        || video_selected
        || audio_selected
        || requested_audio
        || dolby_vision_removed;
    if dolby_vision_removed {
        reasons.push(DOLBY_VISION_REMOVED.to_owned());
    }
    if audio_selected {
        reasons.push("AUDIO_TRACK_SELECTION".into());
    }
    if video_selected {
        reasons.push("VIDEO_TRACK_SELECTION".into());
    }
    if requested_audio && !a.is_empty() {
        reasons.push("AUDIO_CONVERSION_REQUESTED".into());
    }
    let audio_supported = caps.audio_codecs.iter().any(|s| s == a);
    let transport_audio_conversion = (container_conversion || video_conversion)
        && !a.is_empty()
        && !STREAMABLE_AUDIO.contains(&a);
    let audio_conversion = !a.is_empty()
        && (requested_audio
            || !audio_supported
            || transport_audio_conversion
            || video_conversion && v.is_empty());
    if !a.is_empty() && !audio_supported {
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
    let source_channels = audio
        .and_then(|stream| stream["channels"].as_u64())
        .and_then(|channels| u32::try_from(channels).ok())
        .unwrap_or(0);
    let audio_codec = if a.is_empty() {
        ""
    } else if audio_conversion {
        converted_audio(source_channels, caps, requested_audio)
    } else {
        a
    };
    let output_channels = if audio_conversion {
        converted_channels(source_channels)
    } else {
        source_channels.max(1)
    };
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
        audio_codec: audio_codec.into(),
        audio_conversion,
        duration: probe["format"]["duration"]
            .as_str()
            .and_then(|v| v.parse().ok())
            .unwrap_or(0.),
        output: output_limits(video, caps, (audio_codec, output_channels)),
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
        subtitle_embedded,
        start_position: 0.,
    })
}
