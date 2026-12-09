use anyhow::{Context, Result, ensure};
use axum::http::HeaderMap;
use sqlx::postgres::PgConnectOptions;
use std::{
    env,
    io::Write,
    path::{Path, PathBuf},
};
use url::Url;

#[derive(Clone)]
pub struct Config {
    pub listen: String,
    pub public_url: Option<Url>,
    pub data_root: PathBuf,
    pub library_roots: Vec<PathBuf>,
    pub artwork_root: PathBuf,
    pub web_root: PathBuf,
    pub database: PgConnectOptions,
    pub schema: String,
    pub redis_url: String,
    pub master_key: [u8; 32],
    pub local_http: bool,
    pub ffprobe: String,
    pub ffmpeg: String,
    pub archive_tool: String,
    pub encoder: Option<String>,
    pub cpu_transcode: bool,
    pub auto_migrate: bool,
    pub password_breach_check: bool,
    pub pureportal_sign_in: Option<PurePortalSignIn>,
    pub cache: CacheConfig,
    pub release_history_days: u32,
    pub app_updates_github_token: Option<String>,
    pub billing: BillingConfig,
}
#[derive(Clone)]
pub struct PurePortalSignIn {
    pub client_id: String,
    pub private_jwk: String,
}
#[derive(Clone)]
pub struct BillingConfig {
    pub hub_url: String,
    pub environment: pureportal_billing::Environment,
}
#[derive(Clone)]
pub struct CacheConfig {
    pub max_bytes: u64,
    pub min_free_bytes: u64,
    pub retention_seconds: u64,
}
pub fn secret(name: &str) -> Result<String> {
    if let Ok(value) = env::var(name)
        && !value.is_empty()
    {
        return Ok(value);
    }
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
pub fn initialize_secrets(directory: &Path) -> Result<Vec<&'static str>> {
    std::fs::create_dir_all(directory)?;
    let mut created = Vec::new();
    for name in ["db_password", "redis_password", "master_key"] {
        let path = directory.join(name);
        if std::fs::read_to_string(&path).is_ok_and(|value| !value.trim().is_empty()) {
            continue;
        }
        let pending = directory.join(format!(".{name}.tmp"));
        let mut options = std::fs::OpenOptions::new();
        options.write(true).create(true).truncate(true);
        #[cfg(unix)]
        std::os::unix::fs::OpenOptionsExt::mode(&mut options, 0o600);
        let mut file = options.open(&pending)?;
        file.write_all(hex::encode(rand::random::<[u8; 32]>()).as_bytes())?;
        file.sync_all()?;
        std::fs::rename(&pending, &path)?;
        created.push(name);
    }
    Ok(created)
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

    pub fn downloads_directory(&self) -> PathBuf {
        self.data_root.join("downloads")
    }

    pub(crate) fn public_origin(&self, _headers: &HeaderMap) -> Option<Url> {
        self.public_url.clone()
    }

    pub(crate) fn allows_client_origin(&self, origin: &str) -> bool {
        self.public_url
            .as_ref()
            .is_some_and(|url| origin == url.origin().ascii_serialization())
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
        let password_breach_check = match value("MEDIA_PASSWORD_BREACH_CHECK", "true").as_str() {
            "true" => true,
            "false" => false,
            _ => anyhow::bail!("MEDIA_PASSWORD_BREACH_CHECK must be true or false"),
        };
        let pureportal_sign_in = match env::var("MEDIA_PUREPORTAL_CLIENT_ID") {
            Ok(client_id) if !client_id.trim().is_empty() => Some(PurePortalSignIn {
                client_id: client_id.trim().to_owned(),
                private_jwk: secret("MEDIA_PUREPORTAL_CLIENT_KEY")?,
            }),
            _ => None,
        };
        let local_http = value("MEDIA_ALLOW_LOCAL_HTTP", "false") == "true";
        let public_url = match env::var("MEDIA_PUBLIC_BASE_URL") {
            Ok(configured) if !configured.trim().is_empty() => {
                let url = Url::parse(configured.trim())?;
                ensure!(
                    url.username().is_empty()
                        && url.password().is_none()
                        && url.query().is_none()
                        && url.fragment().is_none()
                        && url.path() == "/",
                    "Public URL must be an origin without credentials"
                );
                ensure!(
                    url.scheme() == "https"
                        || (local_http
                            && url.scheme() == "http"
                            && matches!(url.host_str(), Some("localhost" | "127.0.0.1" | "[::1]"))),
                    "HTTPS is required; local HTTP is limited to loopback"
                );
                Some(url)
            }
            _ => anyhow::bail!("MEDIA_PUBLIC_BASE_URL is required"),
        };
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
            .password(&secret("DB_PASSWORD")?)
            .options([("jit", "off")]);
        let mut redis_url = Url::parse(&format!(
            "redis://{}:{}/",
            value("REDIS_HOST", "localhost"),
            value("REDIS_PORT", "6379")
        ))?;
        redis_url
            .set_password(Some(&secret("REDIS_PASSWORD")?))
            .map_err(|_| anyhow::anyhow!("Invalid Redis address"))?;
        let cache = CacheConfig {
            max_bytes: value("MEDIA_CACHE_MAX_BYTES", "10995116277760").parse()?,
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
        let library_roots = configured_paths("MEDIA_LIBRARY_ROOTS");
        ensure!(
            library_roots.iter().all(|path| path.is_absolute()),
            "MEDIA_LIBRARY_ROOTS must contain absolute paths"
        );
        let artwork_root = PathBuf::from(value("MEDIA_ARTWORK_ROOT", "artwork"));
        ensure!(
            !artwork_root.as_os_str().is_empty(),
            "MEDIA_ARTWORK_ROOT must not be empty"
        );
        let billing = BillingConfig {
            hub_url: value(
                "PUREPORTAL_ACCOUNT_URL",
                pureportal_billing::DEFAULT_HUB_URL,
            ),
            environment: match value("PUREPORTAL_ACCOUNT_ENV", "live").as_str() {
                "live" => pureportal_billing::Environment::Live,
                "test" => pureportal_billing::Environment::Test,
                _ => anyhow::bail!("PUREPORTAL_ACCOUNT_ENV must be live or test"),
            },
        };
        Ok(Self {
            listen: value("MEDIA_LISTEN", "127.0.0.1:43990"),
            public_url,
            data_root: PathBuf::from(value("MEDIA_DATA_ROOT", "./data")),
            library_roots,
            artwork_root,
            web_root: PathBuf::from(value("MEDIA_WEB_ROOT", "apps/web/dist")),
            database,
            schema,
            redis_url: redis_url.to_string(),
            master_key,
            local_http,
            ffprobe: value("MEDIA_FFPROBE", "ffprobe"),
            ffmpeg: value("MEDIA_FFMPEG", "ffmpeg"),
            archive_tool: value("MEDIA_ARCHIVE_TOOL", "7zz"),
            encoder: env::var("MEDIA_HW_ENCODER").ok(),
            cpu_transcode: value("MEDIA_ALLOW_CPU_TRANSCODE", "false") == "true",
            auto_migrate: value("MEDIA_AUTO_MIGRATE", "true") == "true",
            password_breach_check,
            pureportal_sign_in,
            cache,
            release_history_days,
            app_updates_github_token: if env::var_os("MEDIA_APP_UPDATES_GITHUB_TOKEN").is_some()
                || env::var_os("MEDIA_APP_UPDATES_GITHUB_TOKEN_FILE").is_some()
            {
                Some(secret("MEDIA_APP_UPDATES_GITHUB_TOKEN")?).filter(|value| !value.is_empty())
            } else {
                None
            },
            billing,
        })
    }

    pub fn licence_directory(&self) -> PathBuf {
        self.data_root.join("licence")
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn secrets_are_created_once_and_kept() {
        let directory = tempfile::tempdir().unwrap();
        let created = initialize_secrets(directory.path()).unwrap();
        assert_eq!(created, ["db_password", "redis_password", "master_key"]);
        let key = std::fs::read_to_string(directory.path().join("master_key")).unwrap();
        assert_eq!(hex::decode(&key).unwrap().len(), 32);
        std::fs::write(directory.path().join("redis_password"), "").unwrap();
        assert_eq!(
            initialize_secrets(directory.path()).unwrap(),
            ["redis_password"]
        );
        assert_eq!(
            std::fs::read_to_string(directory.path().join("master_key")).unwrap(),
            key
        );
    }
}
