mod storage;
mod subtitles;
mod transfer;

use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::{
    collections::HashMap,
    path::{Path, PathBuf},
    sync::Arc,
};
use tauri::{AppHandle, Emitter, Manager, State};
use tokio::sync::{Mutex, Semaphore};
use url::Url;

const CHANGED: &str = "offline://changed";
const PARALLEL_TRANSFERS: usize = 2;

#[derive(Clone, Serialize, Deserialize)]
pub struct LocalSubtitle {
    path: String,
    label: String,
    language: Option<String>,
    forced: bool,
}

#[derive(Clone, Serialize, Deserialize)]
pub struct Entry {
    item_id: String,
    download_id: String,
    owner: String,
    file_id: String,
    source_fingerprint: String,
    delivery: String,
    state: String,
    received: u64,
    size: Option<u64>,
    preparation: Option<f64>,
    error: Option<String>,
    outdated: bool,
    reported: bool,
    added_at: String,
    metadata: Value,
    progress: Option<Value>,
    media: Option<String>,
    subtitles: Vec<LocalSubtitle>,
    artwork: Option<String>,
}

#[derive(Clone, Deserialize)]
pub struct RemoteSubtitle {
    id: String,
    codec: String,
    language: Option<String>,
    title: Option<String>,
    forced: bool,
    url: String,
}

#[derive(Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Download {
    id: String,
    item_id: String,
    file_id: String,
    source_fingerprint: String,
    delivery: String,
    state: String,
    progress: Option<f64>,
    error: Option<String>,
    size: Option<u64>,
    media_url: Option<String>,
    artwork_url: Option<String>,
    subtitles: Vec<RemoteSubtitle>,
    metadata: Value,
}

#[derive(Deserialize)]
pub struct Change {
    outdated: Option<bool>,
    reported: Option<bool>,
    progress: Option<Value>,
    state: Option<String>,
    error: Option<String>,
    preparation: Option<f64>,
}

#[derive(Serialize)]
pub struct Storage {
    used: u64,
    free: Option<u64>,
}

#[derive(Serialize)]
pub struct Source {
    media: String,
    kind: &'static str,
    subtitles: Vec<LocalSubtitle>,
    artwork: Option<String>,
}

#[derive(Default, Serialize, Deserialize)]
struct Index {
    settings: Option<Value>,
    entries: Vec<Entry>,
}

pub struct Offline {
    root: PathBuf,
    index: Mutex<Index>,
    transfers: Mutex<HashMap<String, tokio::task::AbortHandle>>,
    slots: Arc<Semaphore>,
    app: AppHandle,
}

fn identifier(value: &str) -> Result<String, String> {
    uuid::Uuid::parse_str(value)
        .map(|id| id.hyphenated().to_string())
        .map_err(|_| "Invalid offline title.".into())
}

fn now() -> String {
    chrono::DateTime::<chrono::Utc>::from(std::time::SystemTime::now()).to_rfc3339()
}

pub(crate) fn validated_url(value: &str, download: &str) -> Result<Url, String> {
    let url = Url::parse(value).map_err(|_| "Invalid offline address.")?;
    let prefix = format!("/api/v1/offline/downloads/{download}/");
    if !crate::server_url::uses_allowed_transport(&url)
        || !url.username().is_empty()
        || url.password().is_some()
        || url.fragment().is_some()
        || !url.path().starts_with(&prefix)
        || url.query_pairs().count() != 1
        || url
            .query_pairs()
            .next()
            .is_none_or(|(key, _)| key != "ticket")
    {
        return Err("Invalid offline address.".into());
    }
    Ok(url)
}

impl Offline {
    pub fn load(app: &AppHandle) -> Result<Self, String> {
        let root = app
            .path()
            .app_local_data_dir()
            .map_err(|_| "Offline storage is unavailable.")?
            .join("offline");
        std::fs::create_dir_all(&root).map_err(|_| "Offline storage is unavailable.")?;
        let mut index: Index = match std::fs::read(root.join("index.json")) {
            Ok(bytes) => serde_json::from_slice(&bytes).unwrap_or_default(),
            Err(_) => Index::default(),
        };
        for entry in &mut index.entries {
            if matches!(entry.state.as_str(), "downloading" | "waiting") {
                entry.state = "waiting".into();
            }
        }
        Ok(Self {
            root,
            index: Mutex::new(index),
            transfers: Mutex::new(HashMap::new()),
            slots: Arc::new(Semaphore::new(PARALLEL_TRANSFERS)),
            app: app.clone(),
        })
    }

    fn folder(&self, item: &str) -> PathBuf {
        self.root.join(item)
    }

    async fn persist(&self, index: &Index) -> Result<(), String> {
        let bytes = serde_json::to_vec(index).map_err(|_| "Offline list could not be saved.")?;
        let temporary = self.root.join("index.json.tmp");
        tokio::fs::write(&temporary, bytes)
            .await
            .map_err(|_| "Offline list could not be saved.")?;
        tokio::fs::rename(&temporary, self.root.join("index.json"))
            .await
            .map_err(|_| "Offline list could not be saved.".into())
    }

    fn announce(&self) {
        let _ = self.app.emit(CHANGED, ());
    }

    async fn modify<T>(&self, change: impl FnOnce(&mut Index) -> T) -> Result<T, String> {
        let mut index = self.index.lock().await;
        let result = change(&mut index);
        self.persist(&index).await?;
        drop(index);
        self.announce();
        Ok(result)
    }

    async fn stop(&self, item: &str) {
        if let Some(handle) = self.transfers.lock().await.remove(item) {
            handle.abort();
        }
    }
}

fn entry_mut<'a>(index: &'a mut Index, item: &str) -> Option<&'a mut Entry> {
    index.entries.iter_mut().find(|entry| entry.item_id == item)
}

#[tauri::command]
pub async fn offline_entries(state: State<'_, Offline>) -> Result<Vec<Entry>, String> {
    Ok(state
        .index
        .lock()
        .await
        .entries
        .iter()
        .map(|entry| Entry {
            artwork: entry.artwork.as_ref().map(|path| {
                state
                    .folder(&entry.item_id)
                    .join(path)
                    .to_string_lossy()
                    .into_owned()
            }),
            ..entry.clone()
        })
        .collect())
}

#[tauri::command]
pub async fn offline_settings(state: State<'_, Offline>) -> Result<Option<Value>, String> {
    Ok(state.index.lock().await.settings.clone())
}

#[tauri::command]
pub async fn offline_update_settings(
    settings: Value,
    state: State<'_, Offline>,
) -> Result<(), String> {
    if !settings.is_object() || settings.to_string().len() > 4096 {
        return Err("Invalid offline settings.".into());
    }
    state.modify(|index| index.settings = Some(settings)).await
}

#[tauri::command]
pub async fn offline_storage(state: State<'_, Offline>) -> Result<Storage, String> {
    let root = state.root.clone();
    tokio::task::spawn_blocking(move || Storage {
        used: storage::measure(&root),
        free: storage::available(&root),
    })
    .await
    .map_err(|_| "Offline storage is unavailable.".into())
}

#[tauri::command]
pub async fn offline_save(
    owner: String,
    download: Download,
    state: State<'_, Offline>,
) -> Result<(), String> {
    let item = identifier(&download.item_id)?;
    let download_id = identifier(&download.id)?;
    if owner.is_empty()
        || owner.len() > 200
        || !matches!(download.delivery.as_str(), "original" | "converted")
    {
        return Err("Invalid offline title.".into());
    }
    if download.state == "ready" {
        let media = download
            .media_url
            .as_deref()
            .ok_or("Invalid offline address.")?;
        validated_url(media, &download_id)?;
        for url in download
            .subtitles
            .iter()
            .map(|subtitle| subtitle.url.as_str())
            .chain(download.artwork_url.as_deref())
        {
            validated_url(url, &download_id)?;
        }
    }
    let replaced = {
        let index = state.index.lock().await;
        index.entries.iter().any(|entry| {
            entry.item_id == item
                && (entry.source_fingerprint != download.source_fingerprint
                    || entry.delivery != download.delivery)
        })
    };
    if replaced {
        state.stop(&item).await;
        let _ = tokio::fs::remove_dir_all(state.folder(&item)).await;
    }
    let complete = state.index.lock().await.entries.iter().any(|entry| {
        entry.item_id == item
            && entry.state == "ready"
            && entry.source_fingerprint == download.source_fingerprint
            && entry.delivery == download.delivery
    });
    let next_state = match download.state.as_str() {
        _ if complete => "ready",
        "ready" => "waiting",
        "failed" => "failed",
        _ => "preparing",
    };
    state
        .modify(|index| {
            let previous = index
                .entries
                .iter()
                .position(|entry| entry.item_id == item)
                .map(|position| index.entries.remove(position));
            let keep = previous.filter(|_| !replaced);
            index.entries.push(Entry {
                item_id: item.clone(),
                download_id: download_id.clone(),
                owner: owner.clone(),
                file_id: download.file_id.clone(),
                source_fingerprint: download.source_fingerprint.clone(),
                delivery: download.delivery.clone(),
                state: next_state.into(),
                received: keep.as_ref().map_or(0, |entry| entry.received),
                size: download.size.or(keep.as_ref().and_then(|entry| entry.size)),
                preparation: download.progress,
                error: download.error.clone(),
                outdated: false,
                reported: keep.as_ref().is_some_and(|entry| entry.reported) && complete,
                added_at: keep
                    .as_ref()
                    .map_or_else(now, |entry| entry.added_at.clone()),
                metadata: download.metadata.clone(),
                progress: keep.as_ref().and_then(|entry| entry.progress.clone()),
                media: keep.as_ref().and_then(|entry| entry.media.clone()),
                subtitles: keep
                    .as_ref()
                    .map_or_else(Vec::new, |entry| entry.subtitles.clone()),
                artwork: keep.as_ref().and_then(|entry| entry.artwork.clone()),
            });
        })
        .await?;
    if next_state == "waiting" {
        state.stop(&item).await;
        let handle = transfer::spawn(state.app.clone(), item.clone(), download_id, download);
        state.transfers.lock().await.insert(item, handle);
    }
    Ok(())
}

#[tauri::command]
pub async fn offline_pause(item_id: String, state: State<'_, Offline>) -> Result<(), String> {
    let item = identifier(&item_id)?;
    state.stop(&item).await;
    state
        .modify(|index| {
            if let Some(entry) = entry_mut(index, &item)
                && entry.state != "ready"
            {
                entry.state = "paused".into();
            }
        })
        .await
}

#[tauri::command]
pub async fn offline_remove(
    item_ids: Vec<String>,
    state: State<'_, Offline>,
) -> Result<(), String> {
    let items = item_ids
        .iter()
        .map(|item| identifier(item))
        .collect::<Result<Vec<_>, _>>()?;
    for item in &items {
        state.stop(item).await;
        let folder = state.folder(item);
        if tokio::fs::try_exists(&folder).await.unwrap_or(false) {
            tokio::fs::remove_dir_all(&folder)
                .await
                .map_err(|_| "Offline files could not be deleted. Close any player using them and try again.")?;
        }
    }
    state
        .modify(|index| {
            index
                .entries
                .retain(|entry| !items.contains(&entry.item_id))
        })
        .await
}

#[tauri::command]
pub async fn offline_update(
    item_id: String,
    change: Change,
    state: State<'_, Offline>,
) -> Result<(), String> {
    let item = identifier(&item_id)?;
    if change
        .progress
        .as_ref()
        .is_some_and(|progress| !progress.is_object() || progress.to_string().len() > 1024)
        || change
            .state
            .as_deref()
            .is_some_and(|state| !matches!(state, "failed" | "paused" | "waiting"))
    {
        return Err("Invalid offline change.".into());
    }
    state
        .modify(|index| {
            if let Some(entry) = entry_mut(index, &item) {
                if let Some(value) = change.outdated {
                    entry.outdated = value;
                }
                if let Some(value) = change.reported {
                    entry.reported = value;
                }
                if let Some(value) = change.progress {
                    entry.progress = Some(value);
                }
                if let Some(value) = change.state {
                    entry.state = value;
                }
                if change.error.is_some() {
                    entry.error = change.error;
                }
                if change.preparation.is_some() {
                    entry.preparation = change.preparation;
                }
            }
        })
        .await
}

#[tauri::command]
pub async fn offline_source(item_id: String, state: State<'_, Offline>) -> Result<Source, String> {
    let item = identifier(&item_id)?;
    let index = state.index.lock().await;
    let entry = index
        .entries
        .iter()
        .find(|entry| entry.item_id == item && entry.state == "ready")
        .ok_or("This title isn't downloaded.")?;
    let folder = state.folder(&item);
    let absolute = |relative: &str| folder.join(relative).to_string_lossy().into_owned();
    let media = entry
        .media
        .as_deref()
        .ok_or("This title isn't downloaded.")?;
    Ok(Source {
        media: absolute(media),
        kind: if entry.delivery == "converted" {
            "hls"
        } else {
            "file"
        },
        subtitles: entry
            .subtitles
            .iter()
            .map(|subtitle| LocalSubtitle {
                path: absolute(&subtitle.path),
                ..subtitle.clone()
            })
            .collect(),
        artwork: entry.artwork.as_deref().map(absolute),
    })
}

pub(crate) fn relative(folder: &Path, path: &Path) -> String {
    path.strip_prefix(folder)
        .unwrap_or(path)
        .to_string_lossy()
        .replace('\\', "/")
}
