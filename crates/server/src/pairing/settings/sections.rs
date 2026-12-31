use crate::error::{ApiError, ApiResult};
use axum::http::StatusCode;
use serde::{Deserialize, Serialize};
use utoipa::ToSchema;

const MAX_QUALITIES: [u32; 7] = [0, 2160, 1440, 1080, 720, 480, 360];
const SUBTITLE_SIZES: [u32; 5] = [75, 100, 125, 150, 200];
const BUFFER_AHEAD: [u32; 4] = [15, 30, 60, 120];
const BUFFER_BEHIND: [u32; 4] = [0, 30, 60, 120];
const AMBIENT_LED_LIMIT: u32 = 4096;
const AMBIENT_CONTROLLER_LIMIT: usize = 64;
const AMBIENT_SEGMENT_LIMIT: usize = 256;
const AMBIENT_TEXT_LIMIT: usize = 255;

fn invalid() -> ApiError {
    ApiError(StatusCode::BAD_REQUEST, "invalid_device_settings")
}

fn require(valid: bool) -> ApiResult<()> {
    if valid { Ok(()) } else { Err(invalid()) }
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize, ToSchema, sqlx::Type)]
#[serde(rename_all = "snake_case")]
#[sqlx(type_name = "text", rename_all = "snake_case")]
pub enum DevicePlatform {
    Android,
    AndroidTv,
    Windows,
}

#[derive(Clone, Copy, Serialize, Deserialize, ToSchema)]
#[serde(rename_all = "snake_case")]
pub enum SubtitlePosition {
    Bottom,
    Middle,
    Top,
}

#[derive(Clone, Copy, PartialEq, Eq, Serialize, Deserialize, ToSchema)]
#[serde(rename_all = "snake_case")]
pub enum SubtitleStyle {
    Outline,
    Shadow,
    Box,
    System,
}

#[derive(Clone, Copy, Serialize, Deserialize, ToSchema)]
#[serde(rename_all = "snake_case")]
pub enum SubtitleColor {
    White,
    Yellow,
    Cyan,
    Green,
}

#[derive(Clone, Copy, Serialize, Deserialize, ToSchema)]
#[serde(rename_all = "snake_case")]
pub enum SubtitleFont {
    SansSerif,
    Serif,
    Monospace,
}

#[derive(Clone, Serialize, Deserialize, ToSchema)]
#[schema(rename_all = "camelCase")]
#[serde(deny_unknown_fields)]
pub struct PlaybackSettings {
    pub autoplay_next: bool,
    pub skip_intros: bool,
    pub max_quality: u32,
    pub subtitle_size: u32,
    pub subtitle_position: SubtitlePosition,
    pub subtitle_style: SubtitleStyle,
    pub subtitle_color: SubtitleColor,
    pub subtitle_font: SubtitleFont,
    pub buffer_ahead: u32,
    pub buffer_behind: u32,
}

impl PlaybackSettings {
    fn validate(&self, platform: DevicePlatform) -> ApiResult<()> {
        require(MAX_QUALITIES.contains(&self.max_quality))?;
        require(SUBTITLE_SIZES.contains(&self.subtitle_size))?;
        require(BUFFER_AHEAD.contains(&self.buffer_ahead))?;
        require(BUFFER_BEHIND.contains(&self.buffer_behind))?;
        require(self.subtitle_style != SubtitleStyle::System || platform != DevicePlatform::Windows)
    }
}

#[derive(Clone, Copy, Serialize, Deserialize, ToSchema)]
#[serde(rename_all = "snake_case")]
pub enum OfflineQuality {
    Original,
    FullHd,
    Hd,
}

#[derive(Clone, Serialize, Deserialize, ToSchema)]
#[schema(rename_all = "camelCase")]
#[serde(deny_unknown_fields)]
pub struct OfflineSettings {
    pub quality: OfflineQuality,
    pub wifi_only: bool,
    pub smart_downloads: bool,
}

#[derive(Clone, Serialize, Deserialize, ToSchema)]
#[schema(rename_all = "camelCase")]
#[serde(deny_unknown_fields)]
pub struct UpdateSettings {
    pub automatic: bool,
}

#[derive(Clone, Copy, Serialize, Deserialize, ToSchema)]
#[serde(rename_all = "snake_case")]
pub enum AmbientMode {
    Foxytail,
    Screen,
}

#[derive(Clone, Copy, Serialize, Deserialize, ToSchema)]
#[serde(rename_all = "snake_case")]
pub enum AmbientSide {
    Top,
    Right,
    Bottom,
    Left,
}

#[derive(Clone, Serialize, Deserialize, ToSchema)]
#[serde(tag = "kind", rename_all = "snake_case", deny_unknown_fields)]
pub enum AmbientArea {
    Edge {
        side: AmbientSide,
        from: u32,
        to: u32,
        depth: u32,
    },
    Grid {
        x: u32,
        y: u32,
        width: u32,
        height: u32,
        columns: u32,
        rows: u32,
        serpentine: bool,
    },
}

#[derive(Clone, Serialize, Deserialize, ToSchema)]
#[schema(rename_all = "camelCase")]
#[serde(deny_unknown_fields)]
pub struct AmbientSegment {
    pub start: u32,
    pub count: u32,
    pub reversed: bool,
    pub area: AmbientArea,
}

impl AmbientSegment {
    fn validate(&self) -> ApiResult<()> {
        require(self.start < AMBIENT_LED_LIMIT && (1..=AMBIENT_LED_LIMIT).contains(&self.count))?;
        match self.area {
            AmbientArea::Edge {
                from, to, depth, ..
            } => require(from < to && to <= 100 && (1..=50).contains(&depth)),
            AmbientArea::Grid {
                x,
                y,
                width,
                height,
                columns,
                rows,
                ..
            } => require(
                x <= 99
                    && y <= 99
                    && (1..=100).contains(&width)
                    && (1..=100).contains(&height)
                    && (1..=256).contains(&columns)
                    && (1..=256).contains(&rows)
                    && columns * rows == self.count,
            ),
        }
    }
}

#[derive(Clone, Serialize, Deserialize, ToSchema)]
#[schema(rename_all = "camelCase")]
#[serde(deny_unknown_fields)]
pub struct AmbientController {
    #[schema(max_length = 255)]
    pub id: String,
    #[schema(max_length = 255)]
    pub name: String,
    #[schema(max_length = 255)]
    pub host: String,
    pub led_count: u32,
    pub rgbw: bool,
    #[schema(max_items = 256)]
    pub segments: Vec<AmbientSegment>,
}

#[derive(Clone, Serialize, Deserialize, ToSchema)]
#[schema(rename_all = "camelCase")]
#[serde(deny_unknown_fields)]
pub struct AmbientSettings {
    pub enabled: bool,
    pub mode: AmbientMode,
    pub brightness: u32,
    pub smoothing_ms: u32,
    #[serde(default)]
    #[schema(required = true)]
    pub delay_ms: u32,
    pub black_bars: bool,
    #[schema(max_items = 64)]
    pub controllers: Vec<AmbientController>,
}

impl AmbientSettings {
    fn validate(&self) -> ApiResult<()> {
        require(
            (10..=100).contains(&self.brightness)
                && self.smoothing_ms <= 1000
                && self.delay_ms <= 500
                && self.controllers.len() <= AMBIENT_CONTROLLER_LIMIT,
        )?;
        for controller in &self.controllers {
            let texts = [&controller.id, &controller.name, &controller.host];
            require(
                texts.iter().all(|text| {
                    !text.trim().is_empty()
                        && text.len() <= AMBIENT_TEXT_LIMIT
                        && !text.chars().any(char::is_control)
                }) && (1..=AMBIENT_LED_LIMIT).contains(&controller.led_count)
                    && controller.segments.len() <= AMBIENT_SEGMENT_LIMIT,
            )?;
            for segment in &controller.segments {
                segment.validate()?;
            }
        }
        Ok(())
    }
}

#[derive(Clone, Default, Serialize, Deserialize, ToSchema)]
#[schema(rename_all = "camelCase")]
#[serde(deny_unknown_fields)]
pub struct DeviceSettingsSections {
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub playback: Option<PlaybackSettings>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub offline: Option<OfflineSettings>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub ambient: Option<AmbientSettings>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub updates: Option<UpdateSettings>,
}

impl DeviceSettingsSections {
    pub(super) fn validate(&self, platform: DevicePlatform) -> ApiResult<()> {
        if let Some(playback) = &self.playback {
            playback.validate(platform)?;
        }
        if let Some(ambient) = &self.ambient {
            require(platform != DevicePlatform::Android)?;
            ambient.validate()?;
        }
        if self.updates.is_some() {
            require(platform != DevicePlatform::Windows)?;
        }
        Ok(())
    }

    pub(super) fn is_empty(&self) -> bool {
        self.playback.is_none()
            && self.offline.is_none()
            && self.ambient.is_none()
            && self.updates.is_none()
    }

    fn presence(&self) -> [bool; 4] {
        [
            self.playback.is_some(),
            self.offline.is_some(),
            self.ambient.is_some(),
            self.updates.is_some(),
        ]
    }

    pub(super) fn missing_all_of(&self, changes: &Self) -> bool {
        self.presence()
            .into_iter()
            .zip(changes.presence())
            .all(|(saved, changed)| !(saved && changed))
    }

    pub(super) fn covers(&self, changes: &Self) -> bool {
        self.presence()
            .into_iter()
            .zip(changes.presence())
            .all(|(saved, changed)| saved || !changed)
    }

    pub(super) fn merged(self, changes: Self) -> Self {
        Self {
            playback: changes.playback.or(self.playback),
            offline: changes.offline.or(self.offline),
            ambient: changes.ambient.or(self.ambient),
            updates: changes.updates.or(self.updates),
        }
    }

    pub(super) fn keeps_media_behind(&self) -> bool {
        self.playback
            .as_ref()
            .is_some_and(|playback| playback.buffer_behind > 0)
    }
}

#[derive(Serialize, Deserialize, ToSchema)]
#[schema(rename_all = "camelCase")]
pub struct DeviceSettings {
    pub platform: DevicePlatform,
    pub revision: i64,
    pub settings: DeviceSettingsSections,
    pub buffer_limited: bool,
}

#[derive(Deserialize, ToSchema)]
#[schema(rename_all = "camelCase")]
#[serde(deny_unknown_fields)]
pub struct DeviceSettingsReport {
    pub platform: DevicePlatform,
    pub settings: DeviceSettingsSections,
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    fn playback(buffer_behind: u32, style: &str) -> serde_json::Value {
        json!({"autoplay_next":true,"skip_intros":false,"max_quality":0,"subtitle_size":100,"subtitle_position":"bottom","subtitle_style":style,"subtitle_color":"white","subtitle_font":"sans_serif","buffer_ahead":30,"buffer_behind":buffer_behind})
    }

    fn sections(value: serde_json::Value) -> DeviceSettingsSections {
        serde_json::from_value(value).unwrap()
    }

    #[test]
    fn playback_choices_are_limited_to_the_client_options() {
        let valid = sections(json!({"playback":playback(0,"system")}));
        assert!(valid.validate(DevicePlatform::AndroidTv).is_ok());
        assert!(valid.validate(DevicePlatform::Windows).is_err());
        let behind = sections(json!({"playback":playback(45,"outline")}));
        assert!(behind.validate(DevicePlatform::Android).is_err());
    }

    #[test]
    fn sections_follow_the_platform() {
        let ambient = sections(
            json!({"ambient":{"enabled":true,"mode":"foxytail","brightness":100,"smoothing_ms":120,"black_bars":true,"controllers":[]}}),
        );
        assert!(ambient.validate(DevicePlatform::AndroidTv).is_ok());
        assert!(ambient.validate(DevicePlatform::Android).is_err());
        let updates = sections(json!({"updates":{"automatic":true}}));
        assert!(updates.validate(DevicePlatform::Windows).is_err());
    }

    #[test]
    fn ambient_segments_match_their_area() {
        let grid = |count: u32| {
            sections(
                json!({"ambient":{"enabled":true,"mode":"screen","brightness":50,"smoothing_ms":0,"black_bars":false,"controllers":[{"id":"a","name":"Strip","host":"10.0.0.2","led_count":60,"rgbw":false,"segments":[{"start":0,"count":count,"reversed":false,"area":{"kind":"grid","x":0,"y":0,"width":100,"height":100,"columns":4,"rows":3,"serpentine":true}}]}]}}),
            )
        };
        assert!(grid(12).validate(DevicePlatform::Windows).is_ok());
        assert!(grid(13).validate(DevicePlatform::Windows).is_err());
    }

    #[test]
    fn changes_replace_only_the_sections_they_contain() {
        let current =
            sections(json!({"playback":playback(30,"outline"),"updates":{"automatic":true}}));
        let merged = current.merged(sections(json!({"playback":playback(0,"outline")})));
        assert!(!merged.keeps_media_behind());
        assert!(merged.updates.is_some_and(|updates| updates.automatic));
    }
}
