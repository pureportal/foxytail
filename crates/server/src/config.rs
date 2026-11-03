use anyhow::{Context, Result, ensure};
use sqlx::postgres::PgConnectOptions;
use std::{env, path::PathBuf};
use url::Url;

#[derive(Clone)]
pub struct Config {
    pub listen: String,
    pub public_url: Url,
    pub data_root: PathBuf,
    pub library_roots: Vec<PathBuf>,
    pub download_roots: Vec<PathBuf>,
    pub artwork_root: PathBuf,
    pub web_root: PathBuf,
    pub database: PgConnectOptions,
    pub schema: String,
    pub redis_url: String,
    pub master_key: [u8; 32],
    pub local_http: bool,
    pub ffprobe: String,
    pub ffmpeg: String,
    pub encoder: Option<String>,
    pub cpu_transcode: bool,
    pub auto_migrate: bool,
    pub password_min_length: usize,
    pub cache: CacheConfig,
    pub artwork_max_bytes: u64,
    pub release_history_days: u32,
}
#[derive(Clone)]
pub struct CacheConfig {
    pub max_bytes: u64,
    pub min_free_bytes: u64,
    pub retention_seconds: u64,
}
pub fn secret(name: &str) -> Result<String> {
    if let Ok(file) = env::var(format!("{name}_FILE")) {
        let contents = std::fs::read_to_string(file)?;
        return Ok(contents
            .strip_prefix('\u{feff}')
            .unwrap_or(&contents)
            .trim()
            .to_owned());
    }
    env::var(name).with_context(|| format!("Set {name} or {name}_FILE"))
}
fn configured_paths(name: &str) -> Vec<PathBuf> {
    env::var_os(name)
        .map(|paths| {
            env::split_paths(&paths)
                .filter(|path| !path.as_os_str().is_empty())
                .collect()
        })
        .unwrap_or_default()
}
fn value(name: &str, default: &str) -> String {
    env::var(name).unwrap_or_else(|_| default.to_owned())
}
impl Config {
    pub fn artwork_directory(&self) -> PathBuf {
        self.data_root.join(&self.artwork_root)
    }

    pub(crate) fn allows_client_origin(&self, origin: &str) -> bool {
        origin == self.public_url.origin().ascii_serialization()
            || matches!(origin, "http://tauri.localhost" | "https://tauri.localhost")
            || (cfg!(debug_assertions)
                && self.local_http
                && matches!(
                    origin,
                    "http://127.0.0.1:43991" | "http://127.0.0.1:43992" | "http://127.0.0.1:43993"
                ))
    }

    pub fn load() -> Result<Self> {
        let release_history_days = value("MEDIA_RELEASE_HISTORY_DAYS", "30")
            .parse::<u32>()
            .context("MEDIA_RELEASE_HISTORY_DAYS must be an integer between 1 and 3650")?;
        ensure!(
            (1..=3650).contains(&release_history_days),
            "MEDIA_RELEASE_HISTORY_DAYS must be an integer between 1 and 3650"
        );
        let password_min_length = value("MEDIA_PASSWORD_MIN_LENGTH", "6")
            .parse::<usize>()
            .context("MEDIA_PASSWORD_MIN_LENGTH must be an integer between 1 and 1024")?;
        ensure!(
            (1..=1024).contains(&password_min_length),
            "MEDIA_PASSWORD_MIN_LENGTH must be an integer between 1 and 1024"
        );
        let local_http = value("MEDIA_ALLOW_LOCAL_HTTP", "false") == "true";
        let public_url = Url::parse(&value("MEDIA_PUBLIC_BASE_URL", "https://localhost"))?;
        ensure!(
            public_url.username().is_empty()
                && public_url.password().is_none()
                && public_url.query().is_none()
                && public_url.fragment().is_none()
                && public_url.path() == "/",
            "Public URL must be an origin without credentials"
        );
        ensure!(
            public_url.scheme() == "https"
                || (local_http
                    && public_url.scheme() == "http"
                    && matches!(
                        public_url.host_str(),
                        Some("localhost" | "127.0.0.1" | "[::1]")
                    )),
            "HTTPS is required; local HTTP is limited to loopback"
        );
        let master_key: [u8; 32] = hex::decode(secret("MEDIA_MASTER_KEY")?)?
            .try_into()
            .map_err(|_| anyhow::anyhow!("MEDIA_MASTER_KEY must contain 32 hex-encoded bytes"))?;
        let schema = value("MEDIA_DB_SCHEMA", "foxytail");
        ensure!(
            !schema.is_empty()
                && schema.len() <= 63
                && schema
                    .bytes()
                    .all(|c| c.is_ascii_lowercase() || c.is_ascii_digit() || c == b'_')
                && schema.as_bytes()[0].is_ascii_lowercase(),
            "Invalid database schema"
        );
        let database = PgConnectOptions::new()
            .host(&value("DB_HOST", "localhost"))
            .port(value("DB_PORT", "5432").parse()?)
            .database(&value("DB_NAME", "foxytail"))
            .username(&value("DB_USERNAME", "foxytail_app"))
            .password(&secret("DB_PASSWORD")?);
        let mut redis_url = Url::parse(&format!(
            "redis://{}:{}/",
            value("REDIS_HOST", "localhost"),
            value("REDIS_PORT", "6379")
        ))?;
        redis_url
            .set_password(Some(&secret("REDIS_PASSWORD")?))
            .map_err(|_| anyhow::anyhow!("Invalid Redis address"))?;
        let cache = CacheConfig {
            max_bytes: value("MEDIA_CACHE_MAX_BYTES", "21474836480").parse()?,
            min_free_bytes: value("MEDIA_CACHE_MIN_FREE_BYTES", "268435456").parse()?,
            retention_seconds: value("MEDIA_CACHE_RETENTION_SECONDS", "86400").parse()?,
        };
        ensure!(
            cache.max_bytes >= 1_048_576 && cache.max_bytes <= i64::MAX as u64,
            "Invalid cache size"
        );
        ensure!(
            cache.min_free_bytes <= i64::MAX as u64,
            "Invalid cache free-space reserve"
        );
        ensure!(
            (60..=2_592_000).contains(&cache.retention_seconds),
            "Invalid cache retention"
        );
        let artwork_max_bytes = value("MEDIA_ARTWORK_MAX_BYTES", "1073741824").parse()?;
        ensure!(
            (1_048_576..=i64::MAX as u64).contains(&artwork_max_bytes),
            "Invalid artwork cache size"
        );
        let library_roots = configured_paths("MEDIA_LIBRARY_ROOTS");
        ensure!(
            library_roots.iter().all(|path| path.is_absolute()),
            "MEDIA_LIBRARY_ROOTS must contain absolute paths"
        );
        let download_roots = configured_paths("MEDIA_DOWNLOAD_ROOTS");
        ensure!(
            download_roots.iter().all(|path| path.is_absolute()),
            "MEDIA_DOWNLOAD_ROOTS must contain absolute paths"
        );
        let artwork_root = PathBuf::from(value("MEDIA_ARTWORK_ROOT", "artwork"));
        ensure!(
            !artwork_root.as_os_str().is_empty(),
            "MEDIA_ARTWORK_ROOT must not be empty"
        );
        Ok(Self {
            listen: value("MEDIA_LISTEN", "127.0.0.1:43990"),
            public_url,
            data_root: PathBuf::from(value("MEDIA_DATA_ROOT", "./data")),
            library_roots,
            download_roots,
            artwork_root,
            web_root: PathBuf::from(value("MEDIA_WEB_ROOT", "apps/web/dist")),
            database,
            schema,
            redis_url: redis_url.to_string(),
            master_key,
            local_http,
            ffprobe: value("MEDIA_FFPROBE", "ffprobe"),
            ffmpeg: value("MEDIA_FFMPEG", "ffmpeg"),
            encoder: env::var("MEDIA_HW_ENCODER").ok(),
            cpu_transcode: value("MEDIA_ALLOW_CPU_TRANSCODE", "false") == "true",
            auto_migrate: value("MEDIA_AUTO_MIGRATE", "true") == "true",
            password_min_length,
            cache,
            artwork_max_bytes,
            release_history_days,
        })
    }
}
