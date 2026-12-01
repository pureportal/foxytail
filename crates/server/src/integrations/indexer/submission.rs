use super::{SelectRelease, selection, transport};
use crate::{
    AppState,
    auth::Identity,
    error::{ApiError, ApiResult},
    integrations::{Integration, nzb, submissions},
    metadata,
};
use axum::http::StatusCode;
use serde::{Deserialize, Serialize};
use uuid::Uuid;

#[derive(Deserialize, Serialize)]
pub(crate) struct Input {
    pub release_id: Uuid,
    pub target: SelectRelease,
}

pub(crate) struct Prepared {
    request_id: Uuid,
    input: Input,
    nzb: String,
}

pub(crate) async fn prepare(
    state: &AppState,
    identity: &Identity,
    indexer: &Integration,
    request_id: Uuid,
    input: Input,
) -> ApiResult<Prepared> {
    let mut tx = state.db.begin().await?;
    let selected = selection::authorize(
        &mut tx,
        request_id,
        input.release_id,
        selection::Chooser::Owner,
    )
    .await?;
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
    tx.commit().await?;
    let nzb = fetch(state, indexer, &selected.guid).await?;
    Ok(Prepared {
        request_id,
        input,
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
        submissions::Submission {
            request_id,
            nzb: prepared.nzb,
            library_id: Some(prepared.input.target.library_id),
            folder_id: prepared.input.target.folder_id,
            release_id: Some(prepared.input.release_id),
        },
    )
    .await?;
    Ok((request_id, started))
}
