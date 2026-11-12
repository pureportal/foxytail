use crate::AppState;
use anyhow::Result;
use std::collections::HashSet;
use uuid::Uuid;

pub struct Snapshot(Vec<(Uuid, String, String)>);

pub async fn capture(state: &AppState, library: Uuid) -> Result<Snapshot> {
    Ok(Snapshot(sqlx::query_as("SELECT f.id,f.path,f.fingerprint FROM media_files f JOIN items i ON i.id=f.item_id WHERE i.library_id=$1 AND f.available")
        .bind(library).fetch_all(&state.db).await?))
}

pub async fn reconcile(state: &AppState, snapshot: Snapshot, seen: &HashSet<String>) -> Result<()> {
    let mut ids = Vec::new();
    let mut fingerprints = Vec::new();
    for (id, path, fingerprint) in snapshot.0 {
        if seen.contains(&path) {
            continue;
        }
        let missing = match tokio::fs::symlink_metadata(&path).await {
            Ok(metadata) => !metadata.is_file(),
            Err(error) if error.kind() == std::io::ErrorKind::NotFound => true,
            Err(error) => return Err(error.into()),
        };
        if missing {
            ids.push(id);
            fingerprints.push(fingerprint);
        }
    }
    if ids.is_empty() {
        return Ok(());
    }
    let mut tx = state.db.begin().await?;
    let books: Vec<Uuid> = sqlx::query_scalar("WITH gone AS (UPDATE media_files f SET available=false FROM unnest($1::uuid[],$2::text[]) AS previous(id,fingerprint) WHERE f.id=previous.id AND f.fingerprint=previous.fingerprint RETURNING f.item_id) SELECT DISTINCT b.item_id FROM gone JOIN book_entries b ON b.item_id=gone.item_id")
        .bind(ids).bind(fingerprints).fetch_all(&mut *tx).await?;
    for book in books {
        crate::books::index::sync(&mut tx, book).await?;
    }
    tx.commit().await?;
    Ok(())
}
