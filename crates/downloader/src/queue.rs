pub use crate::transfer::Wait;
use crate::{
    config::Config,
    space::{Demand, DiskSpace, Forecast},
    transfer::Interrupted,
};
use anyhow::{Result, ensure};
use serde::{Deserialize, Serialize};
use std::{
    collections::{BTreeMap, HashMap},
    path::{Path, PathBuf},
    sync::{
        Arc, RwLock,
        atomic::{AtomicU64, Ordering},
    },
    time::{Duration, Instant},
};
use tokio::sync::{Mutex, Notify};
use uuid::Uuid;

const ACTIVE: [&str; 3] = ["Downloading", "Repairing", "Extracting"];
const FINISHED: [&str; 2] = ["Completed", "Failed"];
const HISTORY_LIMIT: usize = 1000;
const KEEP_FINISHED: u64 = 14 * 24 * 60 * 60;
const FIRST_RETRY: Duration = Duration::from_secs(30);
const LONGEST_RETRY: Duration = Duration::from_secs(15 * 60);
const SPEED_SAMPLE: Duration = Duration::from_secs(1);
const NETWORK_CHECK: Duration = Duration::from_secs(3);
const SPACE_CHECK: Duration = Duration::from_secs(30);

fn now() -> u64 {
    std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map_or(0, |elapsed| elapsed.as_secs())
}

async fn remove_paths(paths: Vec<PathBuf>) {
    for path in paths {
        let removed = if path.is_dir() {
            tokio::fs::remove_dir_all(&path).await
        } else {
            tokio::fs::remove_file(&path).await
        };
        if let Err(error) = removed
            && error.kind() != std::io::ErrorKind::NotFound
        {
            tracing::warn!(error_code = "download_cleanup_failed", cause = %error, "Download files kept");
        }
    }
}

#[derive(Clone, Copy, Debug, Default, PartialEq, Eq, PartialOrd, Ord, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum Priority {
    #[default]
    Normal,
    Low,
}

#[derive(Clone, Serialize, Deserialize)]
pub struct Job {
    pub id: Uuid,
    pub title: String,
    pub category: String,
    pub status: String,
    pub error: Option<String>,
    pub created_at: u64,
    pub manifest: crate::manifest::Manifest,
    pub sealed_password: Option<String>,
    pub downloaded_bytes: u64,
    pub speed: f64,
    #[serde(default)]
    pub priority: Priority,
    #[serde(skip)]
    pub waiting: Option<Wait>,
}

impl Job {
    pub fn folder(&self, root: &Path) -> PathBuf {
        let folder = self.root(root);
        if self.title.strip_prefix("foxytail-").is_some_and(|value| {
            Uuid::parse_str(value).is_ok_and(|id| id.hyphenated().to_string() == value)
        }) {
            folder.join(&self.title)
        } else {
            folder
        }
    }

    fn root(&self, data_directory: &Path) -> PathBuf {
        data_directory.join("complete").join(self.id.to_string())
    }

    fn cache(&self, data_directory: &Path) -> PathBuf {
        self.folder(data_directory).with_extension("articles")
    }

    fn files(&self, data_directory: &Path) -> Vec<PathBuf> {
        vec![self.root(data_directory), self.cache(data_directory)]
    }

    fn size(&self) -> u64 {
        self.manifest
            .files
            .iter()
            .flat_map(|file| &file.segments)
            .map(|segment| segment.bytes)
            .sum()
    }
}

#[derive(Default, Serialize, Deserialize)]
pub struct QueueState {
    pub paused: bool,
    pub jobs: BTreeMap<Uuid, Job>,
}

#[derive(Clone, Debug, Serialize)]
pub struct Snapshot {
    pub id: Uuid,
    pub title: String,
    pub status: String,
    pub percentage: f64,
    pub storage: Option<PathBuf>,
    pub error: Option<String>,
    pub size: u64,
    pub downloaded: u64,
    pub speed: f64,
    pub waiting: Option<Wait>,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Control {
    Pause,
    Resume,
    Retry,
    Remove,
}

struct Retry {
    attempts: u32,
    after: Instant,
}

enum Next {
    Job(Box<Job>),
    Wait(Option<Duration>),
}

struct Speed {
    sampled_at: Instant,
    received: u64,
    bytes_per_second: f64,
}

impl Speed {
    fn new() -> Self {
        Self {
            sampled_at: Instant::now(),
            received: 0,
            bytes_per_second: 0.0,
        }
    }

    fn sample(&mut self, received: u64, interval: Duration) -> f64 {
        let elapsed = self.sampled_at.elapsed();
        if elapsed >= interval {
            let current = received.saturating_sub(self.received) as f64 / elapsed.as_secs_f64();
            self.bytes_per_second = if self.bytes_per_second == 0.0 {
                current
            } else {
                self.bytes_per_second * 0.6 + current * 0.4
            };
            self.sampled_at = Instant::now();
            self.received = received;
        }
        self.bytes_per_second
    }
}

pub struct Store {
    _lock: std::fs::File,
    data_directory: PathBuf,
    config: RwLock<Arc<Config>>,
    generation: AtomicU64,
    retries: std::sync::Mutex<HashMap<Uuid, Retry>>,
    pub state: Mutex<QueueState>,
    pub changed: Notify,
}

impl Store {
    pub async fn open(config: Config) -> Result<Arc<Self>> {
        config.validate()?;
        tokio::fs::create_dir_all(&config.data_directory).await?;
        let lock = std::fs::OpenOptions::new()
            .create(true)
            .truncate(false)
            .write(true)
            .open(config.data_directory.join(".lock"))?;
        lock.try_lock()?;
        let path = config.data_directory.join("queue.json");
        let mut state: QueueState = match tokio::fs::read(&path).await {
            Ok(bytes) => serde_json::from_slice(&bytes)?,
            Err(error) if error.kind() == std::io::ErrorKind::NotFound => QueueState::default(),
            Err(error) => return Err(error.into()),
        };
        for job in state.jobs.values_mut() {
            if ACTIVE.contains(&job.status.as_str()) {
                job.status = "Queued".into();
            }
            job.speed = 0.0;
        }
        Ok(Arc::new(Self {
            _lock: lock,
            data_directory: config.data_directory.clone(),
            config: RwLock::new(Arc::new(config)),
            generation: AtomicU64::new(0),
            retries: std::sync::Mutex::new(HashMap::new()),
            state: Mutex::new(state),
            changed: Notify::new(),
        }))
    }

    pub fn config(&self) -> Arc<Config> {
        self.config
            .read()
            .unwrap_or_else(|poisoned| poisoned.into_inner())
            .clone()
    }

    pub fn reconfigure(&self, config: Config) -> Result<()> {
        config.validate()?;
        ensure!(
            config.data_directory == self.data_directory,
            "The download folder cannot change while downloading"
        );
        *self
            .config
            .write()
            .unwrap_or_else(|poisoned| poisoned.into_inner()) = Arc::new(config);
        self.generation.fetch_add(1, Ordering::AcqRel);
        self.retries().clear();
        self.changed.notify_one();
        Ok(())
    }

    pub fn keep_free(&self, bytes: u64) {
        let mut config = self
            .config
            .write()
            .unwrap_or_else(|poisoned| poisoned.into_inner());
        if config.keep_free == bytes {
            return;
        }
        *config = Arc::new(Config {
            keep_free: bytes,
            ..Config::clone(&config)
        });
        drop(config);
        self.changed.notify_one();
    }

    pub fn connected(&self) -> bool {
        self.config().network.ready()
    }

    fn retries(&self) -> std::sync::MutexGuard<'_, HashMap<Uuid, Retry>> {
        self.retries
            .lock()
            .unwrap_or_else(|poisoned| poisoned.into_inner())
    }

    fn postpone(&self, id: Uuid) {
        let mut retries = self.retries();
        let retry = retries.entry(id).or_insert(Retry {
            attempts: 0,
            after: Instant::now(),
        });
        retry.attempts += 1;
        retry.after = Instant::now()
            + FIRST_RETRY
                .saturating_mul(1 << (retry.attempts - 1).min(5))
                .min(LONGEST_RETRY);
    }

    fn prune(&self, state: &mut QueueState, room: usize) {
        let expired = now().saturating_sub(KEEP_FINISHED);
        let mut finished: Vec<(u64, Uuid)> = state
            .jobs
            .values()
            .filter(|job| FINISHED.contains(&job.status.as_str()))
            .map(|job| (job.created_at, job.id))
            .collect();
        finished.sort();
        let excess = (state.jobs.len() + room).saturating_sub(HISTORY_LIMIT);
        let pruned: Vec<Job> = finished
            .into_iter()
            .enumerate()
            .filter(|(index, (created_at, _))| *index < excess || *created_at < expired)
            .filter_map(|(_, (_, id))| state.jobs.remove(&id))
            .collect();
        for job in pruned {
            self.retries().remove(&job.id);
            tokio::spawn(remove_paths(job.files(&self.data_directory)));
        }
    }

    pub async fn sweep(&self) -> Result<()> {
        let state = self.state.lock().await;
        let mut leftovers = Vec::new();
        let mut entries = match tokio::fs::read_dir(self.data_directory.join("complete")).await {
            Ok(entries) => entries,
            Err(error) if error.kind() == std::io::ErrorKind::NotFound => return Ok(()),
            Err(error) => return Err(error.into()),
        };
        while let Some(entry) = entries.next_entry().await? {
            let name = entry.file_name();
            let Some(id) = name
                .to_str()
                .map(|name| name.strip_suffix(".articles").unwrap_or(name))
                .and_then(|id| Uuid::parse_str(id).ok())
            else {
                continue;
            };
            if state.jobs.get(&id).is_none_or(|job| job.status == "Failed") {
                leftovers.push(entry.path());
            }
        }
        leftovers.extend(
            state
                .jobs
                .values()
                .filter(|job| job.status == "Completed")
                .map(|job| job.cache(&self.data_directory)),
        );
        remove_paths(leftovers).await;
        Ok(())
    }

    pub async fn save(&self, state: &QueueState) -> Result<()> {
        use tokio::io::AsyncWriteExt;
        let temporary = self.data_directory.join("queue.json.next");
        let mut file = tokio::fs::File::create(&temporary).await?;
        file.write_all(&serde_json::to_vec(state)?).await?;
        file.sync_all().await?;
        drop(file);
        tokio::fs::rename(temporary, self.data_directory.join("queue.json")).await?;
        Ok(())
    }

    pub async fn submit(
        &self,
        nzb: &str,
        title: Option<String>,
        category: String,
        password: Option<String>,
        priority: Priority,
    ) -> Result<Uuid> {
        let mut manifest = crate::manifest::parse(nzb)?;
        let password = password.or(manifest.password.take());
        ensure!(
            password.as_ref().is_none_or(
                |password| password.len() <= 1024 && !password.chars().any(char::is_control)
            ),
            "Invalid archive password"
        );
        let sealed_password = password
            .as_deref()
            .map(|value| crate::secrets::encrypt(value, &self.config().archive_key))
            .transpose()?;
        let title = title
            .or_else(|| manifest.title.clone())
            .unwrap_or_else(|| "Download".into());
        ensure!(
            !title.trim().is_empty() && title.len() <= 1024 && !title.chars().any(char::is_control),
            "Invalid title"
        );
        ensure!(
            category.len() <= 128 && !category.chars().any(char::is_control),
            "Invalid category"
        );
        let mut state = self.state.lock().await;
        self.prune(&mut state, 1);
        ensure!(
            state.jobs.len() < HISTORY_LIMIT,
            "The download queue is full"
        );
        let id = Uuid::new_v4();
        state.jobs.insert(
            id,
            Job {
                id,
                title,
                category,
                status: "Queued".into(),
                error: None,
                created_at: now(),
                manifest,
                sealed_password,
                downloaded_bytes: 0,
                speed: 0.0,
                priority,
                waiting: None,
            },
        );
        if let Err(error) = self.save(&state).await {
            state.jobs.remove(&id);
            return Err(error);
        }
        self.changed.notify_one();
        Ok(id)
    }

    pub async fn snapshots(&self) -> Vec<Snapshot> {
        let state = self.state.lock().await;
        state
            .jobs
            .values()
            .map(|job| {
                let size = job.size();
                let percentage = if job.status == "Completed" {
                    100.0
                } else {
                    (job.downloaded_bytes as f64 / size.max(1) as f64 * 100.0).min(99.9)
                };
                Snapshot {
                    id: job.id,
                    title: job.title.clone(),
                    status: job.status.clone(),
                    percentage,
                    storage: (job.status == "Completed").then(|| job.folder(&self.data_directory)),
                    error: job.error.clone(),
                    size,
                    downloaded: job.downloaded_bytes.min(size),
                    speed: job.speed,
                    waiting: job.waiting,
                }
            })
            .collect()
    }

    pub async fn control(&self, id: Uuid, control: Control) -> Result<()> {
        let mut state = self.state.lock().await;
        let job = state
            .jobs
            .get_mut(&id)
            .ok_or_else(|| anyhow::anyhow!("Unknown download"))?;
        match control {
            Control::Pause => {
                ensure!(
                    job.status == "Queued" || ACTIVE.contains(&job.status.as_str()),
                    "Only waiting or running downloads can be paused"
                );
                job.status = "Paused".into();
                job.speed = 0.0;
            }
            Control::Resume => {
                ensure!(
                    job.status == "Paused",
                    "Only paused downloads can be resumed"
                );
                job.status = "Queued".into();
                job.error = None;
                job.waiting = None;
            }
            Control::Retry => {
                ensure!(
                    job.status == "Failed",
                    "Only failed downloads can be retried"
                );
                job.status = "Queued".into();
                job.error = None;
                job.waiting = None;
            }
            Control::Remove => {
                let active = ACTIVE.contains(&job.status.as_str());
                let paths = job.files(&self.data_directory);
                state.jobs.remove(&id);
                if !active {
                    tokio::spawn(remove_paths(paths));
                }
            }
        }
        if control != Control::Pause {
            self.retries().remove(&id);
        }
        self.save(&state).await?;
        self.changed.notify_one();
        Ok(())
    }

    async fn measure(&self, jobs: &[&Job]) -> Result<(DiskSpace, Vec<Demand>)> {
        let disk_space = self.config().disk_space;
        let data_directory = self.data_directory.clone();
        let jobs: Vec<(u64, [PathBuf; 2])> = jobs
            .iter()
            .map(|job| {
                (
                    job.size(),
                    [job.folder(&data_directory), job.cache(&data_directory)],
                )
            })
            .collect();
        tokio::task::spawn_blocking(move || {
            let demands = jobs
                .into_iter()
                .map(|(size, paths)| Demand {
                    size,
                    stored: paths
                        .iter()
                        .map(|path| crate::space::stored_bytes(path))
                        .sum(),
                })
                .collect();
            disk_space(&data_directory).map(|space| (space, demands))
        })
        .await?
    }

    pub async fn forecast(&self) -> Result<Forecast> {
        let state = self.state.lock().await;
        let mut jobs: Vec<&Job> = state
            .jobs
            .values()
            .filter(|job| job.status == "Queued" || ACTIVE.contains(&job.status.as_str()))
            .collect();
        jobs.sort_by_key(|job| {
            (
                !ACTIVE.contains(&job.status.as_str()),
                job.priority,
                job.created_at,
                job.id,
            )
        });
        let (space, demands) = self.measure(&jobs).await?;
        Ok(crate::space::forecast(
            space,
            self.config().keep_free,
            demands,
        ))
    }

    async fn next(&self) -> Result<Next> {
        let mut state = self.state.lock().await;
        self.prune(&mut state, 0);
        if state.paused {
            return Ok(Next::Wait(None));
        }
        let now = Instant::now();
        let mut wait: Option<Duration> = None;
        let mut ready: Vec<&Job> = Vec::new();
        {
            let retries = self.retries();
            for job in state.jobs.values().filter(|job| job.status == "Queued") {
                match retries.get(&job.id) {
                    Some(retry) if retry.after > now => {
                        let remaining = retry.after - now;
                        wait = Some(wait.map_or(remaining, |current| current.min(remaining)));
                    }
                    _ => ready.push(job),
                }
            }
        }
        ready.sort_by_key(|job| (job.priority, job.created_at, job.id));
        let (space, demands) = match self.measure(&ready).await {
            Ok(measured) => measured,
            Err(error) => {
                tracing::warn!(error_code = "download_space_unknown", cause = %error, "Free download space unknown");
                return Ok(Next::Wait(Some(SPACE_CHECK)));
            }
        };
        let ready: Vec<Uuid> = ready.iter().map(|job| job.id).collect();
        let room = space.room(self.config().keep_free);
        let mut next = None;
        for (id, demand) in ready.into_iter().zip(demands) {
            let fits = demand.peak() <= room;
            if fits && next.is_none() {
                next = Some(id);
            }
            if let Some(job) = state.jobs.get_mut(&id) {
                job.waiting = (!fits).then_some(Wait::DiskSpace);
            }
            if !fits {
                wait = Some(wait.map_or(SPACE_CHECK, |current| current.min(SPACE_CHECK)));
            }
        }
        let Some(job) = next.and_then(|id| state.jobs.get_mut(&id)) else {
            return Ok(Next::Wait(wait));
        };
        job.status = "Downloading".into();
        let job = job.clone();
        if let Err(error) = self.save(&state).await {
            if let Some(current) = state.jobs.get_mut(&job.id) {
                current.status = "Queued".into();
            }
            return Err(error);
        }
        Ok(Next::Job(Box::new(job)))
    }

    async fn finish(&self, job: &Job, downloaded: u64, result: Option<Result<()>>) -> Result<()> {
        let mut state = self.state.lock().await;
        match state.jobs.get_mut(&job.id) {
            Some(current) if ACTIVE.contains(&current.status.as_str()) => {
                current.downloaded_bytes = downloaded;
                current.speed = 0.0;
                current.waiting = None;
                match result {
                    Some(Ok(())) => {
                        current.status = "Completed".into();
                        current.error = None;
                        self.retries().remove(&job.id);
                    }
                    Some(Err(error)) if error.is::<Interrupted>() => {
                        current.status = "Queued".into();
                        current.waiting =
                            error.downcast_ref::<Interrupted>().map(|cause| cause.wait);
                        current.error = Some(error.to_string());
                        self.postpone(job.id);
                    }
                    Some(Err(error)) => {
                        current.status = "Failed".into();
                        current.error = Some(format!("{error:#}"));
                        self.retries().remove(&job.id);
                    }
                    None => current.status = "Queued".into(),
                }
            }
            Some(_) => {}
            None => {
                tokio::spawn(remove_paths(job.files(&self.data_directory)));
            }
        }
        self.save(&state).await
    }

    async fn short_of_space(&self) -> Result<bool> {
        let config = self.config();
        let disk_space = config.disk_space;
        let data_directory = self.data_directory.clone();
        let space = tokio::task::spawn_blocking(move || disk_space(&data_directory)).await??;
        Ok(space.available < config.keep_free)
    }

    fn outranked(&self, state: &QueueState, job: &Job) -> bool {
        let now = Instant::now();
        let retries = self.retries();
        state.jobs.values().any(|other| {
            other.status == "Queued"
                && other.priority < job.priority
                && retries
                    .get(&other.id)
                    .is_none_or(|retry| retry.after <= now)
        })
    }

    pub async fn work(self: Arc<Self>) {
        loop {
            if let Err(error) = self.process_next().await {
                tracing::warn!(error_code = "download_queue_failed", cause = %error, "Download queue paused");
                tokio::select! {_ = self.changed.notified()=>{}, _ = tokio::time::sleep(SPACE_CHECK)=>{}}
            }
        }
    }

    async fn process_next(&self) -> Result<()> {
        if !self.connected() {
            tokio::select! {_ = self.changed.notified()=>{}, _ = tokio::time::sleep(NETWORK_CHECK)=>{}}
            return Ok(());
        }
        let job = match self.next().await? {
            Next::Job(job) => job,
            Next::Wait(None) => {
                self.changed.notified().await;
                return Ok(());
            }
            Next::Wait(Some(delay)) => {
                tokio::select! {_ = self.changed.notified()=>{}, _ = tokio::time::sleep(delay)=>{}}
                return Ok(());
            }
        };
        let config = self.config();
        let password = match job
            .sealed_password
            .as_deref()
            .map(|value| crate::secrets::decrypt(value, &config.archive_key))
            .transpose()
        {
            Ok(password) => password,
            Err(error) => return self.finish(&job, 0, Some(Err(error))).await,
        };
        let generation = self.generation.load(Ordering::Acquire);
        let folder = job.folder(&self.data_directory);
        let mut speed = Speed::new();
        let (progress, mut updates) = tokio::sync::watch::channel(crate::engine::Progress {
            downloaded_bytes: 0,
            received_bytes: 0,
            total_bytes: job.size(),
            stage: "Downloading",
        });
        let mut download = Box::pin(crate::engine::download(
            &job.manifest,
            &config,
            &folder,
            progress,
            password.as_deref(),
        ));
        let mut network_check = tokio::time::interval(NETWORK_CHECK);
        network_check.set_missed_tick_behavior(tokio::time::MissedTickBehavior::Skip);
        network_check.tick().await;
        let result = loop {
            tokio::select! {
                result = &mut download => break Some(result),
                changed = updates.changed() => {
                    if changed.is_ok() {
                        let progress = updates.borrow_and_update().clone();
                        let bytes_per_second = speed.sample(progress.received_bytes, SPEED_SAMPLE);
                        let mut state = self.state.lock().await;
                        if let Some(current) = state.jobs.get_mut(&job.id)
                            && ACTIVE.contains(&current.status.as_str()) {
                            current.status = progress.stage.into();
                            if progress.downloaded_bytes > current.downloaded_bytes {
                                current.error = None;
                                current.waiting = None;
                            }
                            current.downloaded_bytes = progress.downloaded_bytes;
                            current.speed = if progress.stage == "Downloading" { bytes_per_second } else { 0.0 };
                        }
                    }
                }
                _ = self.changed.notified() => {
                    let state = self.state.lock().await;
                    let stopped = state.paused
                        || self.generation.load(Ordering::Acquire) != generation
                        || state.jobs.get(&job.id).is_none_or(|job| !ACTIVE.contains(&job.status.as_str()))
                        || (updates.borrow().stage == "Downloading" && self.outranked(&state, &job));
                    if stopped { break None; }
                }
                _ = network_check.tick() => {
                    if !config.network.ready() { break None; }
                    match self.short_of_space().await {
                        Ok(true) => break Some(Err(Interrupted { wait: Wait::DiskSpace, message: "Not enough free disk space".into() }.into())),
                        Ok(false) => {}
                        Err(error) => tracing::warn!(error_code = "download_space_unknown", cause = %error, "Free download space unknown"),
                    }
                    let bytes_per_second = speed.sample(updates.borrow().received_bytes, NETWORK_CHECK);
                    if let Some(current) = self.state.lock().await.jobs.get_mut(&job.id)
                        && current.status == "Downloading" {
                        current.speed = bytes_per_second;
                    }
                }
            }
        };
        let downloaded = updates.borrow().downloaded_bytes;
        drop(download);
        if let Some(Err(error)) = &result
            && !error.is::<Interrupted>()
        {
            remove_paths(job.files(&self.data_directory)).await;
        }
        self.finish(&job, downloaded, result).await
    }
}

#[cfg(test)]
mod tests;
