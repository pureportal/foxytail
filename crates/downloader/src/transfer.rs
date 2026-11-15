use crate::{
    config::NewsServer,
    manifest::Segment,
    network::Network,
    nntp::{Article, Connection},
    yenc::{self, Part},
};
use anyhow::{Result, anyhow, ensure};
use std::{path::Path, time::Duration};
use tokio::{fs::File, io::AsyncWriteExt};

const RETRY_DELAYS: [Duration; 3] = [
    Duration::from_millis(500),
    Duration::from_millis(1500),
    Duration::from_millis(4500),
];

#[derive(Clone, Copy, Debug, PartialEq, Eq, serde::Serialize)]
#[serde(rename_all = "snake_case")]
pub enum Wait {
    DiskSpace,
    Connection,
}

#[derive(Debug)]
pub struct Interrupted {
    pub wait: Wait,
    pub message: String,
}

impl std::fmt::Display for Interrupted {
    fn fmt(&self, formatter: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        formatter.write_str(&self.message)
    }
}

impl std::error::Error for Interrupted {}

fn decode(bytes: &[u8], maximum: u64, encoded_size: u64) -> Result<Part> {
    let part = yenc::decode(bytes, maximum)?;
    ensure!(
        part.total <= encoded_size,
        "File exceeds the NZB size declaration"
    );
    Ok(part)
}

async fn cache(path: &Path, bytes: &[u8]) -> Result<()> {
    let temporary = path.with_extension("next");
    let mut file = File::create(&temporary).await?;
    file.write_all(bytes).await?;
    file.sync_all().await?;
    drop(file);
    tokio::fs::rename(temporary, path).await?;
    Ok(())
}

pub(crate) async fn part(
    server: &NewsServer,
    network: &Network,
    segment: &Segment,
    path: &Path,
    maximum: u64,
    encoded_size: u64,
    connection: &mut Option<Connection>,
) -> Result<Part> {
    match tokio::fs::read(path).await {
        Ok(bytes) => match decode(&bytes, maximum, encoded_size) {
            Ok(part) => return Ok(part),
            Err(_) => tokio::fs::remove_file(path).await?,
        },
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => {}
        Err(error) => return Err(error.into()),
    }
    let mut failure = anyhow!("The news server could not be reached");
    for delay in std::iter::once(Duration::ZERO).chain(RETRY_DELAYS) {
        tokio::time::sleep(delay).await;
        let fetched = async {
            if connection.is_none() {
                *connection = Some(Connection::connect(server, network).await?);
            }
            connection
                .as_mut()
                .expect("connection opened")
                .body(&segment.message_id)
                .await
        }
        .await;
        match fetched {
            Ok(Article::Body(bytes)) => {
                let mut part = decode(&bytes, maximum, encoded_size)?;
                cache(path, &bytes).await?;
                part.received_bytes = bytes.len() as u64;
                return Ok(part);
            }
            Ok(Article::Missing) => anyhow::bail!("Articles are missing on the news server"),
            Err(error) => {
                *connection = None;
                failure = error;
            }
        }
    }
    Err(Interrupted {
        wait: Wait::Connection,
        message: format!("Connection lost: {failure:#}"),
    }
    .into())
}
