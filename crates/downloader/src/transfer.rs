use crate::{
    config::NewsServer,
    manifest::Segment,
    nntp::Connection,
    yenc::{self, Part},
};
use anyhow::{Result, ensure};
use std::{path::Path, time::Duration};
use tokio::{fs::File, io::AsyncWriteExt};

pub(crate) async fn part(
    server: &NewsServer,
    segment: &Segment,
    path: &Path,
    maximum: u64,
    encoded_size: u64,
    connection: &mut Option<Connection>,
) -> Result<Part> {
    match tokio::fs::read(path).await {
        Ok(bytes) => match yenc::decode(&bytes, maximum) {
            Ok(part) => {
                ensure!(
                    part.total <= encoded_size,
                    "File exceeds the NZB size declaration"
                );
                return Ok(part);
            }
            Err(_) => tokio::fs::remove_file(path).await?,
        },
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => {}
        Err(error) => return Err(error.into()),
    }
    for attempt in 0..3 {
        let result = async {
            if connection.is_none() {
                *connection = Some(Connection::connect(server).await?);
            }
            let bytes = connection
                .as_mut()
                .unwrap()
                .body(&segment.message_id)
                .await?;
            let mut part = yenc::decode(&bytes, maximum)?;
            ensure!(
                part.total <= encoded_size,
                "File exceeds the NZB size declaration"
            );
            let temporary = path.with_extension("next");
            let mut file = File::create(&temporary).await?;
            file.write_all(&bytes).await?;
            file.sync_all().await?;
            drop(file);
            tokio::fs::rename(temporary, path).await?;
            part.received_bytes = bytes.len() as u64;
            Ok::<_, anyhow::Error>(part)
        }
        .await;
        match result {
            Ok(part) => return Ok(part),
            Err(error) => {
                *connection = None;
                if attempt == 2 {
                    return Err(error);
                }
                tokio::time::sleep(Duration::from_millis(250 * (1 << attempt))).await;
            }
        }
    }
    unreachable!()
}
