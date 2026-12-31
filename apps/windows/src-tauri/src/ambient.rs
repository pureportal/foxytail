mod bounds;
mod capture;
mod config;
mod ddp;
mod engine;
mod mixer;
mod monitor;
mod output;
mod pace;
mod power;
mod session;
mod wled;

use engine::Engine;
use mixer::Run;
use monitor::Stats;
use serde::{Deserialize, Serialize};
use std::{collections::HashMap, path::PathBuf, sync::Mutex};
use tauri::{AppHandle, Manager, State};

#[derive(Default, Serialize, Deserialize)]
struct Stored {
    settings: String,
    zones: HashMap<String, Vec<f32>>,
}

pub struct Ambient {
    engine: Engine,
    path: PathBuf,
    stored: Mutex<Stored>,
}

const UNAVAILABLE: &str = "Ambient light is unavailable.";

impl Ambient {
    pub fn load(app: &AppHandle, window: isize) -> Result<Self, String> {
        let path = app
            .path()
            .app_local_data_dir()
            .map_err(|_| "Ambient light storage is unavailable.")?
            .join("ambient.json");
        let stored = match std::fs::read(&path) {
            Ok(bytes) => serde_json::from_slice(&bytes)
                .map_err(|_| "Ambient light settings could not be read.")?,
            Err(error) if error.kind() == std::io::ErrorKind::NotFound => Stored::default(),
            Err(_) => return Err("Ambient light settings could not be read.".into()),
        };
        let ambient = Self {
            engine: Engine::new(window),
            path,
            stored: Mutex::new(Stored::default()),
        };
        if !stored.settings.is_empty() {
            ambient.apply(stored)?;
        }
        Ok(ambient)
    }

    fn apply(&self, stored: Stored) -> Result<(), String> {
        let config = config::parse(&stored.settings, &stored.zones)?;
        self.engine.configure(config)?;
        *self.stored.lock().map_err(|_| UNAVAILABLE)? = stored;
        Ok(())
    }
}

#[tauri::command]
pub fn ambient_settings(state: State<'_, Ambient>) -> Result<String, String> {
    Ok(state
        .stored
        .lock()
        .map_err(|_| UNAVAILABLE)?
        .settings
        .clone())
}

#[tauri::command]
pub async fn ambient_configure(
    settings: String,
    zones: HashMap<String, Vec<f32>>,
    state: State<'_, Ambient>,
) -> Result<(), String> {
    let stored = Stored { settings, zones };
    config::parse(&stored.settings, &stored.zones)?;
    let bytes = serde_json::to_vec(&stored).map_err(|_| "Ambient light settings are invalid.")?;
    let saved = "Ambient light settings could not be saved.";
    if let Some(parent) = state.path.parent() {
        tokio::fs::create_dir_all(parent).await.map_err(|_| saved)?;
    }
    tokio::fs::write(&state.path, bytes)
        .await
        .map_err(|_| saved)?;
    state.apply(stored)
}

#[tauri::command]
pub async fn ambient_discover() -> Result<Vec<wled::Device>, String> {
    tauri::async_runtime::spawn_blocking(wled::discover)
        .await
        .map_err(|_| "Local discovery is unavailable.")?
}

#[tauri::command]
pub async fn ambient_inspect(host: String) -> Result<wled::Info, String> {
    wled::inspect(host.trim()).await
}

#[tauri::command]
pub fn ambient_paint(
    controller_id: String,
    runs: Vec<[usize; 3]>,
    state: State<'_, Ambient>,
) -> Result<(), String> {
    let runs = runs
        .into_iter()
        .map(|[start, count, color]| Run {
            start,
            count,
            color: color as u32,
        })
        .collect();
    state.engine.paint(controller_id, runs)
}

#[tauri::command]
pub fn ambient_stats(state: State<'_, Ambient>) -> Result<Stats, String> {
    state.engine.stats()
}

#[tauri::command]
pub async fn ambient_reach(host: String) -> Result<wled::Reach, String> {
    wled::reach(host.trim()).await
}
