use serde::Deserialize;
use std::{collections::HashMap, time::Duration};

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct StoredController {
    id: String,
    host: String,
    #[serde(default)]
    rgbw: bool,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct StoredSettings {
    #[serde(default = "enabled")]
    enabled: bool,
    #[serde(default)]
    mode: String,
    #[serde(default = "full")]
    brightness: u32,
    #[serde(default = "medium")]
    smoothing_ms: u32,
    #[serde(default)]
    delay_ms: u32,
    #[serde(default = "enabled")]
    black_bars: bool,
    #[serde(default)]
    controllers: Vec<StoredController>,
}

fn enabled() -> bool {
    true
}

fn medium() -> u32 {
    60
}

fn full() -> u32 {
    100
}

pub struct Target {
    pub id: String,
    pub host: String,
    pub rgbw: bool,
    pub zones: Vec<f32>,
}

impl Target {
    pub fn led_count(&self) -> usize {
        self.zones.len() / 4
    }
}

pub struct EngineConfig {
    pub enabled: bool,
    pub screen: bool,
    pub brightness: f32,
    pub smoothing: f32,
    pub delay: Duration,
    pub black_bars: bool,
    pub targets: Vec<Target>,
}

pub fn parse(settings: &str, zones: &HashMap<String, Vec<f32>>) -> Result<EngineConfig, String> {
    let stored: StoredSettings =
        serde_json::from_str(settings).map_err(|_| "Ambient light settings are invalid.")?;
    let targets: Vec<Target> = stored
        .controllers
        .into_iter()
        .filter_map(|controller| {
            zones.get(&controller.id).map(|zones| Target {
                id: controller.id,
                host: controller.host,
                rgbw: controller.rgbw,
                zones: zones.clone(),
            })
        })
        .collect();
    Ok(EngineConfig {
        enabled: stored.enabled,
        screen: stored.mode == "screen",
        brightness: stored.brightness.clamp(10, 100) as f32 / 100.,
        smoothing: stored.smoothing_ms.min(1000) as f32 / 1000.,
        delay: Duration::from_millis(stored.delay_ms.min(500).into()),
        black_bars: stored.black_bars,
        targets,
    })
}
