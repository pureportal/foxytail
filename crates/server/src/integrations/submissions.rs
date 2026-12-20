mod binding;
mod delivery;
mod outcome;
pub mod review;

use super::{Integration, nzb};
use crate::{
    AppState,
    auth::{self, Identity},
    error::{ApiError, ApiResult},
    jobs, requests, security,
};
use axum::{
    Json,
    http::{HeaderMap, StatusCode},
};
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};
use uuid::Uuid;

pub(crate) use delivery::{fail_exhausted, run};

pub(crate) struct Submission {
    pub request_id: Uuid,
    pub nzb: String,
    pub library_id: Option<Uuid>,
    pub folder_id: Option<Uuid>,
    pub release_id: Option<Uuid>,
}

#[derive(Deserialize, Serialize, utoipa::ToSchema)]
#[schema(rename_all = "camelCase")]
pub struct SubmissionStarted {
    pub acquisition_id: Uuid,
}

pub(crate) async fn stage(
    state: &AppState,
    tx: &mut sqlx::Transaction<'_, sqlx::Postgres>,
    identity: &Identity,
    input: Submission,
) -> ApiResult<SubmissionStarted> {
    nzb::validate(&input.nzb).map_err(|_| ApiError(StatusCode::BAD_REQUEST, "invalid_nzb"))?;
    identity.require_admin()?;
    let request = binding::read(tx, input.request_id).await?;
    request.authorize(identity)?;
    if request.status != "monitoring" {
        return Err(ApiError(StatusCode::CONFLICT, "request_not_ready"));
    }
    if let Some(library) = input.library_id {
        crate::acquisition_import::authorize_target(
            tx,
            identity,
            library,
            &request.kind,
            request.protected,
        )
        .await?;
        if input.folder_id.is_some() {
            let section = crate::catalog::sections::of_request(tx, input.request_id).await?;
            crate::catalog::folders::destination(
                tx,
                library,
                &request.kind,
                section,
                input.folder_id,
            )
            .await?;
        }
    }
    persist(
        state,
        tx,
        input,
        request,
        Issuer {
            profile: identity.profile_id,
            session: Some(identity.session_id),
            automatic: None,
        },
    )
    .await
}

pub(crate) async fn stage_automatic(
    state: &AppState,
    tx: &mut sqlx::Transaction<'_, sqlx::Postgres>,
    automatic: Uuid,
    profile: Uuid,
    input: Submission,
) -> ApiResult<SubmissionStarted> {
    nzb::validate(&input.nzb).map_err(|_| ApiError(StatusCode::BAD_REQUEST, "invalid_nzb"))?;
    let request = binding::read(tx, input.request_id).await?;
    let library = input
        .library_id
        .ok_or(ApiError(StatusCode::BAD_REQUEST, "import_library_required"))?;
    super::indexer::automatic::authority::authorize(
        tx,
        automatic,
        input.request_id,
        profile,
        library,
        None,
    )
    .await?;
    persist(
        state,
        tx,
        input,
        request,
        Issuer {
            profile,
            session: None,
            automatic: Some(automatic),
        },
    )
    .await
}

struct Issuer {
    profile: Uuid,
    session: Option<Uuid>,
    automatic: Option<Uuid>,
}

async fn persist(
    state: &AppState,
    tx: &mut sqlx::Transaction<'_, sqlx::Postgres>,
    input: Submission,
    request: binding::Request,
    issuer: Issuer,
) -> ApiResult<SubmissionStarted> {
    if request.status != "monitoring" {
        return Err(ApiError(StatusCode::CONFLICT, "request_not_ready"));
    }
    let active:bool=sqlx::query_scalar("SELECT EXISTS(SELECT 1 FROM acquisitions WHERE request_id=$1 AND status IN ('pending_submission','submitting','submitted','queued','paused','downloading','post_processing','validating','importing'))")
        .bind(input.request_id).fetch_one(&mut **tx).await?;
    if active {
        return Err(ApiError(StatusCode::CONFLICT, "request_acquisition_active"));
    }
    let indexer = if let Some(release) = input.release_id {
        let selected = super::indexer::selection::authorize(
            tx,
            input.request_id,
            release,
            if issuer.automatic.is_some() {
                super::indexer::selection::Chooser::Automatic
            } else {
                super::indexer::selection::Chooser::Owner
            },
        )
        .await?;
        Some(selected.indexer)
    } else {
        None
    };
    let encrypted = security::encrypt(&input.nzb, &state.config.master_key)
        .map_err(|_| ApiError(StatusCode::INTERNAL_SERVER_ERROR, "encryption_failed"))?;
    let acquisition = Uuid::new_v4();
    sqlx::query("INSERT INTO acquisitions(id,request_id,fingerprint,status,library_id,release_id,folder_id) VALUES($1,$2,$3,'pending_submission',$4,$5,$6)")
        .bind(acquisition).bind(input.request_id).bind(security::digest(&input.nzb))
        .bind(input.library_id).bind(input.release_id).bind(input.library_id.and(input.folder_id)).execute(&mut **tx).await?;
    sqlx::query("INSERT INTO download_submissions(acquisition_id,session_id,profile_id,request_fingerprint,encrypted_nzb,indexer_id,indexer_signature,automatic_id) VALUES($1,$2,$3,$4,$5,$6,$7,$8)")
        .bind(acquisition).bind(issuer.session).bind(issuer.profile)
        .bind(request.fingerprint).bind(encrypted).bind(indexer.as_ref().map(|indexer|indexer.id))
        .bind(indexer.as_ref().map(Integration::configuration_signature)).bind(issuer.automatic).execute(&mut **tx).await?;
    if let Some(automatic) = issuer.automatic {
        sqlx::query("UPDATE automatic_acquisitions SET state='staged',acquisition_id=$2,updated_at=now() WHERE id=$1 AND state='queued'").bind(automatic).bind(acquisition).execute(&mut **tx).await?;
    }
    requests::record_change(
        tx,
        input.request_id,
        "selected",
        Some(if issuer.automatic.is_some() {
            "release_selected_automatically"
        } else if input.release_id.is_some() {
            "release_selected"
        } else {
            "download_submission_queued"
        }),
    )
    .await?;
    jobs::enqueue_in(
        tx,
        "download_submit",
        json!({"acquisition_id":acquisition}),
        format!("download_submit:{acquisition}"),
    )
    .await?;
    Ok(SubmissionStarted {
        acquisition_id: acquisition,
    })
}

pub(super) async fn submit(
    state: &AppState,
    headers: &HeaderMap,
    input: Submission,
) -> ApiResult<(StatusCode, Json<Value>)> {
    let identity = auth::authenticate(state, headers).await?;
    let mut tx = state.db.begin().await?;
    let identity =
        auth::session_identity(&mut tx, identity.session_id, identity.profile_id).await?;
    let started = stage(state, &mut tx, &identity, input).await?;
    tx.commit().await?;
    Ok((StatusCode::ACCEPTED, Json(json!(started))))
}
