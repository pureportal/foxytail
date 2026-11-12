pub(crate) mod automatic;
pub mod browse;
pub(crate) mod judge;
pub(crate) mod maintenance;
pub mod models;
pub mod monitor;
pub(crate) mod names;
mod policy;
pub mod priority;
mod quality;
pub(crate) mod release_name;
mod request_identity;
pub mod rules;
pub(crate) mod search;
pub mod searches;
pub(crate) mod selection;
pub(crate) mod submission;
mod transport;
mod xml;

use crate::{
    AppState, auth,
    error::{ApiError, ApiResult},
    integrations::{Integration, get, submissions},
};
use axum::{
    Json,
    extract::{Path, State},
    http::{HeaderMap, StatusCode},
};
use models::{IndexerCapabilities, ReleasePolicy};
use serde::{Deserialize, Serialize};
use serde_json::json;
use uuid::Uuid;

pub(crate) async fn inspect_capabilities(
    state: &AppState,
    integration: &Integration,
    fresh: bool,
) -> ApiResult<IndexerCapabilities> {
    transport::capabilities(state, integration, fresh).await
}

#[utoipa::path(post, path = "/api/v1/integrations/{id}/capabilities", operation_id = "indexer_capabilities", tag = "acquisition", params(("id" = Uuid, Path)), responses((status = 202, body = crate::provider_operations::models::OperationStarted), (status = "default", body = crate::api::models::Error)), security(("bearer" = []), ("cookie" = [], "csrf" = [])))]
pub async fn capabilities(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(id): Path<Uuid>,
) -> ApiResult<(
    StatusCode,
    Json<crate::provider_operations::models::OperationStarted>,
)> {
    super::diagnostics::enqueue(&state, &headers, id, "capabilities").await
}

async fn request(
    state: &AppState,
    identity: &auth::Identity,
    id: Uuid,
) -> ApiResult<(String, bool)> {
    identity.require_admin()?;
    let (kind, status, protected, owner): (String, String, bool, Uuid) =
        sqlx::query_as("SELECT kind,status,protected,profile_id FROM requests WHERE id=$1")
            .bind(id)
            .fetch_one(&state.db)
            .await?;
    identity.require_private_access(protected, owner)?;
    if status != "monitoring" {
        return Err(ApiError(StatusCode::CONFLICT, "request_not_ready"));
    }
    Ok((kind, protected))
}

#[derive(Deserialize, Serialize, utoipa::ToSchema)]
#[serde(deny_unknown_fields)]
pub struct ReleaseSearchInput {
    pub indexer_id: Uuid,
    #[serde(default)]
    pub policy: ReleasePolicy,
}

#[utoipa::path(post, path = "/api/v1/requests/{id}/release-search", operation_id = "request_release_search", tag = "acquisition", params(("id" = Uuid, Path)), request_body = ReleaseSearchInput, responses((status = 202, body = crate::provider_operations::models::OperationStarted), (status = "default", body = crate::api::models::Error)), security(("bearer" = []), ("cookie" = [], "csrf" = [])))]
pub async fn search(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(id): Path<Uuid>,
    Json(input): Json<ReleaseSearchInput>,
) -> ApiResult<(
    StatusCode,
    Json<crate::provider_operations::models::OperationStarted>,
)> {
    let identity = auth::authenticate(&state, &headers).await?;
    identity.require_admin()?;
    input
        .policy
        .validate()
        .map_err(|_| ApiError(StatusCode::BAD_REQUEST, "invalid_release_policy"))?;
    let integration = get(&state, input.indexer_id).await?;
    if integration.kind != "newznab" {
        return Err(ApiError(StatusCode::BAD_REQUEST, "indexer_required"));
    }
    let id = crate::provider_operations::enqueue(
        &state,
        &identity,
        &integration,
        "release_search",
        json!(input.policy),
        Some(crate::provider_operations::Target::Request(id)),
    )
    .await?;
    Ok((
        StatusCode::ACCEPTED,
        Json(crate::provider_operations::models::OperationStarted { id }),
    ))
}

#[derive(Clone, Deserialize, Serialize, utoipa::ToSchema)]
#[serde(deny_unknown_fields)]
pub struct SelectRelease {
    pub downloader_id: Uuid,
    pub library_id: Uuid,
    #[serde(default)]
    pub folder_id: Option<Uuid>,
    #[serde(default)]
    pub category: String,
}

#[derive(Clone, Deserialize, Serialize, utoipa::ToSchema)]
#[serde(deny_unknown_fields)]
pub struct ReleaseTarget {
    pub downloader_id: Uuid,
    #[serde(default)]
    pub library_id: Option<Uuid>,
    #[serde(default)]
    pub folder_id: Option<Uuid>,
    #[serde(default)]
    pub category: String,
}

impl ReleaseTarget {
    pub(crate) async fn resolve(
        self,
        connection: &mut sqlx::PgConnection,
        profile: Uuid,
        request: Uuid,
    ) -> ApiResult<SelectRelease> {
        let (library_id, folder_id) = match self.library_id {
            Some(library) => (library, self.folder_id),
            None => {
                let destination =
                    crate::catalog::destinations::for_request(connection, profile, request).await?;
                (destination.library, Some(destination.folder))
            }
        };
        Ok(SelectRelease {
            downloader_id: self.downloader_id,
            library_id,
            folder_id,
            category: self.category,
        })
    }
}

#[utoipa::path(post, path = "/api/v1/requests/{id}/releases/{release_id}/submit", operation_id = "request_release_submit", tag = "acquisition", params(("id" = Uuid, Path), ("release_id" = Uuid, Path)), request_body = ReleaseTarget, responses((status = 202, body = crate::provider_operations::models::OperationStarted), (status = "default", body = crate::api::models::Error)), security(("bearer" = []), ("cookie" = [], "csrf" = [])))]
pub async fn submit(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path((id, release_id)): Path<(Uuid, Uuid)>,
    Json(input): Json<ReleaseTarget>,
) -> ApiResult<(
    StatusCode,
    Json<crate::provider_operations::models::OperationStarted>,
)> {
    let identity = auth::authenticate(&state, &headers).await?;
    let (kind, protected) = request(&state, &identity, id).await?;
    submissions::validate_category(&input.category)?;
    let downloader = get(&state, input.downloader_id).await?;
    if !crate::integrations::is_downloader(&downloader.kind) {
        return Err(ApiError(StatusCode::BAD_REQUEST, "downloader_required"));
    }
    if downloader.options.get("download_path").is_none() {
        return Err(ApiError(StatusCode::BAD_REQUEST, "import_not_configured"));
    }
    let mut tx = state.db.begin().await?;
    let input = input.resolve(&mut tx, identity.profile_id, id).await?;
    let selection = selection::authorize(&mut tx, id, release_id).await?;
    crate::acquisition_import::authorize_target(
        &mut tx,
        &identity,
        input.library_id,
        &kind,
        protected,
    )
    .await?;
    tx.commit().await?;
    let operation = crate::provider_operations::enqueue(
        &state,
        &identity,
        &selection.indexer,
        "release_submit",
        json!(submission::Input {
            release_id,
            target: input,
            downloader_signature: downloader.configuration_signature()
        }),
        Some(crate::provider_operations::Target::Request(id)),
    )
    .await?;
    Ok((
        StatusCode::ACCEPTED,
        Json(crate::provider_operations::models::OperationStarted { id: operation }),
    ))
}
