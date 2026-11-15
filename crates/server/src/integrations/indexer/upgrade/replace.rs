use crate::AppState;
use std::{path::Path, time::Duration};
use uuid::Uuid;

const PLAYING_RETRY: Duration = Duration::from_secs(3600);

struct Source {
    file: Uuid,
    item: Uuid,
    path: String,
    revision: Option<String>,
    library: Uuid,
}

async fn inside_library(state: &AppState, library: Uuid, path: &Path) -> anyhow::Result<bool> {
    let folders: Vec<String> =
        sqlx::query_scalar("SELECT path FROM library_folders WHERE library_id=$1")
            .bind(library)
            .fetch_all(&state.db)
            .await?;
    Ok(folders
        .iter()
        .any(|folder| path.starts_with(Path::new(folder)) && path != Path::new(folder)))
}

async fn replacements(state: &AppState, request: Uuid, item: Uuid) -> anyhow::Result<Vec<Uuid>> {
    Ok(sqlx::query_scalar("SELECT DISTINCT ri.item_id FROM request_items ri WHERE ri.request_id=$1 AND ri.item_id<>$2 AND EXISTS(SELECT 1 FROM media_files f WHERE f.item_id=ri.item_id AND f.available) AND (EXISTS(SELECT 1 FROM movie_items new JOIN movie_items current ON current.item_id=$2 AND current.movie_id=new.movie_id WHERE new.item_id=ri.item_id) OR (EXISTS(SELECT 1 FROM tv_episode_items WHERE item_id=$2) AND ARRAY(SELECT episode_id FROM tv_episode_items WHERE item_id=ri.item_id ORDER BY episode_id)=ARRAY(SELECT episode_id FROM tv_episode_items WHERE item_id=$2 ORDER BY episode_id)))")
        .bind(request)
        .bind(item)
        .fetch_all(&state.db)
        .await?)
}

async fn swap(state: &AppState, request: Uuid, source: &Source) -> anyhow::Result<bool> {
    let imported = replacements(state, request, source.item).await?;
    if imported.is_empty() {
        return Ok(false);
    }
    let playing: bool = sqlx::query_scalar("SELECT EXISTS(SELECT 1 FROM playback_sessions WHERE file_id=$1 AND NOT cancelled AND expires_at>now())")
        .bind(source.file)
        .fetch_one(&state.db)
        .await?;
    if playing {
        return Ok(true);
    }
    let location = Path::new(&source.path);
    if !inside_library(state, source.library, location).await? {
        tracing::warn!(
            error_code = "upgrade_source_outside_library",
            "Old version kept"
        );
        return Ok(false);
    }
    if tokio::fs::try_exists(location).await? {
        let current = crate::media::file_revision::capture(location).await?;
        if source.revision.as_deref() != Some(current.revision.as_str()) {
            tracing::warn!(error_code = "upgrade_source_changed", "Old version kept");
            return Ok(false);
        }
        tokio::fs::remove_file(location).await?;
    }
    let mut tx = state.db.begin().await?;
    sqlx::query("UPDATE media_files SET item_id=$2 WHERE item_id=ANY($1)")
        .bind(&imported)
        .bind(source.item)
        .execute(&mut *tx)
        .await?;
    sqlx::query("DELETE FROM playback_sessions WHERE file_id=$1")
        .bind(source.file)
        .execute(&mut *tx)
        .await?;
    sqlx::query("DELETE FROM media_files WHERE id=$1")
        .bind(source.file)
        .execute(&mut *tx)
        .await?;
    sqlx::query(
        "INSERT INTO request_items(request_id,item_id) VALUES($1,$2) ON CONFLICT DO NOTHING",
    )
    .bind(request)
    .bind(source.item)
    .execute(&mut *tx)
    .await?;
    sqlx::query("DELETE FROM items WHERE id=ANY($1)")
        .bind(&imported)
        .execute(&mut *tx)
        .await?;
    crate::requests::coverage::link_in(&mut tx, request)
        .await
        .map_err(|error| anyhow::anyhow!(error.1))?;
    super::pace::upgraded(&mut tx, request)
        .await
        .map_err(|error| anyhow::anyhow!(error.1))?;
    tx.commit().await?;
    Ok(false)
}

pub(crate) async fn replace(state: &AppState, request: Uuid) -> anyhow::Result<Option<Duration>> {
    let sources: Vec<(Uuid, Uuid, String, Option<String>, Uuid)> = sqlx::query_as("SELECT f.id,f.item_id,f.path,f.file_revision,i.library_id FROM request_upgrade_files s JOIN media_files f ON f.id=s.file_id JOIN items i ON i.id=f.item_id WHERE s.request_id=$1 ORDER BY f.path")
        .bind(request)
        .fetch_all(&state.db)
        .await?;
    let mut retry = None;
    for (file, item, path, revision, library) in sources {
        let source = Source {
            file,
            item,
            path,
            revision,
            library,
        };
        if swap(state, request, &source).await? {
            retry = Some(PLAYING_RETRY);
        }
    }
    Ok(retry)
}
