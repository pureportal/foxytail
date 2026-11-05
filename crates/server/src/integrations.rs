pub(crate) mod bundled;
pub mod configuration;
pub mod diagnostics;
mod download_controls;
pub(crate) mod download_paths;
pub mod downloads;
pub mod gateway;
pub mod indexer;
pub mod native;
mod nzb;
mod reconciliation;
mod slots;
pub(crate) mod submissions;
pub use reconciliation::reconcile;

pub(crate) fn is_downloader(kind: &str) -> bool {
    matches!(kind, "foxytail" | "sabnzbd")
}

use crate::{
    AppState,
    error::{ApiError, ApiResult},
    security,
};
use anyhow::{Result, ensure};
use axum::http::StatusCode;
use serde_json::Value;
use std::{net::IpAddr, time::Duration};
use uuid::Uuid;

#[derive(Clone, sqlx::FromRow)]
pub struct Integration {
    pub id: Uuid,
    pub kind: String,
    pub base_url: String,
    pub encrypted_secret: String,
    pub options: Value,
}

impl Integration {
    pub fn configuration_signature(&self) -> String {
        security::digest(
            &serde_json::json!([
                self.kind,
                self.base_url,
                self.encrypted_secret,
                self.options
            ])
            .to_string(),
        )
    }

    pub(crate) async fn verify_configuration(
        &self,
        connection: &mut sqlx::PgConnection,
    ) -> ApiResult<()> {
        let current: Option<Self> = sqlx::query_as("SELECT id,kind,base_url,encrypted_secret,options FROM integrations WHERE id=$1 AND enabled FOR SHARE")
            .bind(self.id).fetch_optional(connection).await?;
        match current {
            Some(current)
                if current.configuration_signature() == self.configuration_signature() =>
            {
                Ok(())
            }
            Some(_) => Err(ApiError(
                StatusCode::CONFLICT,
                "provider_configuration_changed",
            )),
            None => Err(ApiError(StatusCode::NOT_FOUND, "provider_disabled")),
        }
    }
}
pub(crate) async fn get(state: &AppState, id: Uuid) -> ApiResult<Integration> {
    Ok(sqlx::query_as("SELECT id,kind,base_url,encrypted_secret,options FROM integrations WHERE id=$1 AND enabled").bind(id).fetch_one(&state.db).await?)
}
fn safe_ip(ip: IpAddr, private: bool) -> bool {
    match ip {
        IpAddr::V4(ip) => {
            !ip.is_unspecified()
                && !ip.is_multicast()
                && !ip.is_broadcast()
                && ip.octets()[0] != 0
                && !ip.is_link_local()
                && ip.octets()[0] < 224
                && ip.octets() != [100, 100, 100, 200]
                && (private
                    || (!ip.is_private()
                        && !ip.is_loopback()
                        && !(ip.octets()[0] == 100 && (64..=127).contains(&ip.octets()[1]))))
        }
        IpAddr::V6(ip) => {
            !ip.is_unspecified()
                && !ip.is_multicast()
                && !ip.is_unicast_link_local()
                && ip.segments() != [0xfd00, 0x0ec2, 0, 0, 0, 0, 0, 0x0254]
                && ip
                    .to_ipv4_mapped()
                    .is_none_or(|ip| safe_ip(IpAddr::V4(ip), private))
                && (private
                    || (!ip.is_loopback() && !ip.is_unique_local() && !ip.is_unicast_link_local()))
        }
    }
}
pub(crate) async fn response_json(response: reqwest::Response) -> Result<Value> {
    Ok(serde_json::from_slice(&response_bytes(response).await?)?)
}

pub(crate) async fn response_bytes(mut response: reqwest::Response) -> Result<Vec<u8>> {
    ensure!(
        response
            .content_length()
            .is_none_or(|length| length <= 4 * 1024 * 1024),
        "Integration response exceeds limit"
    );
    let mut bytes = Vec::new();
    while let Some(chunk) = response.chunk().await? {
        ensure!(
            bytes.len() + chunk.len() <= 4 * 1024 * 1024,
            "Integration response exceeds limit"
        );
        bytes.extend_from_slice(&chunk);
    }
    Ok(bytes)
}
pub(crate) async fn client(base: &str, private: bool) -> Result<(reqwest::Client, url::Url)> {
    let url = url::Url::parse(base)?;
    ensure!(
        url.username().is_empty()
            && url.password().is_none()
            && url.query().is_none()
            && url.fragment().is_none(),
        "Invalid integration URL"
    );
    ensure!(
        url.scheme() == "https" || (private && url.scheme() == "http"),
        "HTTPS required"
    );
    let host = url
        .host_str()
        .ok_or_else(|| anyhow::anyhow!("Host required"))?;
    let addresses: Vec<_> = tokio::time::timeout(
        Duration::from_secs(5),
        tokio::net::lookup_host((host, url.port_or_known_default().unwrap())),
    )
    .await??
    .collect();
    ensure!(
        !addresses.is_empty() && addresses.iter().all(|a| safe_ip(a.ip(), private)),
        "Blocked integration destination"
    );
    let client = reqwest::Client::builder()
        .no_proxy()
        .timeout(Duration::from_secs(20))
        .redirect(reqwest::redirect::Policy::none())
        .user_agent("Foxytail/0.1 (self-hosted media library)")
        .resolve_to_addrs(host, &addresses)
        .build()?;
    Ok((client, url))
}
async fn sab(
    state: &AppState,
    integration: &Integration,
    params: Vec<(&str, String)>,
) -> Result<Value> {
    ensure!(
        crate::integrations::is_downloader(&integration.kind),
        "Not a downloader integration"
    );
    let (client, mut url) = client(&integration.base_url, true).await?;
    url.set_path(&format!("{}/api", url.path().trim_end_matches('/')));
    let key = security::decrypt(&integration.encrypted_secret, &state.config.master_key)?;
    let mut form = vec![
        ("apikey".to_owned(), key),
        ("output".to_owned(), "json".to_owned()),
    ];
    form.extend(params.into_iter().map(|(k, v)| (k.to_owned(), v)));
    let response = client.post(url).form(&form).send().await?;
    ensure!(response.status().is_success(), "SABnzbd request failed");
    response_json(response).await
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn blocks_metadata_ips() {
        assert!(!safe_ip("169.254.169.254".parse().unwrap(), true));
        assert!(!safe_ip("127.0.0.1".parse().unwrap(), false));
        assert!(safe_ip("10.10.0.1".parse().unwrap(), true));
        assert!(!safe_ip("::ffff:169.254.169.254".parse().unwrap(), true));
        assert!(!safe_ip("100.100.100.200".parse().unwrap(), true));
        assert!(!safe_ip("fd00:ec2::254".parse().unwrap(), true));
        assert!(!safe_ip("fe80::1".parse().unwrap(), true));
        assert!(!safe_ip("100.64.0.1".parse().unwrap(), false));
    }

    #[test]
    fn permits_public_artwork_addresses_without_allowing_link_local_addresses() {
        assert!(safe_ip("169.150.247.40".parse().unwrap(), false));
        assert!(safe_ip("::ffff:169.150.247.40".parse().unwrap(), false));
        for private in [false, true] {
            for address in ["169.254.0.1", "169.254.169.254", "169.254.255.254"] {
                assert!(!safe_ip(address.parse().unwrap(), private));
            }
            assert!(!safe_ip("::ffff:169.254.169.254".parse().unwrap(), private));
        }
    }
}
