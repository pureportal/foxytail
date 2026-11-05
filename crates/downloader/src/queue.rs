use anyhow::{Result, ensure};
use serde::{Deserialize, Serialize};
use std::{collections::BTreeMap, sync::Arc};
use tokio::sync::{Mutex, Notify};
use uuid::Uuid;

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
}

impl Job {
    pub fn folder(&self, root: &std::path::Path) -> std::path::PathBuf {
        let folder = root.join("complete").join(self.id.to_string());
        if self.title.strip_prefix("foxytail-").is_some_and(|value| {
            Uuid::parse_str(value).is_ok_and(|id| id.hyphenated().to_string() == value)
        }) {
            folder.join(&self.title)
        } else {
            folder
        }
    }
}

#[derive(Default, Serialize, Deserialize)]
pub struct QueueState {
    pub paused: bool,
    pub jobs: BTreeMap<Uuid, Job>,
}

pub struct Store {
    _lock: std::fs::File,
    pub config: crate::config::Config,
    pub state: Mutex<QueueState>,
    pub changed: Notify,
    pub restart: Notify,
    pub reload_requested: std::sync::atomic::AtomicBool,
    pub config_file: Option<std::path::PathBuf>,
}

impl Store {
    pub async fn open(config: crate::config::Config) -> Result<Arc<Self>> {
        Self::open_inner(config, None).await
    }
    pub async fn managed(
        config: crate::config::Config,
        path: std::path::PathBuf,
    ) -> Result<Arc<Self>> {
        Self::open_inner(config, Some(path)).await
    }
    async fn open_inner(
        config: crate::config::Config,
        config_file: Option<std::path::PathBuf>,
    ) -> Result<Arc<Self>> {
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
            if matches!(
                job.status.as_str(),
                "Downloading" | "Repairing" | "Extracting"
            ) {
                job.status = "Queued".into();
                job.speed = 0.0;
            }
        }
        Ok(Arc::new(Self {
            _lock: lock,
            config,
            state: Mutex::new(state),
            changed: Notify::new(),
            restart: Notify::new(),
            reload_requested: std::sync::atomic::AtomicBool::new(false),
            config_file,
        }))
    }
    pub async fn save(&self, state: &QueueState) -> Result<()> {
        use tokio::io::AsyncWriteExt;
        let temporary = self.config.data_directory.join("queue.json.next");
        let mut file = tokio::fs::File::create(&temporary).await?;
        file.write_all(&serde_json::to_vec(state)?).await?;
        file.sync_all().await?;
        drop(file);
        tokio::fs::rename(temporary, self.config.data_directory.join("queue.json")).await?;
        Ok(())
    }
    pub async fn submit(
        &self,
        nzb: &str,
        title: Option<String>,
        category: String,
        paused: bool,
        password: Option<String>,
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
            .map(|value| crate::secrets::encrypt(value, &self.config.api_key))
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
        ensure!(state.jobs.len() < 1000, "Queue/history limit reached");
        let id = Uuid::new_v4();
        state.jobs.insert(
            id,
            Job {
                id,
                title,
                category,
                status: if paused { "Paused" } else { "Queued" }.into(),
                error: None,
                created_at: std::time::SystemTime::now()
                    .duration_since(std::time::UNIX_EPOCH)?
                    .as_secs(),
                manifest,
                sealed_password,
                downloaded_bytes: 0,
                speed: 0.0,
            },
        );
        if let Err(error) = self.save(&state).await {
            state.jobs.remove(&id);
            return Err(error);
        }
        self.changed.notify_one();
        Ok(id)
    }
    pub async fn work(self: Arc<Self>) -> Result<()> {
        loop {
            if !crate::vpn::ready(&self.config).await {
                tokio::select! {_ = self.changed.notified()=>{}, _ = tokio::time::sleep(std::time::Duration::from_secs(3))=>{}}
                continue;
            }
            let next = {
                let mut state = self.state.lock().await;
                let next = if state.paused {
                    None
                } else {
                    state
                        .jobs
                        .values()
                        .filter(|job| job.status == "Queued")
                        .min_by_key(|job| (job.created_at, job.id))
                        .cloned()
                };
                if let Some(job) = &next {
                    state.jobs.get_mut(&job.id).unwrap().status = "Downloading".into();
                    self.save(&state).await?;
                }
                next
            };
            let Some(job) = next else {
                self.changed.notified().await;
                continue;
            };
            let folder = job.folder(&self.config.data_directory);
            let started = std::time::Instant::now();
            let total_bytes = job
                .manifest
                .files
                .iter()
                .flat_map(|file| &file.segments)
                .map(|segment| segment.bytes)
                .sum();
            let (progress, mut updates) = tokio::sync::watch::channel(crate::engine::Progress {
                downloaded_bytes: 0,
                received_bytes: 0,
                total_bytes,
                stage: "Downloading",
            });
            let password = job
                .sealed_password
                .as_deref()
                .map(|value| crate::secrets::decrypt(value, &self.config.api_key))
                .transpose()?;
            let download = crate::engine::download(
                &job.manifest,
                &self.config,
                &folder,
                progress,
                password.as_deref(),
            );
            tokio::pin!(download);
            let mut vpn_tick = tokio::time::interval(std::time::Duration::from_secs(3));
            vpn_tick.set_missed_tick_behavior(tokio::time::MissedTickBehavior::Skip);
            vpn_tick.tick().await;
            let result = loop {
                tokio::select! {
                    result = &mut download => break Some(result),
                    changed = updates.changed() => {
                        if changed.is_ok() {
                            let progress=updates.borrow_and_update().clone();
                            let mut state=self.state.lock().await;
                            if let Some(current)=state.jobs.get_mut(&job.id)
                                && matches!(current.status.as_str(),"Downloading"|"Repairing"|"Extracting") {
                                current.status=progress.stage.into();
                                current.downloaded_bytes=progress.downloaded_bytes;
                                current.speed=progress.received_bytes as f64 / started.elapsed().as_secs_f64().max(0.25);
                            }
                        }
                    }
                    _ = self.changed.notified() => {
                        let state = self.state.lock().await;
                        if state.paused || state.jobs.get(&job.id).is_none_or(|job|!matches!(job.status.as_str(),"Downloading"|"Repairing"|"Extracting")) {break None;}
                    }
                    _ = vpn_tick.tick(), if self.config.vpn_health.is_some() => {
                        if !crate::vpn::ready(&self.config).await {break None;}
                    }
                }
            };
            let mut state = self.state.lock().await;
            if let Some(current) = state.jobs.get_mut(&job.id)
                && matches!(
                    current.status.as_str(),
                    "Downloading" | "Repairing" | "Extracting"
                )
            {
                current.downloaded_bytes = updates.borrow().downloaded_bytes;
                current.speed = 0.0;
                match result {
                    Some(Ok(())) => {
                        current.status = "Completed".into();
                        current.speed = 0.0;
                    }
                    Some(Err(error)) => {
                        current.status = "Failed".into();
                        current.error = Some(error.to_string());
                    }
                    None => current.status = "Queued".into(),
                }
            }
            self.save(&state).await?;
        }
    }
}
