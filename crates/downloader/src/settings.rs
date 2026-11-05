use anyhow::{Result, ensure};
use serde::Deserialize;
use serde_json::{Value, json};
use std::sync::atomic::Ordering;
use tokio::io::AsyncWriteExt;

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
pub struct SettingsInput {
    host: String,
    port: u16,
    username: String,
    password: Option<String>,
    connections: usize,
    tls: bool,
    indexer_hosts: Vec<String>,
}

pub async fn view(store: &crate::queue::Store) -> Value {
    let config = &store.config;
    json!({"host":config.server.host,"port":config.server.port,"username":config.server.username,
        "has_password":!config.server.password.is_empty(),"connections":config.server.connections,
        "tls":config.server.tls,"indexer_hosts":config.indexer_hosts,"editable":store.config_file.is_some(),
        "vpn_required":config.vpn_health.is_some(),"vpn_connected":crate::vpn::ready(config).await})
}

pub async fn update(store: &crate::queue::Store, input: SettingsInput) -> Result<()> {
    let path = store
        .config_file
        .as_ref()
        .ok_or_else(|| anyhow::anyhow!("This downloader configuration is externally managed"))?;
    ensure!(
        !store.reload_requested.load(Ordering::Acquire),
        "Downloader is restarting"
    );
    let mut config = store.config.clone();
    config.server.host = input.host.trim().to_owned();
    config.server.port = input.port;
    config.server.username = input.username;
    config.server.connections = input.connections;
    config.server.tls = input.tls;
    if let Some(password) = input.password {
        config.server.password = password;
    }
    ensure!(
        input.indexer_hosts.len() <= 100
            && input.indexer_hosts.iter().all(|host| !host.is_empty()
                && host.len() <= 253
                && host
                    .chars()
                    .all(|c| c.is_ascii_alphanumeric() || c == '.' || c == '-')),
        "Invalid indexer hostname"
    );
    config.indexer_hosts = input.indexer_hosts;
    config.validate()?;
    crate::nntp::Connection::connect(&config.server).await?;
    let state = store.state.lock().await;
    ensure!(
        !store.reload_requested.load(Ordering::Acquire),
        "Downloader is restarting"
    );
    let temporary = path.with_extension("next");
    let mut options = tokio::fs::OpenOptions::new();
    options.create(true).truncate(true).write(true);
    #[cfg(unix)]
    options.mode(0o600);
    let mut file = options.open(&temporary).await?;
    file.write_all(&serde_json::to_vec_pretty(&config)?).await?;
    file.sync_all().await?;
    drop(file);
    store.save(&state).await?;
    tokio::fs::rename(temporary, path).await?;
    store.reload_requested.store(true, Ordering::Release);
    store.restart.notify_one();
    Ok(())
}
