use super::settings::{self, DownloaderState, Stored, Vpn};
use crate::{AppState, media::disk, security};
use anyhow::{Context, Result};
use foxytail_downloader::{
    config::{Config, NewsServer},
    network::Network,
    queue::Store,
    space::DiskSpace,
    tunnel::Tunnel,
    wireguard::WireGuard,
};
use std::{
    net::IpAddr,
    path::Path,
    sync::Arc,
    time::{Duration, Instant},
};

const CHECK_INTERVAL: Duration = Duration::from_secs(5);
const HANDSHAKE_LIMIT: Duration = Duration::from_secs(20);
const RECONNECT_AFTER: Duration = Duration::from_secs(120);
const FIRST_RETRY: Duration = Duration::from_secs(30);
const LONGEST_RETRY: Duration = Duration::from_secs(15 * 60);
const LARGEST_FILE: u64 = 100 * 1024 * 1024 * 1024;
const LARGEST_UNPACKED: u64 = 200 * 1024 * 1024 * 1024;

#[derive(Default)]
pub struct Host {
    store: tokio::sync::RwLock<Option<Arc<Store>>>,
}

impl Host {
    pub(crate) async fn store(&self) -> Result<Arc<Store>> {
        self.store
            .read()
            .await
            .clone()
            .context("The downloader is not set up yet")
    }
}

struct Outcome {
    state: DownloaderState,
    message: Option<String>,
    public_address: Option<IpAddr>,
}

impl Outcome {
    fn failed(message: String) -> Self {
        Self {
            state: DownloaderState::Failed,
            message: Some(message),
            public_address: None,
        }
    }
}

struct Session {
    revision: i64,
    healthy: bool,
    failures: u32,
    retry_at: Instant,
    disconnected_since: Option<Instant>,
    public_address: Option<IpAddr>,
}

fn archive_key(state: &AppState) -> String {
    security::digest(&format!(
        "downloader-archive:{}",
        hex::encode(state.config.master_key)
    ))
}

async fn network(state: &AppState, stored: &Stored) -> Result<Network> {
    let secret = || -> Result<String> {
        let encrypted = stored
            .encrypted_vpn_secret
            .as_deref()
            .context("The VPN details are missing")?;
        security::decrypt(encrypted, &state.config.master_key)
    };
    let tunnel = match stored.vpn() {
        Vpn::None => return Ok(Network::Direct),
        Vpn::Wireguard => WireGuard::parse(&secret()?)?,
        Vpn::Nordvpn => {
            foxytail_downloader::vpn::nordvpn(&secret()?, stored.vpn_country.as_deref()).await?
        }
    };
    Ok(Network::Tunnel(Arc::new(Tunnel::start(tunnel).await?)))
}

fn config(state: &AppState, stored: &Stored, network: Network) -> Result<Config> {
    let password = security::decrypt(
        stored
            .encrypted_password
            .as_deref()
            .context("The news server password is missing")?,
        &state.config.master_key,
    )?;
    Ok(Config {
        data_directory: std::path::absolute(state.config.downloads_directory())?,
        archive_key: archive_key(state),
        server: NewsServer {
            host: stored.host.clone(),
            port: stored.port as u16,
            username: stored.username.clone(),
            password,
            connections: stored.connections as usize,
            tls: stored.tls,
        },
        network,
        max_file_bytes: LARGEST_FILE,
        max_unpacked_bytes: LARGEST_UNPACKED,
        archive_tool: "7zz".into(),
        par2_tool: "par2".into(),
        keep_free: stored.keep_free as u64,
        disk_space,
    })
}

fn disk_space(path: &Path) -> Result<DiskSpace> {
    let usage = disk::space(path)?;
    Ok(DiskSpace {
        available: usage.available,
        total: usage.total,
    })
}

async fn install(state: &AppState, config: Config) -> Result<()> {
    let mut current = state.downloader.store.write().await;
    match current.as_ref() {
        Some(store) => store.reconfigure(config)?,
        None => {
            let store = Store::open(config).await?;
            let worker = store.clone();
            tokio::spawn(worker.work());
            *current = Some(store);
        }
    }
    Ok(())
}

async fn block(state: &AppState, stored: &Stored) {
    let installed = match config(state, stored, Network::Blocked) {
        Ok(config) => install(state, config).await,
        Err(error) => Err(error),
    };
    if let Err(error) = installed {
        tracing::warn!(error_code = "downloader_unavailable", cause = %error, "Downloader unavailable");
    }
}

async fn vpn_address(network: &Network) -> Result<Option<IpAddr>> {
    let (through_vpn, direct) =
        tokio::join!(network.public_address(), Network::Direct.public_address());
    match (through_vpn, direct) {
        (Ok(vpn), Ok(direct)) if vpn == direct => {
            anyhow::bail!("Traffic did not leave through the VPN")
        }
        (Ok(vpn), _) => Ok(Some(vpn)),
        (Err(error), _) => {
            tracing::warn!(error_code = "vpn_address_unknown", cause = %error, "VPN address unknown");
            Ok(None)
        }
    }
}

async fn apply(state: &AppState, stored: &Stored) -> Outcome {
    let network = match network(state, stored).await {
        Ok(network) => network,
        Err(error) => {
            block(state, stored).await;
            return Outcome::failed(format!("The VPN could not connect: {error:#}"));
        }
    };
    let public_address = match &network {
        Network::Tunnel(tunnel) => {
            if !tunnel.wait_until_connected(HANDSHAKE_LIMIT).await {
                block(state, stored).await;
                return Outcome::failed(
                    "The VPN server did not answer. Check the VPN details.".into(),
                );
            }
            match vpn_address(&network).await {
                Ok(address) => address,
                Err(error) => {
                    block(state, stored).await;
                    return Outcome::failed(error.to_string());
                }
            }
        }
        _ => None,
    };
    let config = match config(state, stored, network) {
        Ok(config) => config,
        Err(error) => return Outcome::failed(error.to_string()),
    };
    let verified = foxytail_downloader::nntp::verify(&config.server, &config.network).await;
    if let Err(error) = install(state, config).await {
        return Outcome::failed(error.to_string());
    }
    match verified {
        Ok(()) => Outcome {
            state: DownloaderState::Ready,
            message: None,
            public_address,
        },
        Err(error) => Outcome::failed(format!(
            "The news server did not accept the connection: {error:#}"
        )),
    }
}

fn retry_delay(failures: u32) -> Duration {
    FIRST_RETRY
        .saturating_mul(1 << failures.saturating_sub(1).min(5))
        .min(LONGEST_RETRY)
}

async fn report(state: &AppState, revision: i64, outcome: &Outcome) {
    let address = outcome.public_address.map(|address| address.to_string());
    if let Err(error) = settings::report(
        &state.db,
        revision,
        outcome.state,
        outcome.message.as_deref(),
        address.as_deref(),
    )
    .await
    {
        tracing::warn!(error_code = "downloader_status_unrecorded", cause = %error, "Downloader status not saved");
    }
}

async fn connect(state: &AppState, stored: &Stored, previous: Option<&Session>) -> Session {
    let failures = previous
        .filter(|session| session.revision == stored.revision)
        .map_or(0, |session| session.failures);
    if previous.is_some_and(|session| session.revision == stored.revision) {
        report(
            state,
            stored.revision,
            &Outcome {
                state: DownloaderState::Connecting,
                message: Some("Reconnecting".into()),
                public_address: None,
            },
        )
        .await;
    }
    let outcome = apply(state, stored).await;
    let healthy = outcome.state == DownloaderState::Ready;
    let failures = if healthy { 0 } else { failures + 1 };
    report(state, stored.revision, &outcome).await;
    Session {
        revision: stored.revision,
        healthy,
        failures,
        retry_at: Instant::now() + retry_delay(failures),
        disconnected_since: None,
        public_address: outcome.public_address,
    }
}

async fn watch(state: &AppState, session: &mut Session) {
    let connected = match state.downloader.store().await {
        Ok(store) => store.connected(),
        Err(_) => false,
    };
    let outcome = match (connected, session.disconnected_since) {
        (true, Some(_)) => {
            session.disconnected_since = None;
            Outcome {
                state: DownloaderState::Ready,
                message: None,
                public_address: session.public_address,
            }
        }
        (false, None) => {
            session.disconnected_since = Some(Instant::now());
            Outcome {
                state: DownloaderState::Connecting,
                message: Some("Waiting for the VPN connection".into()),
                public_address: None,
            }
        }
        _ => return,
    };
    report(state, session.revision, &outcome).await;
}

pub(crate) async fn run(state: &AppState) -> Result<()> {
    let mut session: Option<Session> = None;
    let mut unconfigured: Option<i64> = None;
    loop {
        let loaded = settings::load(&state.db).await;
        if let Ok(stored) = &loaded
            && let Some(store) = state.downloader.store.read().await.as_ref()
        {
            store.keep_free(stored.keep_free as u64);
        }
        match loaded {
            Ok(stored) if !stored.configured() => {
                session = None;
                if unconfigured.replace(stored.revision) != Some(stored.revision) {
                    report(
                        state,
                        stored.revision,
                        &Outcome {
                            state: DownloaderState::Unconfigured,
                            message: None,
                            public_address: None,
                        },
                    )
                    .await;
                }
            }
            Ok(stored) => {
                let now = Instant::now();
                let due = match &session {
                    None => true,
                    Some(current) if current.revision != stored.revision => true,
                    Some(current) if !current.healthy => now >= current.retry_at,
                    Some(current) => current
                        .disconnected_since
                        .is_some_and(|since| now.duration_since(since) >= RECONNECT_AFTER),
                };
                if due {
                    session = Some(connect(state, &stored, session.as_ref()).await);
                } else if let Some(current) = session.as_mut().filter(|current| current.healthy) {
                    watch(state, current).await;
                }
            }
            Err(error) => {
                tracing::warn!(error_code = "downloader_settings_unavailable", cause = %error, "Downloader settings unavailable");
            }
        }
        tokio::time::sleep(CHECK_INTERVAL).await;
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn failed_connections_retry_with_growing_pauses() {
        assert_eq!(retry_delay(1), Duration::from_secs(30));
        assert_eq!(retry_delay(2), Duration::from_secs(60));
        assert_eq!(retry_delay(4), Duration::from_secs(240));
        assert_eq!(retry_delay(40), LONGEST_RETRY);
    }
}
