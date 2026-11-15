use crate::AppState;
use std::{path::Path, time::Duration};
use uuid::Uuid;

const PLAYING_RETRY: Duration = Duration::from_secs(3600);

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

pub(crate) async fn replace(state: &AppState, request: Uuid) -> anyhow::Result<Option<Duration>> {
    let old: Option<(Uuid, Uuid, String, Option<String>, Uuid)> = sqlx::query_as("SELECT f.id,f.item_id,f.path,f.file_revision,i.library_id FROM requests r JOIN media_files f ON f.id=r.upgrade_of JOIN items i ON i.id=f.item_id WHERE r.id=$1 AND r.status='available'")
        .bind(request)
        .fetch_optional(&state.db)
        .await?;
    let Some((file, item, path, revision, library)) = old else {
        return Ok(None);
    };
    let imported: Vec<Uuid> = sqlx::query_scalar("SELECT DISTINCT ri.item_id FROM request_items ri JOIN movie_items new ON new.item_id=ri.item_id JOIN movie_items current ON current.item_id=$2 AND current.movie_id=new.movie_id WHERE ri.request_id=$1 AND ri.item_id<>$2 AND EXISTS(SELECT 1 FROM media_files f WHERE f.item_id=ri.item_id AND f.available)")
        .bind(request)
        .bind(item)
        .fetch_all(&state.db)
        .await?;
    if imported.is_empty() {
        return Ok(None);
    }
    let playing: bool = sqlx::query_scalar("SELECT EXISTS(SELECT 1 FROM playback_sessions WHERE file_id=$1 AND NOT cancelled AND expires_at>now())")
        .bind(file)
        .fetch_one(&state.db)
        .await?;
    if playing {
        return Ok(Some(PLAYING_RETRY));
    }
    let location = Path::new(&path);
    if !inside_library(state, library, location).await? {
        tracing::warn!(
            error_code = "upgrade_source_outside_library",
            "Old version kept"
        );
        return Ok(None);
    }
    if tokio::fs::try_exists(location).await? {
        let current = crate::media::file_revision::capture(location).await?;
        if revision.as_deref() != Some(current.revision.as_str()) {
            tracing::warn!(error_code = "upgrade_source_changed", "Old version kept");
            return Ok(None);
        }
        tokio::fs::remove_file(location).await?;
    }
    let mut tx = state.db.begin().await?;
    sqlx::query("UPDATE media_files SET item_id=$2 WHERE item_id=ANY($1)")
        .bind(&imported)
        .bind(item)
        .execute(&mut *tx)
        .await?;
    sqlx::query("DELETE FROM playback_sessions WHERE file_id=$1")
        .bind(file)
        .execute(&mut *tx)
        .await?;
    sqlx::query("DELETE FROM media_files WHERE id=$1")
        .bind(file)
        .execute(&mut *tx)
        .await?;
    sqlx::query(
        "INSERT INTO request_items(request_id,item_id) VALUES($1,$2) ON CONFLICT DO NOTHING",
    )
    .bind(request)
    .bind(item)
    .execute(&mut *tx)
    .await?;
    sqlx::query("DELETE FROM items WHERE id=ANY($1)")
        .bind(&imported)
        .execute(&mut *tx)
        .await?;
    tx.commit().await?;
    Ok(None)
}
