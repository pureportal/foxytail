use crate::metadata::local::{self, NfoDocument};
use anyhow::{Result, ensure};
use std::{
    collections::{BTreeMap, HashMap},
    path::{Path, PathBuf},
};

pub(super) fn episode_suffix(value: &str) -> Option<(u32, u32)> {
    let value = value.to_ascii_lowercase();
    let (season, episode) = value.strip_prefix('s')?.split_once('e')?;
    let number = |value: &str| -> Option<u32> {
        if value.is_empty() || value.len() > 5 || !value.bytes().all(|byte| byte.is_ascii_digit()) {
            return None;
        }
        value.parse().ok().filter(|number| *number <= 10000)
    };
    Some((
        number(season)?,
        number(episode).filter(|number| *number != 0)?,
    ))
}

#[derive(Default)]
pub(super) struct Documents {
    directories: HashMap<PathBuf, BTreeMap<String, PathBuf>>,
    series: HashMap<PathBuf, Option<(PathBuf, NfoDocument)>>,
}

impl Documents {
    async fn directory(&mut self, directory: &Path) -> Result<&BTreeMap<String, PathBuf>> {
        if !self.directories.contains_key(directory) {
            let mut entries = tokio::fs::read_dir(directory).await?;
            let mut paths = BTreeMap::new();
            while let Some(entry) = entries.next_entry().await? {
                let path = entry.path();
                if !path
                    .extension()
                    .and_then(|value| value.to_str())
                    .is_some_and(|value| value.eq_ignore_ascii_case("nfo"))
                {
                    continue;
                }
                let name = entry
                    .file_name()
                    .to_str()
                    .ok_or_else(|| anyhow::anyhow!("Unsupported NFO filename"))?
                    .to_ascii_lowercase();
                ensure!(paths.len() < 100000, "Too many NFO files in one directory");
                ensure!(
                    paths.insert(name, path).is_none(),
                    "Ambiguous NFO filename casing"
                );
            }
            self.directories.insert(directory.to_owned(), paths);
        }
        Ok(self.directories.get(directory).unwrap())
    }

    pub(super) async fn adjacent(
        &mut self,
        root: &Path,
        media: &Path,
    ) -> Result<Option<(PathBuf, NfoDocument)>> {
        let directory = media
            .parent()
            .ok_or_else(|| anyhow::anyhow!("Media directory required"))?;
        let name = media
            .with_extension("nfo")
            .file_name()
            .and_then(|name| name.to_str())
            .ok_or_else(|| anyhow::anyhow!("Unsupported media filename"))?
            .to_ascii_lowercase();
        let path = self.directory(directory).await?.get(&name).cloned();
        let Some(path) = path else { return Ok(None) };
        Ok(local::document(root, &path)
            .await?
            .map(|document| (path, document)))
    }

    pub(super) async fn episodes(&mut self, media: &Path) -> Result<Vec<(PathBuf, u32, u32)>> {
        let directory = media
            .parent()
            .ok_or_else(|| anyhow::anyhow!("Media directory required"))?;
        let stem = media
            .file_stem()
            .and_then(|name| name.to_str())
            .ok_or_else(|| anyhow::anyhow!("Unsupported media filename"))?;
        let base_prefix = format!("{}-", stem.to_ascii_lowercase());
        let prefix = format!("{base_prefix}s");
        let mut files = Vec::new();
        for (name, path) in self
            .directory(directory)
            .await?
            .range(prefix.clone()..)
            .take_while(|(name, _)| name.starts_with(&prefix))
        {
            let Some(suffix) = name
                .strip_prefix(&base_prefix)
                .and_then(|name| name.strip_suffix(".nfo"))
            else {
                continue;
            };
            let Some((season, episode)) = episode_suffix(suffix) else {
                continue;
            };
            ensure!(files.len() < 100, "Too many episode NFO files");
            files.push((path.clone(), season, episode));
        }
        files.sort_by_key(|(_, season, episode)| (*season, *episode));
        ensure!(
            !files
                .windows(2)
                .any(|pair| pair[0].1 == pair[1].1 && pair[0].2 == pair[1].2),
            "Duplicate episode NFO coordinates"
        );
        Ok(files)
    }

    pub(super) async fn series(
        &mut self,
        root: &Path,
        media: &Path,
    ) -> Result<Option<(PathBuf, NfoDocument)>> {
        let mut parent = media.parent();
        let mut depth = 0;
        while let Some(directory) = parent.filter(|path| path.starts_with(root)) {
            ensure!(depth < 64, "Series directory depth exceeded");
            if !self.series.contains_key(directory) {
                let path = self.directory(directory).await?.get("tvshow.nfo").cloned();
                let document = if let Some(path) = path {
                    local::document(root, &path)
                        .await?
                        .map(|document| (path, document))
                } else {
                    None
                };
                self.series.insert(directory.to_owned(), document);
            }
            if let Some(document) = self.series.get(directory).unwrap() {
                return Ok(Some(document.clone()));
            }
            parent = directory.parent();
            depth += 1;
        }
        Ok(None)
    }
}
