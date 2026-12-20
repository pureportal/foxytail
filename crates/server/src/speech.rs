pub mod api;
mod audio;
mod model;
mod recognizer;

use crate::AppState;
use serde::Serialize;
use std::sync::Mutex;
use tokio::{sync::watch, task::AbortHandle};

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, utoipa::ToSchema)]
#[serde(rename_all = "snake_case")]
pub enum SpeechState {
    Off,
    Downloading,
    Ready,
    Failed,
}

#[derive(Debug, Serialize, utoipa::ToSchema)]
#[schema(rename_all = "camelCase")]
pub struct SpeechStatus {
    pub state: SpeechState,
    pub progress: Option<f64>,
    pub download_size: u64,
}

enum Install {
    Idle,
    Downloading {
        progress: watch::Receiver<f64>,
        task: AbortHandle,
    },
    Failed,
}

pub struct Speech {
    install: Mutex<Install>,
    recognizer: recognizer::Recognizer,
}

impl Default for Speech {
    fn default() -> Self {
        Self {
            install: Mutex::new(Install::Idle),
            recognizer: recognizer::Recognizer::default(),
        }
    }
}

impl Speech {
    pub fn status(&self, state: &AppState) -> SpeechStatus {
        let install = self
            .install
            .lock()
            .unwrap_or_else(|error| error.into_inner());
        let (state, progress) = match &*install {
            Install::Downloading { progress, .. } => {
                (SpeechState::Downloading, Some(*progress.borrow()))
            }
            Install::Failed => (SpeechState::Failed, None),
            Install::Idle if model::installed(state) => (SpeechState::Ready, None),
            Install::Idle => (SpeechState::Off, None),
        };
        SpeechStatus {
            state,
            progress,
            download_size: model::DOWNLOAD_SIZE,
        }
    }

    pub fn available(&self, state: &AppState) -> bool {
        self.status(state).state == SpeechState::Ready
    }

    fn enable(&self, state: &AppState) {
        let mut install = self
            .install
            .lock()
            .unwrap_or_else(|error| error.into_inner());
        if matches!(*install, Install::Downloading { .. }) || model::installed(state) {
            return;
        }
        let (sender, progress) = watch::channel(0.0);
        let owner = state.clone();
        let task = tokio::spawn(async move {
            let outcome = model::install(&owner, &sender).await;
            if let Err(error) = &outcome {
                tracing::warn!(error_code = "speech_install_failed", cause = %error, "Speech model download failed");
            }
            let mut install = owner
                .speech
                .install
                .lock()
                .unwrap_or_else(|error| error.into_inner());
            *install = if outcome.is_ok() {
                Install::Idle
            } else {
                Install::Failed
            };
        });
        *install = Install::Downloading {
            progress,
            task: task.abort_handle(),
        };
    }

    async fn disable(&self, state: &AppState) -> anyhow::Result<()> {
        let running = {
            let mut install = self
                .install
                .lock()
                .unwrap_or_else(|error| error.into_inner());
            match std::mem::replace(&mut *install, Install::Idle) {
                Install::Downloading { task, .. } => Some(task),
                _ => None,
            }
        };
        if let Some(task) = running {
            task.abort();
        }
        self.recognizer.unload().await;
        model::remove(state).await
    }
}
