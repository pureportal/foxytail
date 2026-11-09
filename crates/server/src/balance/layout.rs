use super::plan;
use crate::{AppState, catalog::folders, media::disk};
use anyhow::Result;
use chrono::{DateTime, Utc};
use std::{
    collections::{HashMap, HashSet},
    path::{Component, Path},
};
use uuid::Uuid;

#[derive(sqlx::FromRow)]
pub(super) struct Located {
    pub id: Uuid,
    pub library_id: Uuid,
    pub kind: String,
    pub section: Option<String>,
    pub path: String,
    pub library_name: String,
    pub balanced: bool,
    #[sqlx(skip)]
    pub disk: usize,
}

pub(super) struct Layout {
    pub disks: Vec<disk::Volume>,
    pub folders: Vec<Located>,
    pub candidates: Vec<usize>,
    pub pools: Vec<plan::Folder>,
    pub units: Vec<plan::Unit>,
}

impl Layout {
    pub async fn load(state: &AppState) -> Result<Self> {
        let rows: Vec<Located> = sqlx::query_as("SELECT f.id,f.library_id,f.kind,f.section,f.path,l.name AS library_name,l.balanced FROM library_folders f JOIN libraries l ON l.id=f.library_id WHERE f.available AND l.available ORDER BY lower(l.name),l.id,f.created_at,f.id")
            .fetch_all(&state.db)
            .await?;
        let mut disks: Vec<disk::Volume> = Vec::new();
        let mut folders = Vec::with_capacity(rows.len());
        for mut row in rows {
            let Ok(volume) = disk::volume(Path::new(&row.path)).await else {
                continue;
            };
            row.disk = match disks.iter().position(|known| known.id == volume.id) {
                Some(index) => index,
                None => {
                    disks.push(volume);
                    disks.len() - 1
                }
            };
            folders.push(row);
        }
        let candidates: Vec<usize> = (0..folders.len())
            .filter(|&index| folders[index].balanced)
            .collect();
        let mut pool_keys: Vec<(Uuid, &str)> = Vec::new();
        let pools = candidates
            .iter()
            .map(|&index| {
                let folder = &folders[index];
                let key = (
                    folder.library_id,
                    folder.section.as_deref().unwrap_or(folder.kind.as_str()),
                );
                let pool = pool_keys
                    .iter()
                    .position(|known| *known == key)
                    .unwrap_or_else(|| {
                        pool_keys.push(key);
                        pool_keys.len() - 1
                    });
                plan::Folder {
                    pool,
                    disk: folder.disk,
                }
            })
            .collect();
        Ok(Self {
            disks,
            folders,
            candidates,
            pools,
            units: Vec::new(),
        })
    }

    pub async fn with_units(
        mut self,
        state: &AppState,
        run_started: Option<DateTime<Utc>>,
    ) -> Result<Self> {
        self.units = self.load_units(state, run_started).await?;
        Ok(self)
    }

    async fn load_units(
        &self,
        state: &AppState,
        run_started: Option<DateTime<Utc>>,
    ) -> Result<Vec<plan::Unit>> {
        let libraries: Vec<Uuid> = self
            .candidates
            .iter()
            .map(|&index| self.folders[index].library_id)
            .collect::<HashSet<_>>()
            .into_iter()
            .collect();
        let files: Vec<(String, i64)> = sqlx::query_as("SELECT f.path,f.size FROM media_files f JOIN items i ON i.id=f.item_id WHERE f.available AND i.library_id=ANY($1)")
            .bind(&libraries)
            .fetch_all(&state.db)
            .await?;
        let mut sizes: HashMap<(usize, String), u64> = HashMap::new();
        for (path, size) in files {
            if let Some(key) = self.unit_of(Path::new(&path), true) {
                *sizes.entry(key).or_default() += size.max(0) as u64;
            }
        }
        let files_in_use: Vec<String> = sqlx::query_scalar("SELECT f.path FROM playback_sessions p JOIN media_files f ON f.id=p.file_id WHERE NOT p.cancelled AND p.expires_at>now() UNION ALL SELECT destination FROM import_journal WHERE state IN ('approved','copying')")
            .fetch_all(&state.db)
            .await?;
        let moves: Vec<(String, String)> = sqlx::query_as("SELECT source,destination FROM storage_moves WHERE state IN ('copying','publishing','cleanup') OR created_at>=$1")
            .bind(run_started.unwrap_or_else(Utc::now))
            .fetch_all(&state.db)
            .await?;
        let busy: HashSet<(usize, String)> = files_in_use
            .iter()
            .filter_map(|path| self.unit_of(Path::new(path), true))
            .chain(
                moves
                    .iter()
                    .flat_map(|(source, destination)| [source, destination])
                    .filter_map(|path| self.unit_of(Path::new(path), false)),
            )
            .collect();
        let mut units: Vec<plan::Unit> = sizes
            .into_iter()
            .map(|((folder, name), bytes)| plan::Unit {
                movable: !busy.contains(&(folder, name.clone())),
                folder,
                name,
                bytes,
            })
            .collect();
        units.sort_by(|left, right| (left.folder, &left.name).cmp(&(right.folder, &right.name)));
        Ok(units)
    }

    fn unit_of(&self, path: &Path, file: bool) -> Option<(usize, String)> {
        let (candidate, folder) = self
            .candidates
            .iter()
            .enumerate()
            .map(|(candidate, &index)| (candidate, &self.folders[index]))
            .filter(|(_, folder)| folders::contains(Path::new(&folder.path), path))
            .max_by_key(|(_, folder)| folder.path.len())?;
        let mut components = path.strip_prefix(&folder.path).ok()?.components();
        let Some(Component::Normal(name)) = components.next() else {
            return None;
        };
        if file {
            components.next()?;
        }
        Some((candidate, name.to_str()?.to_owned()))
    }

    pub fn folder(&self, candidate: usize) -> &Located {
        &self.folders[self.candidates[candidate]]
    }

    pub fn planner_disks(&self) -> Vec<plan::Disk> {
        self.disks
            .iter()
            .map(|volume| plan::Disk {
                total: volume.usage.total,
                free: volume.usage.available,
            })
            .collect()
    }

    pub fn plan(&self, goal: plan::Goal, limits: plan::Limits) -> Vec<plan::Move> {
        plan::plan(
            &self.planner_disks(),
            &self.pools,
            &self.units,
            goal,
            limits,
        )
    }
}
