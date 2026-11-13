use crate::wireguard::{WireGuard, key};
use anyhow::{Context, Result, ensure};
use serde_json::Value;
use std::{net::Ipv4Addr, time::Duration};

const NORDVPN_API: &str = "https://api.nordvpn.com/v1";
const CANDIDATES: usize = 3;
const NORDVPN_ADDRESS: Ipv4Addr = Ipv4Addr::new(10, 5, 0, 2);
const NORDVPN_DNS: [Ipv4Addr; 2] = [
    Ipv4Addr::new(103, 86, 96, 100),
    Ipv4Addr::new(103, 86, 99, 100),
];

fn client() -> Result<reqwest::Client> {
    Ok(reqwest::Client::builder()
        .timeout(Duration::from_secs(20))
        .redirect(reqwest::redirect::Policy::none())
        .build()?)
}

fn server_key(server: &Value) -> Option<&str> {
    server["technologies"]
        .as_array()?
        .iter()
        .find(|technology| technology["identifier"] == "wireguard_udp")?["metadata"]
        .as_array()?
        .iter()
        .find(|entry| entry["name"] == "public_key")?["value"]
        .as_str()
}

fn country_id(countries: &Value, code: &str) -> Option<u64> {
    countries.as_array()?.iter().find(|country| {
        country["code"]
            .as_str()
            .is_some_and(|value| value.eq_ignore_ascii_case(code))
    })?["id"]
        .as_u64()
}

pub async fn nordvpn(token: &str, country: Option<&str>) -> Result<WireGuard> {
    ensure!(
        !token.trim().is_empty() && !token.chars().any(char::is_control),
        "Enter a NordVPN access token"
    );
    let client = client()?;
    let credentials: Value = client
        .get(format!("{NORDVPN_API}/users/services/credentials"))
        .basic_auth("token", Some(token.trim()))
        .send()
        .await?
        .error_for_status()
        .context("NordVPN did not accept the access token")?
        .json()
        .await?;
    let private_key = key(credentials["nordlynx_private_key"]
        .as_str()
        .context("The NordVPN account has no WireGuard key")?)?;
    let mut url = format!(
        "{NORDVPN_API}/servers/recommendations?filters[servers_technologies][identifier]=wireguard_udp&limit={CANDIDATES}"
    );
    if let Some(code) = country.filter(|code| !code.is_empty()) {
        let countries: Value = client
            .get(format!("{NORDVPN_API}/servers/countries"))
            .send()
            .await?
            .error_for_status()?
            .json()
            .await?;
        let id = country_id(&countries, code).context("NordVPN has no servers in that country")?;
        url.push_str(&format!("&filters[country_id]={id}"));
    }
    let servers: Value = client
        .get(url)
        .send()
        .await?
        .error_for_status()
        .context("NordVPN servers are unavailable")?
        .json()
        .await?;
    let candidates = servers
        .as_array()
        .filter(|servers| !servers.is_empty())
        .context("NordVPN offered no server")?;
    let server = &candidates[usize::from(uuid::Uuid::new_v4().as_bytes()[0]) % candidates.len()];
    let address = server["station"]
        .as_str()
        .context("NordVPN server address missing")?;
    Ok(WireGuard {
        private_key,
        address: NORDVPN_ADDRESS,
        peer_public_key: key(server_key(server).context("NordVPN server key missing")?)?,
        preshared_key: None,
        endpoint: format!("{address}:51820"),
        dns: NORDVPN_DNS.to_vec(),
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn reads_server_keys_and_country_ids() {
        let server = json!({"station":"203.0.113.9","technologies":[{"identifier":"openvpn_udp","metadata":[]},{"identifier":"wireguard_udp","metadata":[{"name":"public_key","value":"xTIBA5rboUvnH4htodjb6e697QjLERt1NAB4mZqp8Dg="}]}]});
        assert_eq!(
            server_key(&server),
            Some("xTIBA5rboUvnH4htodjb6e697QjLERt1NAB4mZqp8Dg=")
        );
        assert_eq!(server_key(&json!({"technologies":[]})), None);
        let countries = json!([{"id":81,"code":"DE"},{"id":228,"code":"US"}]);
        assert_eq!(country_id(&countries, "de"), Some(81));
        assert_eq!(country_id(&countries, "FR"), None);
    }
}
