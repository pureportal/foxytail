use crate::network::{Network, Stream};
use anyhow::{Context, Result, ensure};
use std::time::Duration;
use tokio::io::{AsyncBufReadExt, AsyncWriteExt, BufReader};

pub struct Connection(BufReader<Box<dyn Stream>>);

pub enum Article {
    Body(Vec<u8>),
    Missing,
}

impl Connection {
    pub async fn connect(server: &crate::config::NewsServer, network: &Network) -> Result<Self> {
        tokio::time::timeout(Duration::from_secs(30), async {
            let tcp = network.connect(&server.host, server.port).await?;
            let stream = if server.tls {
                crate::network::tls(&server.host, tcp).await?
            } else {
                tcp
            };
            let mut connection = Self(BufReader::new(stream));
            ensure!(
                [200, 201].contains(&connection.status().await?),
                "NNTP server refused connection"
            );
            let status = connection
                .command(&format!("AUTHINFO USER {}", server.username))
                .await?;
            if status == 381 {
                ensure!(
                    connection
                        .command(&format!("AUTHINFO PASS {}", server.password))
                        .await?
                        == 281,
                    "NNTP authentication failed"
                );
            } else {
                ensure!(status == 281, "NNTP authentication failed");
            }
            Ok(connection)
        })
        .await
        .context("NNTP connection timed out")?
    }
    async fn line(&mut self) -> Result<Vec<u8>> {
        let mut line = Vec::new();
        loop {
            let available = self.0.fill_buf().await?;
            ensure!(!available.is_empty(), "NNTP connection closed");
            let count = available
                .iter()
                .position(|byte| *byte == b'\n')
                .map_or(available.len(), |index| index + 1);
            ensure!(line.len() + count <= 1024 * 1024, "NNTP line exceeds limit");
            line.extend_from_slice(&available[..count]);
            self.0.consume(count);
            if line.ends_with(b"\n") {
                return Ok(line);
            }
        }
    }
    async fn status(&mut self) -> Result<u16> {
        let line = self.line().await?;
        Ok(std::str::from_utf8(line.get(..3).context("Invalid NNTP response")?)?.parse()?)
    }
    async fn command(&mut self, command: &str) -> Result<u16> {
        self.0
            .get_mut()
            .write_all(format!("{command}\r\n").as_bytes())
            .await?;
        self.0.get_mut().flush().await?;
        self.status().await
    }
    pub async fn body(&mut self, message: &str) -> Result<Article> {
        tokio::time::timeout(Duration::from_secs(60), async {
            match self.command(&format!("BODY <{message}>")).await? {
                222 => {}
                423 | 430 => return Ok(Article::Missing),
                status => anyhow::bail!("The news server answered {status}"),
            }
            let mut body = Vec::new();
            loop {
                let line = self.line().await?;
                if line == b".\r\n" {
                    return Ok(Article::Body(body));
                }
                let line = line
                    .strip_prefix(b"..")
                    .map_or(line.as_slice(), |_| &line[1..]);
                ensure!(
                    body.len() + line.len() <= 20 * 1024 * 1024,
                    "NNTP article exceeds limit"
                );
                body.extend_from_slice(line);
            }
        })
        .await
        .context("NNTP article timed out")?
    }
}

pub async fn verify(server: &crate::config::NewsServer, network: &Network) -> Result<()> {
    Connection::connect(server, network).await.map(drop)
}
