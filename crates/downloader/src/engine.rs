use crate::damage::{Damage, Role};
use anyhow::{Result, ensure};
use futures_util::{StreamExt, TryStreamExt, stream};
use std::{
    collections::{BTreeMap, HashSet},
    path::Path,
};
use tokio::{
    fs::File,
    io::{AsyncSeekExt, AsyncWriteExt},
    sync::mpsc,
};

#[derive(Clone)]
pub struct Progress {
    pub downloaded_bytes: u64,
    pub received_bytes: u64,
    pub total_bytes: u64,
    pub stage: &'static str,
}

struct MissingFile {
    name: Option<String>,
    size: Option<u64>,
    reason: String,
}

pub async fn download(
    manifest: &crate::manifest::Manifest,
    config: &crate::config::Config,
    directory: &Path,
    progress: tokio::sync::watch::Sender<Progress>,
    password: Option<&str>,
) -> Result<()> {
    tokio::fs::create_dir_all(directory).await?;
    let mut names = HashSet::new();
    let mut connections = Vec::<crate::nntp::Connection>::new();
    let mut current = progress.borrow().clone();
    let mut missing = Vec::new();
    let damage = Damage::new(manifest);
    damage.check()?;
    for (index, file) in manifest.files.iter().enumerate() {
        let cache = directory.with_extension("articles").join(index.to_string());
        tokio::fs::create_dir_all(&cache).await?;
        let encoded_size: u64 = file.segments.iter().map(|segment| segment.bytes).sum();
        let subject_name = crate::manifest::subject_filename(&file.subject);
        let role = subject_name.as_deref().map(Role::of);
        let damage = &damage;
        let chunk_size = file.segments.len().div_ceil(config.server.connections);
        let (sender, mut receiver) = mpsc::channel(config.server.connections);
        let workers = stream::iter(
            file.segments
                .chunks(chunk_size)
                .map(|segments| {
                    let sender = sender.clone();
                    let cache = cache.clone();
                    let initial = connections.pop();
                    async move {
                        let mut connection = initial;
                        let mut first_error = None;
                        for segment in segments {
                            let path = cache.join(format!("{}.article", segment.number));
                            let part = crate::transfer::part(
                                &config.server,
                                &config.network,
                                segment,
                                &path,
                                config.max_file_bytes,
                                encoded_size,
                                &mut connection,
                            )
                            .await;
                            let part = match part {
                                Ok(part) => part,
                                Err(error) if error.is::<crate::transfer::Interrupted>() => {
                                    return Err(error);
                                }
                                Err(error) => {
                                    damage.record(role, segment.bytes)?;
                                    first_error.get_or_insert_with(|| error.to_string());
                                    continue;
                                }
                            };
                            sender
                                .send(part)
                                .await
                                .map_err(|_| anyhow::anyhow!("Download writer stopped"))?;
                        }
                        Ok::<_, anyhow::Error>((connection, first_error))
                    }
                })
                .collect::<Vec<_>>(),
        )
        .buffer_unordered(config.server.connections)
        .try_collect::<Vec<_>>();
        drop(sender);
        let partial = directory.join(format!(".file-{index}.partial"));
        let writer = async {
            let mut output = File::create(&partial).await?;
            let mut total = None;
            let mut first_article: Option<(u64, String)> = None;
            let mut ranges = BTreeMap::new();
            while let Some(part) = receiver.recv().await {
                match total {
                    Some(total) => ensure!(total == part.total, "Article file sizes disagree"),
                    None => {
                        output.set_len(part.total).await?;
                        total = Some(part.total);
                    }
                }
                if first_article
                    .as_ref()
                    .is_none_or(|(begin, _)| part.begin < *begin)
                {
                    first_article = Some((part.begin, part.name));
                }
                ensure!(
                    ranges.insert(part.begin, part.end).is_none(),
                    "Overlapping article ranges"
                );
                output
                    .seek(std::io::SeekFrom::Start(part.begin - 1))
                    .await?;
                output.write_all(&part.data).await?;
                current.downloaded_bytes += part.data.len() as u64;
                current.received_bytes += part.received_bytes;
                progress.send_replace(current.clone());
            }
            let (Some(total), Some((_, article_name))) = (total, first_article) else {
                return Ok::<_, anyhow::Error>(None);
            };
            let name = subject_name.clone().unwrap_or(article_name);
            crate::manifest::safe_filename(&name)?;
            let mut complete = ranges.len() == file.segments.len();
            let mut next = 1;
            for (begin, end) in ranges {
                ensure!(begin >= next, "Overlapping file ranges");
                complete &= begin == next;
                next = end + 1;
            }
            complete &= next == total + 1;
            output.sync_all().await?;
            drop(output);
            Ok::<_, anyhow::Error>(Some((name, complete, total)))
        };
        let (reusable, result) = tokio::try_join!(workers, writer)?;
        let reason = reusable
            .iter()
            .find_map(|(_, error)| error.clone())
            .unwrap_or_else(|| "Incomplete article ranges".into());
        connections.extend(
            reusable
                .into_iter()
                .filter_map(|(connection, _)| connection),
        );
        let Some((name, complete, total)) = result else {
            missing.push(MissingFile {
                name: subject_name,
                size: None,
                reason,
            });
            continue;
        };
        ensure!(
            names.insert(name.to_lowercase()),
            "Duplicate output filename"
        );
        if complete {
            tokio::fs::rename(&partial, directory.join(&name)).await?;
        } else {
            missing.push(MissingFile {
                name: Some(name),
                size: Some(total),
                reason,
            });
        }
    }
    current.stage = "Repairing";
    progress.send_replace(current.clone());
    let recovery =
        crate::parity::repair(directory, &config.par2_tool, config.max_unpacked_bytes).await?;
    for missing in missing {
        let name = missing.name.ok_or_else(|| {
            anyhow::anyhow!(
                "{}; missing articles could not be matched to repair data",
                missing.reason
            )
        })?;
        if Role::of(&name) != Role::Content {
            continue;
        }
        ensure!(
            recovery.restored(directory, &name, missing.size).await?,
            "{}; missing articles were not recovered by PAR2",
            missing.reason
        );
    }
    current.stage = "Extracting";
    progress.send_replace(current);
    crate::postprocess::process(directory, config, password).await?;
    match tokio::fs::remove_dir_all(directory.with_extension("articles")).await {
        Err(error) if error.kind() != std::io::ErrorKind::NotFound => Err(error.into()),
        _ => Ok(()),
    }
}
