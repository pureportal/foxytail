use crate::{AppState, jobs};
use anyhow::Result;
use foxytail_downloader::queue::{Control, Store};
use serde_json::json;
use std::{collections::HashSet, time::Duration};

const INTERVAL: Duration = Duration::from_secs(15 * 60);

pub(crate) async fn schedule(state: &AppState) -> Result<()> {
    jobs::enqueue(
        state,
        "download_cleanup",
        json!({}),
        "download_cleanup".into(),
    )
    .await
    .map_err(|_| anyhow::anyhow!("Download cleanup could not be scheduled"))?;
    Ok(())
}

pub(crate) async fn run(state: &AppState) -> Result<Option<Duration>> {
    let Ok(store) = state.downloader.store().await else {
        return Ok(Some(INTERVAL));
    };
    store.sweep().await?;
    discard_unneeded(state, &store).await?;
    Ok(Some(INTERVAL))
}

async fn discard_unneeded(state: &AppState, store: &Store) -> Result<()> {
    let finished: Vec<_> = store
        .snapshots()
        .await
        .into_iter()
        .filter(|download| matches!(download.status.as_str(), "Completed" | "Failed"))
        .map(|download| download.id)
        .collect();
    if finished.is_empty() {
        return Ok(());
    }
    let identifiers: Vec<String> = finished.iter().map(ToString::to_string).collect();
    let needed: HashSet<String> = sqlx::query_scalar(
        "SELECT a.download_id FROM acquisitions a JOIN requests r ON r.id=a.request_id WHERE a.download_id=ANY($1) AND a.status NOT IN ('imported','cancelled') AND r.status NOT IN ('available','cancelled','rejected')",
    )
    .bind(&identifiers)
    .fetch_all(&state.db)
    .await?
    .into_iter()
    .collect();
    for id in finished {
        if needed.contains(&id.to_string()) {
            continue;
        }
        if let Err(error) = store.control(id, Control::Remove).await {
            tracing::warn!(error_code = "download_cleanup_failed", cause = %error, "Finished download kept");
        }
    }
    Ok(())
}
