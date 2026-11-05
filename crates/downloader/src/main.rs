use anyhow::{Context, Result};

#[tokio::main]
async fn main() -> Result<()> {
    let path = std::env::args_os()
        .nth(1)
        .context("Usage: foxytail-downloader <configuration.json>")?;
    let path = tokio::fs::canonicalize(path).await?;
    loop {
        let config: foxytail_downloader::config::Config =
            serde_json::from_slice(&tokio::fs::read(&path).await?)?;
        let address = config.listen;
        let store = foxytail_downloader::queue::Store::managed(config, path.clone()).await?;
        let listener = tokio::net::TcpListener::bind(address).await?;
        let app = foxytail_downloader::api::router(store.clone());
        let stopping = store.clone();
        let worker = store.clone();
        tokio::select! {
            result=worker.work()=>return result,
            result=axum::serve(listener,app).with_graceful_shutdown(async move {
                tokio::select! {_ = tokio::signal::ctrl_c()=>{}, _ = stopping.restart.notified()=>{}}
            })=>result?,
        }
        if !store
            .reload_requested
            .load(std::sync::atomic::Ordering::Acquire)
        {
            return Ok(());
        }
    }
}
