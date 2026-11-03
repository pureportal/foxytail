use anyhow::{Context, Result, bail, ensure};
use foxytail_discovery::{Advertisement, Candidate, DaemonEvent, https_origin};
use std::{net::IpAddr, path::Path, time::Duration};

pub async fn announce(origin: &str, address: IpAddr, ca: Option<&Path>) -> Result<()> {
    let origin = https_origin(origin)?;
    let mut builder = reqwest::Client::builder()
        .redirect(reqwest::redirect::Policy::none())
        .timeout(Duration::from_secs(10))
        .no_proxy();
    if let Some(path) = ca {
        let certificates = reqwest::Certificate::from_pem_bundle(&tokio::fs::read(path).await?)?;
        ensure!(
            !certificates.is_empty(),
            "The discovery CA file contains no certificates"
        );
        for certificate in certificates {
            builder = builder.add_root_certificate(certificate);
        }
    }
    let client = builder.build()?;
    let candidate = descriptor(&client, &origin).await?;
    let advertisement = Advertisement::new(&candidate, address)?;
    tracing::info!(%address, origin=%candidate.origin, "LAN discovery enabled");
    let result = async {
        let mut refresh = tokio::time::interval_at(tokio::time::Instant::now() + Duration::from_secs(60), Duration::from_secs(60));
        refresh.set_missed_tick_behavior(tokio::time::MissedTickBehavior::Skip);
        let stopped = shutdown();
        tokio::pin!(stopped);
        loop {
            tokio::select! {
                result = &mut stopped => { result?; return Ok(()); }
                event = advertisement.events.recv_async() => {
                    match event.context("LAN discovery stopped unexpectedly")? {
                        DaemonEvent::Error(error) => bail!("LAN discovery failed: {error}"),
                        DaemonEvent::IpDel(removed) if removed == address => bail!("The discovery interface address was removed"),
                        _ => {}
                    }
                }
                _ = refresh.tick() => {
                    let current = tokio::select! {
                        result = &mut stopped => { result?; return Ok(()); }
                        result = descriptor(&client, &origin) => result?,
                    };
                    ensure!(current == candidate, "The advertised server identity or name changed; restart the announcer");
                }
            }
        }
    }.await;
    let stopped = advertisement.close();
    match (result, stopped) {
        (Ok(()), Ok(())) => Ok(()),
        (Err(error), Ok(())) | (Ok(()), Err(error)) => Err(error),
        (Err(error), Err(cleanup)) => {
            Err(error.context(format!("LAN discovery cleanup also failed: {cleanup}")))
        }
    }
}

async fn descriptor(client: &reqwest::Client, origin: &str) -> Result<Candidate> {
    let mut response = client
        .get(format!("{origin}/.well-known/media-platform"))
        .send()
        .await
        .context("Could not verify the discovery server over HTTPS")?;
    ensure!(
        response.status() == reqwest::StatusCode::OK,
        "The discovery server rejected verification"
    );
    ensure!(
        response.content_length().is_none_or(|size| size <= 16384),
        "The discovery response is too large"
    );
    let mut body = Vec::new();
    while let Some(chunk) = response.chunk().await? {
        ensure!(
            body.len() + chunk.len() <= 16384,
            "The discovery response is too large"
        );
        body.extend_from_slice(&chunk);
    }
    let descriptor: crate::api::models::Discovery = serde_json::from_slice(&body)
        .context("The address did not return a Foxytail discovery response")?;
    ensure!(
        descriptor.api_version == "1",
        "Unsupported server API version"
    );
    Candidate::new(descriptor.server_id, origin, &descriptor.display_name)
}

async fn shutdown() -> Result<()> {
    #[cfg(unix)]
    {
        let mut terminated =
            tokio::signal::unix::signal(tokio::signal::unix::SignalKind::terminate())?;
        tokio::select! {
            result = tokio::signal::ctrl_c() => result?,
            _ = terminated.recv() => {}
        }
    }
    #[cfg(not(unix))]
    tokio::signal::ctrl_c().await?;
    Ok(())
}
