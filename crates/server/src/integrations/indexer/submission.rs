use super::{SelectRelease, selection, transport};
use crate::{
    AppState,
    auth::Identity,
    error::{ApiError, ApiResult},
    integrations::{self, Integration, nzb, submissions},
    metadata,
};
use axum::http::StatusCode;
use serde::{Deserialize, Serialize};
use uuid::Uuid;

#[derive(Deserialize, Serialize)]
pub(crate) struct Input {
    pub release_id: Uuid,
    pub target: SelectRelease,
    pub downloader_signature: String,
}

pub(crate) struct Prepared {
    request_id: Uuid,
    input: Input,
    downloader: Integration,
    nzb: String,
}

pub(crate) async fn prepare(
    state: &AppState,
    identity: &Identity,
    indexer: &Integration,
    request_id: Uuid,
    input: Input,
) -> ApiResult<Prepared> {
    let downloader = integrations::get(state, input.target.downloader_id).await?;
    if !crate::integrations::is_downloader(&downloader.kind)
        || downloader.configuration_signature() != input.downloader_signature
    {
        return Err(ApiError(
            StatusCode::CONFLICT,
            "provider_configuration_changed",
        ));
    }
    let mut tx = state.db.begin().await?;
    let selected = selection::authorize(&mut tx, request_id, input.release_id).await?;
    if selected.indexer.id != indexer.id
        || selected.indexer.configuration_signature() != indexer.configuration_signature()
    {
        return Err(ApiError(StatusCode::CONFLICT, "release_search_stale"));
    }
    let (kind, protected): (String, bool) =
        sqlx::query_as("SELECT kind,protected FROM requests WHERE id=$1")
            .bind(request_id)
            .fetch_one(&mut *tx)
            .await?;
    crate::acquisition_import::authorize_target(
        &mut tx,
        identity,
        input.target.library_id,
        &kind,
        protected,
    )
    .await?;
    if downloader.options.get("download_path").is_none() {
        return Err(ApiError(StatusCode::BAD_REQUEST, "import_not_configured"));
    }
    tx.commit().await?;
    let nzb = fetch(state, indexer, &selected.guid).await?;
    Ok(Prepared {
        request_id,
        input,
        downloader,
        nzb,
    })
}

pub(super) async fn fetch(
    state: &AppState,
    indexer: &Integration,
    guid: &str,
) -> ApiResult<String> {
    let nzb = transport::request(
        state,
        indexer,
        &[("t", "get".into()), ("id", guid.to_owned())],
        nzb::MAX_BYTES,
    )
    .await?;
    if nzb::validate(&nzb).is_err() {
        metadata::transport::failure(state, indexer, None).await?;
        return Err(ApiError(StatusCode::BAD_GATEWAY, "invalid_indexer_nzb"));
    }
    metadata::transport::success(state, indexer).await?;
    Ok(nzb)
}

pub(crate) async fn publish(
    state: &AppState,
    tx: &mut sqlx::Transaction<'_, sqlx::Postgres>,
    identity: &Identity,
    prepared: Prepared,
) -> ApiResult<(Uuid, submissions::SubmissionStarted)> {
    let request_id = prepared.request_id;
    let started = submissions::stage(
        state,
        tx,
        identity,
        &prepared.downloader,
        submissions::Submission {
            request_id,
            nzb: prepared.nzb,
            category: prepared.input.target.category,
            library_id: Some(prepared.input.target.library_id),
            folder_id: prepared.input.target.folder_id,
            release_id: Some(prepared.input.release_id),
        },
    )
    .await?;
    Ok((request_id, started))
}
