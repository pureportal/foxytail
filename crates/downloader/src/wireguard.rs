use anyhow::{Context, Result, ensure};
use base64::{Engine as _, engine::general_purpose::STANDARD};
use std::net::Ipv4Addr;

#[derive(Clone, Debug, PartialEq, Eq)]
pub struct WireGuard {
    pub private_key: [u8; 32],
    pub address: Ipv4Addr,
    pub peer_public_key: [u8; 32],
    pub preshared_key: Option<[u8; 32]>,
    pub endpoint: String,
    pub dns: Vec<Ipv4Addr>,
}

pub(crate) fn key(value: &str) -> Result<[u8; 32]> {
    STANDARD
        .decode(value.trim())
        .ok()
        .and_then(|bytes| <[u8; 32]>::try_from(bytes).ok())
        .context("Invalid WireGuard key")
}

impl WireGuard {
    pub fn parse(text: &str) -> Result<Self> {
        let mut section = String::new();
        let mut private_key = None;
        let mut address = None;
        let mut dns = Vec::new();
        let mut peer_public_key = None;
        let mut preshared_key = None;
        let mut endpoint = None;
        for line in text.lines() {
            let line = line.split('#').next().unwrap_or_default().trim();
            if line.is_empty() {
                continue;
            }
            if let Some(name) = line
                .strip_prefix('[')
                .and_then(|line| line.strip_suffix(']'))
            {
                section = name.trim().to_ascii_lowercase();
                continue;
            }
            let Some((name, value)) = line.split_once('=') else {
                anyhow::bail!("Invalid WireGuard configuration line");
            };
            let value = value.trim();
            match (section.as_str(), name.trim().to_ascii_lowercase().as_str()) {
                ("interface", "privatekey") => private_key = Some(key(value)?),
                ("interface", "address") => {
                    address = value
                        .split(',')
                        .filter_map(|entry| entry.trim().split('/').next()?.parse().ok())
                        .next()
                }
                ("interface", "dns") => {
                    dns = value
                        .split(',')
                        .filter_map(|entry| entry.trim().parse().ok())
                        .collect()
                }
                ("peer", "publickey") => peer_public_key = Some(key(value)?),
                ("peer", "presharedkey") => preshared_key = Some(key(value)?),
                ("peer", "endpoint") => endpoint = Some(value.to_owned()),
                _ => {}
            }
        }
        let config = Self {
            private_key: private_key.context("The configuration has no private key")?,
            address: address.context("The configuration has no IPv4 address")?,
            peer_public_key: peer_public_key.context("The configuration has no server key")?,
            preshared_key,
            endpoint: endpoint.context("The configuration has no server address")?,
            dns,
        };
        ensure!(
            config
                .endpoint
                .rsplit_once(':')
                .is_some_and(|(host, port)| {
                    !host.is_empty() && port.parse::<u16>().is_ok_and(|port| port > 0)
                }),
            "Invalid WireGuard server address"
        );
        Ok(config)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    const PRIVATE: &str = "yAnz5TF+lXXJte14tji3zlMNq+hd2rYUIgJBgB3fBmk=";
    const PUBLIC: &str = "xTIBA5rboUvnH4htodjb6e697QjLERt1NAB4mZqp8Dg=";

    #[test]
    fn reads_wg_quick_files() {
        let config = WireGuard::parse(&format!(
            "[Interface]\nPrivateKey = {PRIVATE}\nAddress = 10.5.0.2/32, fd00::2/128\nDNS = 103.86.96.100, 103.86.99.100\n\n[Peer]\n# server\nPublicKey = {PUBLIC}\nAllowedIPs = 0.0.0.0/0\nEndpoint = vpn.example.net:51820\n"
        ))
        .unwrap();
        assert_eq!(config.address, Ipv4Addr::new(10, 5, 0, 2));
        assert_eq!(config.endpoint, "vpn.example.net:51820");
        assert_eq!(config.dns.len(), 2);
        assert_eq!(config.private_key, key(PRIVATE).unwrap());
        assert!(config.preshared_key.is_none());
    }

    #[test]
    fn rejects_incomplete_files() {
        assert!(WireGuard::parse("[Interface]\nAddress = 10.0.0.2/32\n").is_err());
        assert!(
            WireGuard::parse(&format!(
                "[Interface]\nPrivateKey = {PRIVATE}\nAddress = 10.0.0.2/32\n[Peer]\nPublicKey = {PUBLIC}\nEndpoint = nohost\n"
            ))
            .is_err()
        );
        assert!(WireGuard::parse("garbage").is_err());
    }
}
