use crate::{
    assembly::FileAssembly,
    damage::{Damage, Role},
    manifest::{NzbFile, Segment},
    yenc::Part,
};
use anyhow::{Result, ensure};
use futures_util::future::try_join_all;
use std::{
    collections::HashSet,
    path::{Path, PathBuf},
    sync::atomic::{AtomicUsize, Ordering},
};
use tokio::sync::mpsc;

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

struct Planned<'a> {
    index: usize,
    file: &'a NzbFile,
    cache: PathBuf,
    encoded_size: u64,
    subject_name: Option<String>,
    role: Option<Role>,
}

enum Delivery {
    Part(usize, Part),
    Failed(usize, String),
}

struct Assembler<'a> {
    directory: &'a Path,
    names: HashSet<String>,
    missing: Vec<MissingFile>,
}

impl Assembler<'_> {
    async fn finish(&mut self, planned: &Planned<'_>, assembly: FileAssembly) -> Result<()> {
        let reason = assembly
            .first_error
            .clone()
            .unwrap_or_else(|| "Incomplete article ranges".into());
        let partial = self
            .directory
            .join(format!(".file-{}.partial", planned.index));
        let Some(assembled) = assembly.finish(planned.subject_name.clone()).await? else {
            self.missing.push(MissingFile {
                name: planned.subject_name.clone(),
                size: None,
                reason,
            });
            return Ok(());
        };
        ensure!(
            self.names.insert(assembled.name.to_lowercase()),
            "Duplicate output filename"
        );
        if !assembled.complete {
            self.missing.push(MissingFile {
                name: Some(assembled.name),
                size: Some(assembled.total),
                reason,
            });
            return Ok(());
        }
        tokio::fs::rename(&partial, self.directory.join(&assembled.name)).await?;
        tokio::fs::write(planned.cache.with_extension("done"), &assembled.name).await?;
        match tokio::fs::remove_dir_all(&planned.cache).await {
            Err(error) if error.kind() != std::io::ErrorKind::NotFound => Err(error.into()),
            _ => Ok(()),
        }
    }
}

async fn finished_earlier(
    directory: &Path,
    planned: &Planned<'_>,
) -> Result<Option<(String, u64)>> {
    let name = match tokio::fs::read_to_string(planned.cache.with_extension("done")).await {
        Ok(name) => name,
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => return Ok(None),
        Err(error) => return Err(error.into()),
    };
    crate::manifest::safe_filename(&name)?;
    match tokio::fs::metadata(directory.join(&name)).await {
        Ok(metadata) => Ok(Some((name, metadata.len()))),
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => Ok(None),
        Err(error) => Err(error.into()),
    }
}

pub async fn download(
    manifest: &crate::manifest::Manifest,
    config: &crate::config::Config,
    directory: &Path,
    progress: tokio::sync::watch::Sender<Progress>,
    password: Option<&str>,
) -> Result<()> {
    tokio::fs::create_dir_all(directory).await?;
    let mut current = progress.borrow().clone();
    let damage = Damage::new(manifest);
    damage.check()?;
    let articles = directory.with_extension("articles");
    let planned: Vec<Planned> = manifest
        .files
        .iter()
        .enumerate()
        .map(|(index, file)| {
            let subject_name = crate::manifest::subject_filename(&file.subject);
            Planned {
                index,
                file,
                cache: articles.join(index.to_string()),
                encoded_size: file.segments.iter().map(|segment| segment.bytes).sum(),
                role: subject_name.as_deref().map(Role::of),
                subject_name,
            }
        })
        .collect();
    let mut assembler = Assembler {
        directory,
        names: HashSet::new(),
        missing: Vec::new(),
    };
    let mut assemblies: Vec<Option<FileAssembly>> = Vec::with_capacity(planned.len());
    for entry in &planned {
        if let Some((name, size)) = finished_earlier(directory, entry).await? {
            ensure!(
                assembler.names.insert(name.to_lowercase()),
                "Duplicate output filename"
            );
            current.downloaded_bytes += size;
            current.received_bytes += entry.encoded_size;
            assemblies.push(None);
            continue;
        }
        tokio::fs::create_dir_all(&entry.cache).await?;
        assemblies.push(Some(FileAssembly::new(
            directory.join(format!(".file-{}.partial", entry.index)),
            entry.file.segments.len(),
        )));
    }
    progress.send_replace(current.clone());
    let jobs: Vec<(&Planned, &Segment)> = planned
        .iter()
        .filter(|entry| assemblies[entry.index].is_some())
        .flat_map(|entry| {
            entry
                .file
                .segments
                .iter()
                .map(move |segment| (entry, segment))
        })
        .collect();
    let cursor = AtomicUsize::new(0);
    let connections = config.server.connections.max(1);
    let (sender, mut receiver) = mpsc::channel(connections * 2);
    let workers = try_join_all((0..connections).map(|_| {
        let sender = sender.clone();
        let (jobs, cursor, damage) = (&jobs, &cursor, &damage);
        async move {
            let mut connection = None;
            while let Some((entry, segment)) = jobs.get(cursor.fetch_add(1, Ordering::Relaxed)) {
                let path = entry.cache.join(format!("{}.article", segment.number));
                let delivery = match crate::transfer::part(
                    &config.server,
                    &config.network,
                    segment,
                    &path,
                    config.max_file_bytes,
                    entry.encoded_size,
                    &mut connection,
                )
                .await
                {
                    Ok(part) => Delivery::Part(entry.index, part),
                    Err(error) if error.is::<crate::transfer::Interrupted>() => return Err(error),
                    Err(error) => {
                        damage.record(entry.role, segment.bytes)?;
                        Delivery::Failed(entry.index, error.to_string())
                    }
                };
                sender
                    .send(delivery)
                    .await
                    .map_err(|_| anyhow::anyhow!("Download writer stopped"))?;
            }
            Ok::<_, anyhow::Error>(())
        }
    }));
    drop(sender);
    let writer = async {
        while let Some(delivery) = receiver.recv().await {
            let index = match delivery {
                Delivery::Part(index, part) => {
                    let assembly = assemblies[index]
                        .as_mut()
                        .ok_or_else(|| anyhow::anyhow!("Article for a finished file"))?;
                    assembly.write(&part).await?;
                    current.downloaded_bytes += part.data.len() as u64;
                    current.received_bytes += part.received_bytes;
                    progress.send_replace(current.clone());
                    index
                }
                Delivery::Failed(index, error) => {
                    if let Some(assembly) = assemblies[index].as_mut() {
                        assembly.fail(error);
                    }
                    index
                }
            };
            if assemblies[index]
                .as_ref()
                .is_some_and(FileAssembly::settled)
                && let Some(assembly) = assemblies[index].take()
            {
                assembler.finish(&planned[index], assembly).await?;
            }
        }
        for (entry, assembly) in planned.iter().zip(assemblies.iter_mut()) {
            if let Some(assembly) = assembly.take() {
                assembler.finish(entry, assembly).await?;
            }
        }
        Ok::<_, anyhow::Error>(())
    };
    tokio::try_join!(workers, writer)?;
    current.stage = "Repairing";
    progress.send_replace(current.clone());
    let recovery =
        crate::parity::repair(directory, &config.par2_tool, config.max_unpacked_bytes).await?;
    for missing in assembler.missing {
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
    match tokio::fs::remove_dir_all(articles).await {
        Err(error) if error.kind() != std::io::ErrorKind::NotFound => Err(error.into()),
        _ => Ok(()),
    }
}
