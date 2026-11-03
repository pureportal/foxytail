use foxytail_discovery::Candidate;
use std::{
    sync::{
        Arc, Mutex,
        atomic::{AtomicBool, Ordering},
    },
    time::Duration,
};
use tauri::State;

#[derive(Clone, Default)]
pub struct Discovery(Arc<Mutex<Option<Search>>>);

#[derive(Clone)]
struct Search {
    cancelled: Arc<AtomicBool>,
    finished: tokio::sync::watch::Receiver<bool>,
}

impl Discovery {
    pub fn cancel(&self) -> Result<(), String> {
        if let Some(search) = self.0.lock().map_err(|_| "discovery_unavailable")?.as_ref() {
            search.cancelled.store(true, Ordering::Release);
        }
        Ok(())
    }
}

#[tauri::command]
pub async fn discover_servers(state: State<'_, Discovery>) -> Result<Vec<Candidate>, String> {
    let cancelled = Arc::new(AtomicBool::new(false));
    let (finished, completion) = tokio::sync::watch::channel(false);
    {
        let mut active = state
            .inner()
            .0
            .lock()
            .map_err(|_| "discovery_unavailable")?;
        if active.is_some() {
            return Err("discovery_busy".into());
        }
        *active = Some(Search {
            cancelled: cancelled.clone(),
            finished: completion,
        });
    }
    let work = cancelled.clone();
    let result = tauri::async_runtime::spawn_blocking(move || {
        foxytail_discovery::browse(Duration::from_secs(12), None, &work)
    })
    .await;
    {
        let mut active = state
            .inner()
            .0
            .lock()
            .map_err(|_| "discovery_unavailable")?;
        if active
            .as_ref()
            .is_some_and(|value| Arc::ptr_eq(&value.cancelled, &cancelled))
        {
            *active = None;
        }
    }
    finished.send_replace(true);
    if cancelled.load(Ordering::Acquire) {
        return Err("discovery_cancelled".into());
    }
    result
        .map_err(|_| "discovery_unavailable")?
        .map_err(|_| "discovery_unavailable".into())
}

#[tauri::command]
pub async fn cancel_server_discovery(state: State<'_, Discovery>) -> Result<(), String> {
    let search = state
        .inner()
        .0
        .lock()
        .map_err(|_| "discovery_unavailable")?
        .clone();
    if let Some(mut search) = search {
        search.cancelled.store(true, Ordering::Release);
        tokio::time::timeout(
            Duration::from_secs(3),
            search.finished.wait_for(|finished| *finished),
        )
        .await
        .map_err(|_| "discovery_unavailable")?
        .map_err(|_| "discovery_unavailable")?;
    }
    Ok(())
}
