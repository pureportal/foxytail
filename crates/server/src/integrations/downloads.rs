use super::{Integration, download_controls, get, slots::valid_download_id};
use crate::{
    AppState, auth,
    error::{ApiError, ApiResult},
};
use axum::{
    Json,
    extract::{Path, State},
    http::{HeaderMap, StatusCode},
};
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};
use uuid::Uuid;

#[derive(Deserialize, Serialize, utoipa::ToSchema)]
pub struct Download {
    acquisition_id: Uuid,
    nzo_id: String,
    request_id: Uuid,
    title: String,
    status: String,
    stale: bool,
    percentage: Option<f64>,
    import_state: Option<String>,
}

#[derive(Serialize, utoipa::ToSchema)]
pub struct Downloads {
    queue: Vec<Download>,
    history: Vec<Download>,
    submissions: Vec<super::submissions::review::SubmissionStatus>,
}

async fn sab_integration(state: &AppState, id: Uuid) -> ApiResult<Integration> {
    let integration = get(state, id).await?;
    if !crate::integrations::is_downloader(&integration.kind) {
        return Err(ApiError(StatusCode::BAD_REQUEST, "downloader_required"));
    }
    Ok(integration)
}

#[utoipa::path(get, path = "/api/v1/integrations/{id}/queue", operation_id = "integrations_queue", tag = "integrations", params(("id" = Uuid, Path)), responses((status = 200, body = Downloads), (status = "default", body = crate::api::models::Error)), security(("bearer" = []), ("cookie" = [])))]
pub async fn queue(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(id): Path<Uuid>,
) -> ApiResult<Json<Downloads>> {
    let identity = auth::authenticate(&state, &headers).await?;
    identity.require_admin()?;
    let integration = sab_integration(&state, id).await?;
    let rows:Vec<Value>=sqlx::query_scalar("SELECT jsonb_build_object('acquisition_id',a.id,'nzo_id',a.nzo_id,'request_id',r.id,'title',r.title,'status',CASE a.status WHEN 'paused' THEN 'Paused' WHEN 'queued' THEN 'Queued' WHEN 'submitted' THEN 'Queued' WHEN 'downloading' THEN 'Downloading' WHEN 'post_processing' THEN coalesce(a.details->>'status','Running') WHEN 'cancelled' THEN 'Deleted' WHEN 'needs_attention' THEN coalesce(a.details->>'status','Failed') WHEN 'missing' THEN 'Missing' WHEN 'validating' THEN 'Completed' WHEN 'importing' THEN 'Completed' WHEN 'imported' THEN 'Completed' WHEN 'available' THEN 'Completed' ELSE initcap(replace(a.status,'_',' ')) END,'stale',a.status IN ('submitted','queued','paused','downloading','post_processing') AND a.last_seen_at<now()-interval '90 seconds','percentage',a.details->'percentage','import_state',CASE WHEN a.library_id IS NOT NULL THEN a.status END,'history',a.status IN ('validating','importing','imported','available','needs_attention','missing','cancelled')) FROM acquisitions a JOIN requests r ON r.id=a.request_id WHERE a.integration_id=$1 AND a.nzo_id IS NOT NULL AND (NOT r.protected OR ($2 AND r.profile_id=$3)) ORDER BY a.submitted_at DESC,a.id LIMIT 1000")
        .bind(integration.id).bind(identity.unlocked).bind(identity.profile_id).fetch_all(&state.db).await?;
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
    let submissions =
        super::submissions::review::pending(&state, &identity, integration.id).await?;
    Ok(Json(Downloads {
        queue,
        history,
        submissions,
    }))
}

#[derive(Deserialize, utoipa::ToSchema)]
pub struct Action {
    action: String,
    nzo_id: Option<String>,
    request_id: Option<Uuid>,
    nzb: Option<String>,
    category: Option<String>,
    confirmation: Option<crate::acquisition_import::ImportConfirmation>,
}

#[utoipa::path(post, path = "/api/v1/integrations/{id}/action", operation_id = "integrations_action", tag = "integrations", request_body = Action, params(("id" = Uuid, Path)), responses((status = 200, body = Value), (status = 202, body = super::submissions::SubmissionStarted), (status = "default", body = crate::api::models::Error)), security(("bearer" = []), ("cookie" = [], "csrf" = [])))]
pub async fn action(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(id): Path<Uuid>,
    Json(input): Json<Action>,
) -> ApiResult<(StatusCode, Json<Value>)> {
    let identity = auth::authenticate(&state, &headers).await?;
    identity.require_admin()?;
    let integration = sab_integration(&state, id).await?;
    if input.action == "reinspect" {
        let nzo = input
            .nzo_id
            .ok_or(ApiError(StatusCode::BAD_REQUEST, "download_id_required"))?;
        if !valid_download_id(&nzo) {
            return Err(ApiError(StatusCode::BAD_REQUEST, "invalid_download_id"));
        }
        let acquisition =
            crate::acquisition_import::reinspect::schedule(&state, &integration, &identity, &nzo)
                .await?;
        return Ok((
            StatusCode::OK,
            Json(json!({"acquisition_id":acquisition,"status":true})),
        ));
    }
    if input.action == "import" {
        let nzo = input
            .nzo_id
            .ok_or(ApiError(StatusCode::BAD_REQUEST, "download_id_required"))?;
        if !valid_download_id(&nzo) {
            return Err(ApiError(StatusCode::BAD_REQUEST, "invalid_download_id"));
        }
        let acquisition = crate::acquisition_import::schedule(
            &state,
            &integration,
            &identity,
            &nzo,
            input.confirmation,
        )
        .await?;
        return Ok((
            StatusCode::OK,
            Json(json!({"acquisition_id":acquisition,"status":true})),
        ));
    }
    if input.action == "submit" {
        let request_id = input
            .request_id
            .ok_or(ApiError(StatusCode::BAD_REQUEST, "request_required"))?;
        let nzb = input
            .nzb
            .ok_or(ApiError(StatusCode::BAD_REQUEST, "nzb_required"))?;
        let library = {
            let mut connection = state.db.acquire().await?;
            match crate::catalog::destinations::for_request(
                &mut connection,
                identity.profile_id,
                request_id,
            )
            .await
            {
                Ok(destination) => Some(destination.library),
                Err(ApiError(_, "library_folder_unavailable")) => None,
                Err(error) => return Err(error),
            }
        };
        super::submissions::submit(
            &state,
            &headers,
            &integration,
            super::submissions::Submission {
                request_id,
                nzb,
                category: input.category.unwrap_or_default(),
                library_id: library,
                folder_id: None,
                release_id: None,
            },
        )
        .await
    } else {
        let nzo = input
            .nzo_id
            .ok_or(ApiError(StatusCode::BAD_REQUEST, "download_id_required"))?;
        download_controls::perform(&state, &integration, &identity, &input.action, &nzo)
            .await
            .map(|value| (StatusCode::OK, value))
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn actions_accept_only_one_download_identifier() {
        assert!(valid_download_id("b9d4a2fb-79e5-49e3-9f82-18a66d592f7a"));
        for value in [
            "",
            "all",
            "*",
            "SABnzbd_nzo_a,SABnzbd_nzo_b",
            "SABnzbd_nzo_a\n",
            "SABnzbd_nzo_ü",
            "SABnzbd_nzo_a&mode=purge",
        ] {
            assert!(!valid_download_id(value), "Accepted {value:?}");
        }
        assert!(!valid_download_id(&"a".repeat(161)));
    }
}
