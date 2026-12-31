use anyhow::{Context, Result, ensure};
use std::{net::IpAddr, sync::Arc, time::Duration};
use tokio::io::{AsyncRead, AsyncReadExt, AsyncWrite, AsyncWriteExt};
use tokio_rustls::{
    TlsConnector,
    rustls::{ClientConfig, RootCertStore, crypto::aws_lc_rs, pki_types::ServerName},
};

const ADDRESS_SERVICE: &str = "api.ipify.org";
const ADDRESS_TIMEOUT: Duration = Duration::from_secs(20);

pub trait Stream: AsyncRead + AsyncWrite + Unpin + Send {}
impl<T: AsyncRead + AsyncWrite + Unpin + Send> Stream for T {}

pub(crate) async fn tls(host: &str, stream: Box<dyn Stream>) -> Result<Box<dyn Stream>> {
    let roots = RootCertStore::from_iter(webpki_roots::TLS_SERVER_ROOTS.iter().cloned());
    let config = ClientConfig::builder_with_provider(Arc::new(aws_lc_rs::default_provider()))
        .with_safe_default_protocol_versions()?
        .with_root_certificates(roots)
        .with_no_client_auth();
    let name = ServerName::try_from(host.to_owned())?;
    Ok(Box::new(
        TlsConnector::from(Arc::new(config))
            .connect(name, stream)
            .await?,
    ))
}

fn response_address(response: &[u8]) -> Result<IpAddr> {
    let response = std::str::from_utf8(response).context("Unreadable address response")?;
    let (head, body) = response
        .split_once("\r\n\r\n")
        .context("Incomplete address response")?;
    ensure!(
        head.lines()
            .next()
            .is_some_and(|status| status.split_whitespace().nth(1) == Some("200")),
        "The address service did not answer"
    );
    body.lines()
        .find_map(|line| line.trim().parse().ok())
        .context("The address service sent no address")
}

#[derive(Clone)]
pub enum Network {
    Direct,
    Tunnel(Arc<crate::tunnel::Tunnel>),
    Blocked,
}

impl Network {
    pub async fn connect(&self, host: &str, port: u16) -> Result<Box<dyn Stream>> {
        match self {
            Self::Direct => {
                let stream = tokio::net::TcpStream::connect((host, port)).await?;
                stream.set_nodelay(true)?;
                Ok(Box::new(stream))
            }
            Self::Tunnel(tunnel) => Ok(Box::new(tunnel.connect(host, port).await?)),
            Self::Blocked => anyhow::bail!("Downloads wait for the VPN connection"),
        }
    }

    pub fn ready(&self) -> bool {
        match self {
            Self::Direct => true,
            Self::Tunnel(tunnel) => tunnel.connected(),
            Self::Blocked => false,
        }
    }

    pub async fn public_address(&self) -> Result<IpAddr> {
        tokio::time::timeout(ADDRESS_TIMEOUT, async {
            let stream = self.connect(ADDRESS_SERVICE, 443).await?;
            let mut stream = tls(ADDRESS_SERVICE, stream).await?;
            stream
                .write_all(
                    format!(
                        "GET / HTTP/1.1\r\nHost: {ADDRESS_SERVICE}\r\nUser-Agent: foxytail\r\nConnection: close\r\n\r\n"
                    )
                    .as_bytes(),
                )
                .await?;
            let mut response = Vec::new();
            stream.take(16 * 1024).read_to_end(&mut response).await?;
            response_address(&response)
        })
        .await
        .context("The address check timed out")?
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[tokio::test]
    async fn tls_starts_a_handshake_with_the_server_feature_set() {
        let (client, mut peer) = tokio::io::duplex(8192);
        let (result, record_type) = tokio::join!(tls("localhost", Box::new(client)), async move {
            peer.read_u8().await.unwrap()
        });
        assert_eq!(record_type, 22);
        assert!(result.is_err());
    }

    #[test]
    fn reads_addresses_from_plain_and_chunked_responses() {
        assert_eq!(
            response_address(b"HTTP/1.1 200 OK\r\nContent-Length: 11\r\n\r\n203.0.113.7").unwrap(),
            "203.0.113.7".parse::<IpAddr>().unwrap()
        );
        assert_eq!(
            response_address(
                b"HTTP/1.1 200 OK\r\nTransfer-Encoding: chunked\r\n\r\nb\r\n203.0.113.8\r\n0\r\n\r\n"
            )
            .unwrap(),
            "203.0.113.8".parse::<IpAddr>().unwrap()
        );
        assert!(response_address(b"HTTP/1.1 503 Busy\r\n\r\n203.0.113.9").is_err());
        assert!(response_address(b"HTTP/1.1 200 OK\r\n\r\nnot an address").is_err());
    }
}
