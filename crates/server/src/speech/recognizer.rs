use super::{audio, model};
use anyhow::{Context, Result};
use sherpa_onnx::{OfflineRecognizer, OfflineRecognizerConfig, OfflineTransducerModelConfig};
use std::{
    path::Path,
    sync::{
        Arc,
        atomic::{AtomicU64, Ordering},
    },
    time::Duration,
};
use tokio::sync::Mutex;

const IDLE: Duration = Duration::from_secs(600);
const THREADS: usize = 4;

type Slot = Option<Arc<OfflineRecognizer>>;

#[derive(Default)]
pub(super) struct Recognizer {
    slot: Arc<Mutex<Slot>>,
    uses: Arc<AtomicU64>,
}

fn create(directory: &Path) -> Result<OfflineRecognizer> {
    let path = |name: &str| Some(directory.join(name).to_string_lossy().into_owned());
    let mut config = OfflineRecognizerConfig::default();
    config.model_config.transducer = OfflineTransducerModelConfig {
        encoder: path(model::ENCODER),
        decoder: path(model::DECODER),
        joiner: path(model::JOINER),
    };
    config.model_config.tokens = path(model::TOKENS);
    config.model_config.model_type = Some("nemo_transducer".into());
    config.model_config.num_threads = std::thread::available_parallelism()
        .map_or(1, |threads| threads.get().min(THREADS)) as i32;
    OfflineRecognizer::create(&config).context("Speech model could not be loaded")
}

async fn load(slot: &mut Slot, directory: &Path) -> Result<Arc<OfflineRecognizer>> {
    if let Some(recognizer) = slot {
        return Ok(recognizer.clone());
    }
    let directory = directory.to_owned();
    let recognizer = Arc::new(tokio::task::spawn_blocking(move || create(&directory)).await??);
    *slot = Some(recognizer.clone());
    Ok(recognizer)
}

impl Recognizer {
    fn release_when_idle(&self) {
        let generation = self.uses.fetch_add(1, Ordering::SeqCst) + 1;
        let (slot, uses) = (self.slot.clone(), self.uses.clone());
        tokio::spawn(async move {
            tokio::time::sleep(IDLE).await;
            let mut slot = slot.lock().await;
            if uses.load(Ordering::SeqCst) == generation {
                *slot = None;
            }
        });
    }

    pub(super) async fn prepare(&self, directory: &Path) -> Result<()> {
        let mut slot = self.slot.lock().await;
        load(&mut slot, directory).await?;
        self.release_when_idle();
        Ok(())
    }

    pub(super) async fn transcribe(&self, directory: &Path, samples: Vec<f32>) -> Result<String> {
        let mut slot = self.slot.lock().await;
        let recognizer = load(&mut slot, directory).await?;
        self.release_when_idle();
        let text = tokio::task::spawn_blocking(move || {
            let stream = recognizer.create_stream();
            stream.accept_waveform(audio::SAMPLE_RATE as i32, &samples);
            recognizer.decode(&stream);
            stream.get_result().map(|result| result.text)
        })
        .await?
        .context("Speech model returned no result")?;
        Ok(text.trim().to_owned())
    }

    pub(super) async fn unload(&self) {
        let mut slot = self.slot.lock().await;
        self.uses.fetch_add(1, Ordering::SeqCst);
        *slot = None;
    }
}
