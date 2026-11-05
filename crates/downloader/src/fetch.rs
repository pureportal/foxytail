use anyhow::{Result, ensure};
use futures_util::StreamExt;
use std::{net::IpAddr, time::Duration};

fn public(address: IpAddr) -> bool {
    match address {
        IpAddr::V4(ip) => {
            !ip.is_private()
                && !ip.is_loopback()
                && !ip.is_link_local()
                && !ip.is_unspecified()
                && !ip.is_broadcast()
                && !ip.is_multicast()
                && ip.octets()[0] != 0
                && ip.octets()[0] < 224
                && !(ip.octets()[0] == 100 && (64..=127).contains(&ip.octets()[1]))
        }
        IpAddr::V6(ip) => ip
            .to_ipv4_mapped()
            .map(|ip| public(IpAddr::V4(ip)))
            .unwrap_or_else(|| {
                !ip.is_loopback()
                    && !ip.is_unspecified()
                    && !ip.is_unique_local()
                    && !ip.is_unicast_link_local()
                    && !ip.is_multicast()
            }),
    }
}

pub async fn nzb(value: &str, hosts: &[String]) -> Result<String> {
    let url = reqwest::Url::parse(value).map_err(|_| anyhow::anyhow!("Invalid NZB URL"))?;
    let host = url
        .host_str()
        .ok_or_else(|| anyhow::anyhow!("Missing indexer host"))?;
    ensure!(
        url.scheme() == "https"
            && url.username().is_empty()
            && url.password().is_none()
            && url.port_or_known_default() == Some(443)
            && url.fragment().is_none()
            && hosts
                .iter()
                .any(|allowed| allowed.eq_ignore_ascii_case(host)),
        "NZB URL is not an allowed HTTPS indexer"
    );
    let addresses: Vec<_> = tokio::net::lookup_host((host, 443))
        .await
        .map_err(|_| anyhow::anyhow!("Indexer DNS lookup failed"))?
        .collect();
    ensure!(
        !addresses.is_empty() && addresses.iter().all(|address| public(address.ip())),
        "Indexer resolves to a private address"
    );
    let client = reqwest::Client::builder()
        .no_proxy()
        .redirect(reqwest::redirect::Policy::none())
        .timeout(Duration::from_secs(60))
        .resolve_to_addrs(host, &addresses)
        .build()?;
    let response = client
        .get(url.clone())
        .send()
        .await
        .map_err(|_| anyhow::anyhow!("Indexer request failed"))?;
    ensure!(
        response.status().is_success(),
        "Indexer returned an unsuccessful response"
    );
    ensure!(
        response
            .content_length()
            .is_none_or(|size| size <= crate::manifest::MAX_NZB_BYTES as u64),
        "NZB exceeds size limit"
    );
    let mut stream = response.bytes_stream();
    let mut bytes = Vec::new();
    while let Some(chunk) = stream.next().await {
        let chunk = chunk.map_err(|_| anyhow::anyhow!("Indexer response interrupted"))?;
        ensure!(
            bytes.len() + chunk.len() <= crate::manifest::MAX_NZB_BYTES,
            "NZB exceeds size limit"
        );
        bytes.extend_from_slice(&chunk);
    }
    String::from_utf8(bytes).map_err(|_| anyhow::anyhow!("NZB must use UTF-8"))
}
