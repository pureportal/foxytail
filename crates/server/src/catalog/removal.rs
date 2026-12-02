use super::folders::{self, Folder};
use crate::{AppState, jobs, requests};
use anyhow::Result;
use serde_json::json;
use std::{collections::HashMap, path::Path, time::Duration};
use uuid::Uuid;

const INTERVAL: Duration = Duration::from_secs(60 * 60);
const GONE: &str = "NOT EXISTS(SELECT 1 FROM media_files g WHERE g.item_id=i.id AND (g.available OR g.missing_since>now()-interval '1 day'))";

#[derive(sqlx::FromRow)]
struct MissingFile {
    item_id: Uuid,
    library_id: Uuid,
    path: String,
}

pub(crate) async fn schedule(state: &AppState) -> Result<()> {
    jobs::enqueue(state, "title_removal", json!({}), "title_removal".into())
        .await
        .map_err(|_| anyhow::anyhow!("Title removal could not be scheduled"))?;
    Ok(())
}

pub(crate) async fn run(state: &AppState) -> Result<Option<Duration>> {
    let files: Vec<MissingFile> = sqlx::query_as(sqlx::AssertSqlSafe(format!(
        "SELECT i.id item_id,i.library_id,f.path FROM items i JOIN media_files f ON f.item_id=i.id
         WHERE (EXISTS(SELECT 1 FROM movie_items m WHERE m.item_id=i.id) OR EXISTS(SELECT 1 FROM tv_episode_items m WHERE m.item_id=i.id))
           AND {GONE}
           AND NOT EXISTS(SELECT 1 FROM import_journal j WHERE j.library_id=i.library_id AND j.state IN ('copying','copied'))
           AND NOT EXISTS(SELECT 1 FROM storage_moves s WHERE s.library_id=i.library_id AND s.state IN ('copying','publishing','cleanup'))"
    )))
    .fetch_all(&state.db)
    .await?;
    if files.is_empty() {
        return Ok(Some(INTERVAL));
    }
    let libraries: Vec<Uuid> = files.iter().map(|file| file.library_id).collect();
    let folders: Vec<Folder> = sqlx::query_as("SELECT id,library_id,kind,path,available,section,root FROM library_folders WHERE library_id=ANY($1)")
        .bind(&libraries)
        .fetch_all(&state.db)
        .await?;
    let mut library_folders: HashMap<Uuid, Vec<Folder>> = HashMap::new();
    for folder in folders {
        library_folders
            .entry(folder.library_id)
            .or_default()
            .push(folder);
    }
    let mut confirmed: HashMap<Uuid, bool> = HashMap::new();
    for file in &files {
        let gone = match library_folders.get(&file.library_id) {
            Some(folders) => confirmed_gone(folders, &file.path).await,
            None => false,
        };
        confirmed
            .entry(file.item_id)
            .and_modify(|all| *all &= gone)
            .or_insert(gone);
    }
    let items: Vec<Uuid> = confirmed
        .into_iter()
        .filter_map(|(item, gone)| gone.then_some(item))
        .collect();
    if !items.is_empty() {
        remove(state, &items).await?;
    }
    Ok(Some(INTERVAL))
}

async fn confirmed_gone(folders: &[Folder], path: &str) -> bool {
    let Some(folder) = folders::containing(folders, Path::new(path)) else {
        return false;
    };
    if !folder.available {
        return false;
    }
    let Ok(mut entries) = tokio::fs::read_dir(&folder.path).await else {
        return false;
    };
    if !matches!(entries.next_entry().await, Ok(Some(_))) {
        return false;
    }
    matches!(tokio::fs::try_exists(path).await, Ok(false))
}

async fn remove(state: &AppState, items: &[Uuid]) -> Result<()> {
    let mut tx = state.db.begin().await?;
    let removed: Vec<Uuid> = sqlx::query_scalar(sqlx::AssertSqlSafe(format!(
        "SELECT i.id FROM items i WHERE i.id=ANY($1) AND {GONE} FOR UPDATE"
    )))
    .bind(items)
    .fetch_all(&mut *tx)
    .await?;
    let movies: Vec<Uuid> =
        sqlx::query_scalar("SELECT DISTINCT movie_id FROM movie_items WHERE item_id=ANY($1)")
            .bind(&removed)
            .fetch_all(&mut *tx)
            .await?;
    let series: Vec<Uuid> = sqlx::query_scalar("SELECT DISTINCT e.series_id FROM tv_episode_items m JOIN tv_episodes e ON e.id=m.episode_id WHERE m.item_id=ANY($1)")
        .bind(&removed)
        .fetch_all(&mut *tx)
        .await?;
    let affected: Vec<Uuid> =
        sqlx::query_scalar("SELECT DISTINCT request_id FROM request_items WHERE item_id=ANY($1)")
            .bind(&removed)
            .fetch_all(&mut *tx)
            .await?;
    sqlx::query("DELETE FROM playback_sessions s USING media_files f WHERE s.file_id=f.id AND f.item_id=ANY($1)")
        .bind(&removed)
        .execute(&mut *tx)
        .await?;
    sqlx::query("DELETE FROM items WHERE id=ANY($1)")
        .bind(&removed)
        .execute(&mut *tx)
        .await?;
    sqlx::query("DELETE FROM movie_works w WHERE w.id=ANY($1) AND NOT EXISTS(SELECT 1 FROM movie_items m WHERE m.movie_id=w.id)")
        .bind(&movies)
        .execute(&mut *tx)
        .await?;
    sqlx::query("DELETE FROM tv_series s WHERE s.id=ANY($1) AND NOT EXISTS(SELECT 1 FROM tv_episodes e JOIN tv_episode_items m ON m.episode_id=e.id WHERE e.series_id=s.id)")
        .bind(&series)
        .execute(&mut *tx)
        .await?;
    for request in affected {
        requests::coverage::refresh_in(&mut tx, request)
            .await
            .map_err(|error| anyhow::anyhow!(error.1))?;
    }
    sqlx::query("SELECT attach_saved_titles()")
        .execute(&mut *tx)
        .await?;
    tx.commit().await?;
    tracing::info!(count = removed.len(), "Titles without media files removed");
    Ok(())
}
