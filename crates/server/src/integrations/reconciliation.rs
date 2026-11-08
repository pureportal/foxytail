use super::{
    Integration, sab,
    slots::{self, Slot},
};
use crate::{AppState, requests};
use anyhow::{Result, ensure};
use serde_json::json;
use std::{collections::HashMap, time::Duration};
use uuid::Uuid;

#[derive(sqlx::FromRow)]
struct Acquisition {
    id: Uuid,
    request_id: Uuid,
    nzo_id: Option<String>,
    previous_nzo_id: Option<String>,
}

async fn fetch_slots(
    state: &AppState,
    integration: &Integration,
    filter: &str,
    value: String,
    limit: usize,
) -> Result<Vec<Slot>> {
    let mut found = HashMap::new();
    for collection in ["queue", "history"] {
        let response = sab(
            state,
            integration,
            vec![
                ("mode", collection.to_owned()),
                (filter, value.clone()),
                ("limit", limit.to_string()),
            ],
        )
        .await?;
        for slot in slots::parse(&response, collection)? {
            found.insert(slot.nzo_id.clone(), slot);
        }
    }
    Ok(found.into_values().collect())
}

fn status_change(status: &str) -> (&'static str, &'static str, &'static str) {
    match status {
        "Completed" => ("validating", "validating", "download_completed"),
        "Failed" => ("needs_attention", "needs_attention", "download_failed"),
        "Deleted" => ("missing", "needs_attention", "download_missing"),
        "Paused" => ("paused", "downloading", "download_paused"),
        "Queued" | "Idle" | "Grabbing" | "Propagating" => {
            ("queued", "submitted", "download_queued")
        }
        "QuickCheck" | "Verifying" | "Repairing" | "Extracting" | "Moving" | "Running" => {
            ("post_processing", "downloading", "download_post_processing")
        }
        _ => ("downloading", "downloading", "download_active"),
    }
}

async fn apply(state: &AppState, acquisition: &Acquisition, slot: Option<&Slot>) -> Result<()> {
    let mut tx = state.db.begin().await?;
    let request_status: String =
        sqlx::query_scalar("SELECT status FROM requests WHERE id=$1 FOR UPDATE")
            .bind(acquisition.request_id)
            .fetch_one(&mut *tx)
            .await?;
    let (status, missing_due, nzo_id, previous_nzo_id): (String, bool, Option<String>, Option<String>) = sqlx::query_as("SELECT status,last_seen_at<now()-interval '5 minutes',nzo_id,details->>'previous_nzo_id' FROM acquisitions WHERE id=$1 FOR UPDATE")
        .bind(acquisition.id).fetch_one(&mut *tx).await?;
    if !matches!(
        status.as_str(),
        "submitting"
            | "submission_unknown"
            | "submitted"
            | "queued"
            | "paused"
            | "downloading"
            | "post_processing"
            | "retry_unknown"
    ) || matches!(
        request_status.as_str(),
        "available" | "cancelled" | "rejected" | "importing"
    ) {
        tx.commit().await?;
        return Ok(());
    }
    if let Some(slot) = slot {
        if nzo_id != acquisition.nzo_id || previous_nzo_id != acquisition.previous_nzo_id {
            tx.commit().await?;
            return Ok(());
        }
        let (download_status, mut next_request, reason) = status_change(&slot.status);
        if next_request == "submitted" && request_status == "downloading" {
            next_request = "downloading";
        }
        sqlx::query(
            "UPDATE acquisitions SET nzo_id=$2,status=$3,details=(details-'submission_error') || $4,last_seen_at=now() WHERE id=$1",
        )
        .bind(acquisition.id)
        .bind(&slot.nzo_id)
        .bind(download_status)
        .bind(json!({"status":slot.status,"percentage":slot.percentage}))
        .execute(&mut *tx)
        .await?;
        let retried = slot.status == "Failed"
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
        if slot.status == "Completed" {
            let library: Option<Uuid> = sqlx::query_scalar(
                "UPDATE acquisitions SET source_directory=$2 WHERE id=$1 RETURNING library_id",
            )
            .bind(acquisition.id)
            .bind(&slot.storage)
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
        sqlx::query("UPDATE acquisitions SET status='missing',details=details||jsonb_build_object('submission_error',CASE WHEN nzo_id IS NULL THEN 'submission_unconfirmed' ELSE NULL END) WHERE id=$1")
            .bind(acquisition.id)
            .execute(&mut *tx)
            .await?;
        requests::record_change(
            &mut tx,
            acquisition.request_id,
            "needs_attention",
            Some(if nzo_id.is_some() {
                "download_missing"
            } else {
                "submission_unconfirmed"
            }),
        )
        .await?;
    }
    tx.commit().await?;
    Ok(())
}

pub async fn reconcile(state: &AppState, id: Uuid) -> Result<Option<Duration>> {
    let integration: Option<Integration> = sqlx::query_as("SELECT id,kind,base_url,encrypted_secret,options FROM integrations WHERE id=$1 AND enabled")
        .bind(id).fetch_optional(&state.db).await?;
    let Some(integration) = integration else {
        return Ok(None);
    };
    ensure!(
        crate::integrations::is_downloader(&integration.kind),
        "Not a downloader integration"
    );
    let pending: Vec<Acquisition> = sqlx::query_as("SELECT id,request_id,nzo_id,details->>'previous_nzo_id' AS previous_nzo_id FROM acquisitions WHERE integration_id=$1 AND status IN ('submitting','submission_unknown','submitted','queued','paused','downloading','post_processing','retry_unknown') ORDER BY submitted_at,id")
        .bind(id).fetch_all(&state.db).await?;
    let known: Vec<_> = pending
        .iter()
        .filter(|acquisition| acquisition.nzo_id.is_some())
        .collect();
    for chunk in known.chunks(50) {
        let identifiers = chunk
            .iter()
            .map(|acquisition| acquisition.nzo_id.as_deref().unwrap())
            .collect::<Vec<_>>();
        let slots = fetch_slots(state, &integration, "nzo_ids", identifiers.join(","), 50).await?;
        ensure!(
            slots
                .iter()
                .all(|slot| identifiers.contains(&slot.nzo_id.as_str())),
            "Unexpected download identifier"
        );
        let slots: HashMap<_, _> = slots
            .into_iter()
            .map(|slot| (slot.nzo_id.clone(), slot))
            .collect();
        for acquisition in chunk {
            apply(
                state,
                acquisition,
                slots.get(acquisition.nzo_id.as_deref().unwrap()),
            )
            .await?;
        }
    }
    for acquisition in pending
        .iter()
        .filter(|acquisition| acquisition.nzo_id.is_none())
    {
        let slots = fetch_slots(
            state,
            &integration,
            "search",
            format!("foxytail-{}", acquisition.id),
            100,
        )
        .await?;
        let matches: Vec<_> = slots
            .iter()
            .filter(|slot| {
                slot.acquisition_id == Some(acquisition.id)
                    && Some(slot.nzo_id.as_str()) != acquisition.previous_nzo_id.as_deref()
            })
            .collect();
        ensure!(matches.len() <= 1, "Ambiguous download identity");
        apply(state, acquisition, matches.first().copied()).await?;
    }
    let jitter = (Uuid::new_v4().as_u128() % 11) as u64;
    Ok(Some(Duration::from_secs(
        if pending.is_empty() { 60 } else { 15 } + jitter,
    )))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn completion_is_separate_from_post_processing_and_failures() {
        for status in [
            "QuickCheck",
            "Verifying",
            "Repairing",
            "Extracting",
            "Moving",
            "Running",
        ] {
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
            status_change("Deleted"),
            ("missing", "needs_attention", "download_missing")
        );
        assert_eq!(
            status_change("Paused"),
            ("paused", "downloading", "download_paused")
        );
    }
}
