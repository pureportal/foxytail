use crate::{AppState, requests};
use anyhow::Result;
use foxytail_downloader::queue::Snapshot;
use serde_json::json;
use std::{collections::HashMap, time::Duration};
use uuid::Uuid;

const ACTIVE: &str = "('submitting','submitted','queued','paused','downloading','post_processing')";

#[derive(sqlx::FromRow)]
struct Acquisition {
    id: Uuid,
    request_id: Uuid,
    download_id: Option<String>,
}

fn status_change(status: &str) -> (&'static str, &'static str, &'static str) {
    match status {
        "Completed" => ("validating", "validating", "download_completed"),
        "Failed" => ("needs_attention", "needs_attention", "download_failed"),
        "Paused" => ("paused", "downloading", "download_paused"),
        "Queued" => ("queued", "submitted", "download_queued"),
        "Repairing" | "Extracting" => {
            ("post_processing", "downloading", "download_post_processing")
        }
        _ => ("downloading", "downloading", "download_active"),
    }
}

async fn apply(
    state: &AppState,
    acquisition: &Acquisition,
    download: Option<&Snapshot>,
) -> Result<()> {
    let mut tx = state.db.begin().await?;
    let request_status: String =
        sqlx::query_scalar("SELECT status FROM requests WHERE id=$1 FOR UPDATE")
            .bind(acquisition.request_id)
            .fetch_one(&mut *tx)
            .await?;
    let (missing_due, download_id): (bool, Option<String>) = sqlx::query_as(sqlx::AssertSqlSafe(format!(
        "SELECT last_seen_at<now()-interval '5 minutes',download_id FROM acquisitions WHERE id=$1 AND status IN {ACTIVE} FOR UPDATE"
    )))
    .bind(acquisition.id)
    .fetch_optional(&mut *tx)
    .await?
    .unwrap_or((false, None));
    if download_id != acquisition.download_id
        || matches!(
            request_status.as_str(),
            "available" | "cancelled" | "rejected" | "importing"
        )
    {
        tx.commit().await?;
        return Ok(());
    }
    if let Some(download) = download {
        let (download_status, mut next_request, reason) = status_change(&download.status);
        if next_request == "submitted" && request_status == "downloading" {
            next_request = "downloading";
        }
        sqlx::query(
            "UPDATE acquisitions SET status=$2,details=(details-'submission_error') || $3,last_seen_at=now() WHERE id=$1",
        )
        .bind(acquisition.id)
        .bind(download_status)
        .bind(json!({"status":download.status,"percentage":download.percentage,"download_error":download.error,"size":download.size,"downloaded":download.downloaded,"speed":download.speed,"waiting":download.waiting}))
        .execute(&mut *tx)
        .await?;
        let retried = download.status == "Failed"
            && super::indexer::automatic::after_download_failure(
                &mut tx,
                acquisition.request_id,
                acquisition.id,
            )
            .await?;
        if !retried {
            requests::record_change(&mut tx, acquisition.request_id, next_request, Some(reason))
                .await?;
        }
        if let (Some(storage), "Completed") = (&download.storage, download.status.as_str()) {
            let library: Option<Uuid> = sqlx::query_scalar(
                "UPDATE acquisitions SET source_directory=$2 WHERE id=$1 RETURNING library_id",
            )
            .bind(acquisition.id)
            .bind(storage.to_string_lossy().as_ref())
            .fetch_one(&mut *tx)
            .await?;
            if let Some(library) = library {
                crate::jobs::enqueue_in(
                    &mut tx,
                    "acquisition_import",
                    json!({"acquisition_id":acquisition.id,"library_id":library}),
                    format!("acquisition_import:{}", acquisition.id),
                )
                .await?;
            }
        }
    } else if missing_due {
        sqlx::query("UPDATE acquisitions SET status='missing' WHERE id=$1")
            .bind(acquisition.id)
            .execute(&mut *tx)
            .await?;
        requests::record_change(
            &mut tx,
            acquisition.request_id,
            "needs_attention",
            Some("download_missing"),
        )
        .await?;
    }
    tx.commit().await?;
    Ok(())
}

pub async fn schedule(state: &AppState) -> Result<()> {
    crate::jobs::enqueue(state, "reconcile", json!({}), "reconcile".into())
        .await
        .map_err(|_| anyhow::anyhow!("Download tracking could not be scheduled"))?;
    Ok(())
}

pub async fn reconcile(state: &AppState) -> Result<Option<Duration>> {
    let Ok(store) = state.downloader.store().await else {
        return Ok(Some(Duration::from_secs(60)));
    };
    let pending: Vec<Acquisition> = sqlx::query_as(sqlx::AssertSqlSafe(format!(
        "SELECT id,request_id,download_id FROM acquisitions WHERE status IN {ACTIVE} ORDER BY submitted_at,id"
    )))
    .fetch_all(&state.db)
    .await?;
    let downloads: HashMap<String, Snapshot> = store
        .snapshots()
        .await
        .into_iter()
        .map(|download| (download.id.to_string(), download))
        .collect();
    for acquisition in &pending {
        let download = acquisition
            .download_id
            .as_deref()
            .and_then(|id| downloads.get(id));
        apply(state, acquisition, download).await?;
    }
    match store.forecast().await {
        Ok(forecast) => {
            sqlx::query("UPDATE downloader_settings SET space=$1,space_checked_at=now()")
                .bind(sqlx::types::Json(forecast))
                .execute(&state.db)
                .await?;
        }
        Err(error) => {
            tracing::warn!(error_code = "download_space_unknown", cause = %error, "Free download space unknown");
        }
    }
    Ok(Some(Duration::from_secs(if pending.is_empty() {
        60
    } else {
        5
    })))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn engine_states_map_to_download_and_request_progress() {
        for status in ["Repairing", "Extracting"] {
            assert_eq!(
                status_change(status),
                ("post_processing", "downloading", "download_post_processing")
            );
        }
        assert_eq!(
            status_change("Completed"),
            ("validating", "validating", "download_completed")
        );
        assert_eq!(
            status_change("Failed"),
            ("needs_attention", "needs_attention", "download_failed")
        );
        assert_eq!(
            status_change("Paused"),
            ("paused", "downloading", "download_paused")
        );
        assert_eq!(
            status_change("Queued"),
            ("queued", "submitted", "download_queued")
        );
        assert_eq!(
            status_change("Downloading"),
            ("downloading", "downloading", "download_active")
        );
    }
}
