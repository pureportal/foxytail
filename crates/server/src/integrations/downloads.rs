use super::download_controls;
use crate::{
    AppState, auth,
    error::{ApiError, ApiResult},
};
use axum::{
    Json,
    extract::State,
    http::{HeaderMap, StatusCode},
};
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};
use uuid::Uuid;

#[derive(Deserialize, Serialize, utoipa::ToSchema)]
pub struct Download {
    acquisition_id: Uuid,
    download_id: String,
    request_id: Uuid,
    title: String,
    status: String,
    stale: bool,
    percentage: Option<f64>,
    size: Option<u64>,
    downloaded: Option<u64>,
    speed: Option<f64>,
    error: Option<String>,
    import_state: Option<String>,
}

#[derive(Deserialize, Serialize, utoipa::ToSchema)]
pub struct DownloadSpace {
    total: u64,
    available: u64,
    buffer: u64,
    planned: u64,
    fitting: u32,
    waiting: u32,
}

#[derive(Serialize, utoipa::ToSchema)]
pub struct Downloads {
    queue: Vec<Download>,
    history: Vec<Download>,
    submissions: Vec<super::submissions::review::SubmissionStatus>,
    space: Option<DownloadSpace>,
}

#[utoipa::path(get, path = "/api/v1/downloads", operation_id = "downloads_list", tag = "downloads", responses((status = 200, body = Downloads), (status = "default", body = crate::api::models::Error)), security(("bearer" = []), ("cookie" = [])))]
pub async fn queue(
    State(state): State<AppState>,
    headers: HeaderMap,
) -> ApiResult<Json<Downloads>> {
    let identity = auth::authenticate(&state, &headers).await?;
    identity.require_admin()?;
    let rows:Vec<Value>=sqlx::query_scalar("SELECT jsonb_build_object('acquisition_id',a.id,'download_id',a.download_id,'request_id',r.id,'title',r.title,'status',CASE a.status WHEN 'paused' THEN 'Paused' WHEN 'queued' THEN 'Queued' WHEN 'submitted' THEN 'Queued' WHEN 'downloading' THEN 'Downloading' WHEN 'post_processing' THEN coalesce(a.details->>'status','Running') WHEN 'cancelled' THEN 'Deleted' WHEN 'needs_attention' THEN coalesce(a.details->>'status','Failed') WHEN 'missing' THEN 'Missing' WHEN 'validating' THEN 'Completed' WHEN 'importing' THEN 'Completed' WHEN 'imported' THEN 'Completed' WHEN 'available' THEN 'Completed' ELSE initcap(replace(a.status,'_',' ')) END,'stale',a.status IN ('submitted','queued','paused','downloading','post_processing') AND a.last_seen_at<now()-interval '90 seconds','percentage',a.details->'percentage','size',a.details->'size','downloaded',a.details->'downloaded','speed',CASE WHEN a.status='downloading' THEN a.details->'speed' END,'error',a.details->>'download_error','import_state',CASE WHEN a.library_id IS NOT NULL THEN a.status END,'history',a.status IN ('validating','importing','imported','available','needs_attention','missing','cancelled')) FROM acquisitions a JOIN requests r ON r.id=a.request_id WHERE a.download_id IS NOT NULL AND (NOT r.protected OR ($1 AND r.profile_id=$2)) ORDER BY a.submitted_at DESC,a.id LIMIT 1000")
        .bind(identity.unlocked).bind(identity.profile_id).fetch_all(&state.db).await?;
    let mut queue = Vec::new();
    let mut history = Vec::new();
    for row in rows {
        let completed = row["history"] == true;
        let download: Download = serde_json::from_value(row).map_err(|_| {
            ApiError(
                StatusCode::INTERNAL_SERVER_ERROR,
                "response_contract_failure",
            )
        })?;
        if completed {
            history.push(download);
        } else {
            queue.push(download);
        }
    }
    let submissions = super::submissions::review::pending(&state, &identity).await?;
    let space: Option<sqlx::types::Json<DownloadSpace>> = sqlx::query_scalar(
        "SELECT space FROM downloader_settings WHERE space_checked_at>now()-interval '2 minutes'",
    )
    .fetch_optional(&state.db)
    .await?
    .flatten();
    Ok(Json(Downloads {
        queue,
        history,
        submissions,
        space: space.map(|space| space.0),
    }))
}

#[derive(Deserialize, utoipa::ToSchema)]
#[serde(deny_unknown_fields)]
pub struct Action {
    action: String,
    download_id: Option<Uuid>,
    request_id: Option<Uuid>,
    nzb: Option<String>,
    confirmation: Option<crate::acquisition_import::ImportConfirmation>,
}

#[utoipa::path(post, path = "/api/v1/downloads/action", operation_id = "downloads_action", tag = "downloads", request_body = Action, responses((status = 200, body = Value), (status = 202, body = super::submissions::SubmissionStarted), (status = "default", body = crate::api::models::Error)), security(("bearer" = []), ("cookie" = [], "csrf" = [])))]
pub async fn action(
    State(state): State<AppState>,
    headers: HeaderMap,
    Json(input): Json<Action>,
) -> ApiResult<(StatusCode, Json<Value>)> {
    let identity = auth::authenticate(&state, &headers).await?;
    identity.require_admin()?;
    if input.action == "submit" {
        let request_id = input
            .request_id
            .ok_or(ApiError(StatusCode::BAD_REQUEST, "request_required"))?;
        let nzb = input
            .nzb
            .ok_or(ApiError(StatusCode::BAD_REQUEST, "nzb_required"))?;
        let library = {
            let mut connection = state.db.acquire().await?;
            match crate::catalog::destinations::for_request(&mut connection, request_id).await {
                Ok(destination) => Some(destination.library),
                Err(ApiError(_, "library_folder_unavailable")) => None,
                Err(error) => return Err(error),
            }
        };
        return super::submissions::submit(
            &state,
            &headers,
            super::submissions::Submission {
                request_id,
                nzb,
                library_id: library,
                folder_id: None,
                release_id: None,
            },
        )
        .await;
    }
    let download = input
        .download_id
        .ok_or(ApiError(StatusCode::BAD_REQUEST, "download_id_required"))?;
    let acquisition = match input.action.as_str() {
        "reinspect" => {
            crate::acquisition_import::reinspect::schedule(&state, &identity, download).await?
        }
        "import" => {
            crate::acquisition_import::schedule(&state, &identity, download, input.confirmation)
                .await?
        }
        action => {
            download_controls::perform(&state, &identity, action, download).await?;
            return Ok((StatusCode::OK, Json(json!({"status":true}))));
        }
    };
    Ok((
        StatusCode::OK,
        Json(json!({"acquisition_id":acquisition,"status":true})),
    ))
}
