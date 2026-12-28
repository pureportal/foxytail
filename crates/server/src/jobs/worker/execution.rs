use crate::{AppState, jobs::scan_library};
use anyhow::Result;
use serde_json::Value;
use std::time::Duration;
use uuid::Uuid;

pub(super) async fn execute(
    state: &AppState,
    kind: &str,
    payload: &Value,
    owner: Uuid,
) -> Result<Option<Duration>> {
    match kind {
        "request_coverage" => crate::requests::coverage::library(
            state,
            serde_json::from_value(payload["library_id"].clone())?,
        )
        .await
        .map(|_| None)
        .map_err(|error| anyhow::anyhow!(error.1)),
        "automatic_acquire" => crate::integrations::indexer::automatic::run(
            state,
            serde_json::from_value(payload["automatic_id"].clone())?,
            owner,
        )
        .await
        .map(|_| None),
        "download_submit" => crate::integrations::submissions::run(
            state,
            serde_json::from_value(payload["acquisition_id"].clone())?,
            owner,
        )
        .await
        .map(|_| None),
        "provider_operation" => crate::provider_operations::run(
            state,
            serde_json::from_value(payload["operation_id"].clone())?,
            owner,
        )
        .await
        .map(|_| None),
        "release_search" => {
            crate::integrations::indexer::monitor::run(
                state,
                serde_json::from_value(payload["request_id"].clone())?,
            )
            .await
        }
        "scan" => scan_library(
            state,
            serde_json::from_value(payload["library_id"].clone())?,
        )
        .await
        .map(|_| None),
        "music_index" => crate::music::index::rebuild(
            state,
            serde_json::from_value(payload["library_id"].clone())?,
        )
        .await
        .map(|_| None),
        "title_details" => {
            crate::metadata::details::refresh_library(
                state,
                serde_json::from_value(payload["library_id"].clone())?,
            )
            .await
        }
        "metadata_merge" => crate::metadata::remerge_library(
            state,
            serde_json::from_value(payload["library_id"].clone())?,
        )
        .await
        .map(|_| None),
        "storage_balance" => crate::balance::step(state).await,
        "segment_detection" => crate::segments::detection::step(state).await,
        "artwork_maintenance" => crate::artwork::maintenance::maintain(state)
            .await
            .map(|_| None),
        "release_history_maintenance" => {
            crate::integrations::indexer::maintenance::maintain(state).await
        }
        "artwork_refresh" => crate::artwork::refresh::run(state).await,
        "auto_requests" => crate::auto_requests::run(state).await,
        "followed_series" => crate::following::tracking::run(state).await,
        "quality_upgrades" => crate::integrations::indexer::upgrade::run(state).await,
        "quality_replace" => {
            crate::integrations::indexer::upgrade::replace(
                state,
                serde_json::from_value(payload["request_id"].clone())?,
            )
            .await
        }
        "artwork_repair" => {
            crate::artwork::repair::run(state, serde_json::from_value(payload["target"].clone())?)
                .await
                .map(|_| None)
        }
        "acquisition_inspect" => crate::acquisition_import::inspect(
            state,
            serde_json::from_value(payload["acquisition_id"].clone())?,
        )
        .await
        .map(|_| None),
        "ai_import_review" => {
            crate::acquisition_import::autopilot::review(
                state,
                serde_json::from_value(payload["acquisition_id"].clone())?,
            )
            .await
        }
        "ai_request_recovery" => {
            crate::requests::recovery::review(
                state,
                serde_json::from_value(payload["request_id"].clone())?,
            )
            .await
        }
        "request_recovery" => crate::requests::recovery::sweep(state).await,
        "ai_release_names" => {
            crate::integrations::indexer::names::review(
                state,
                serde_json::from_value(payload["request_id"].clone())?,
            )
            .await
        }
        "ai_release_identity" => {
            crate::integrations::indexer::identity::review(
                state,
                serde_json::from_value(payload["request_id"].clone())?,
            )
            .await
        }
        "acquisition_import" => crate::acquisition_import::run(
            state,
            serde_json::from_value(payload["acquisition_id"].clone())?,
        )
        .await
        .map(|_| None),
        "transcode" => crate::playback::cache::generate(
            state,
            serde_json::from_value(payload["artifact_id"].clone())?,
        )
        .await
        .map(|_| None),
        "import" => {
            crate::imports::run(state, serde_json::from_value(payload["import_id"].clone())?)
                .await
                .map(|_| None)
        }
        "upload_import" => {
            crate::uploads::run(state, serde_json::from_value(payload["upload_id"].clone())?)
                .await
                .map(|_| None)
        }
        "reconcile" => crate::integrations::reconcile(state).await,
        "download_cleanup" => crate::integrations::download_cleanup::run(state).await,
        "title_removal" => crate::catalog::removal::run(state).await,
        "download_control" => crate::integrations::download_controls::execute(state, payload).await,
        _ => Err(anyhow::anyhow!("Unknown job kind")),
    }
}
