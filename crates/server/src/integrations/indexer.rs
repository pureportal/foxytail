pub(crate) mod automatic;
pub mod browse;
pub(crate) mod identity;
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
pub(crate) mod search;
pub mod searches;
pub(crate) mod selection;
pub(crate) mod submission;
mod transport;
pub(crate) mod upgrade;
mod xml;

use crate::{
    AppState, auth,
    error::{ApiError, ApiResult},
    integrations::{Integration, get},
};
use axum::{
    Json,
    extract::{Path, State},
    http::{HeaderMap, StatusCode},
};
use models::{IndexerCapabilities, ReleaseFormat, ReleasePolicy};
use serde::{Deserialize, Serialize};
use serde_json::json;
use uuid::Uuid;

#[derive(Deserialize, utoipa::ToSchema)]
#[schema(rename_all = "camelCase")]
#[serde(deny_unknown_fields)]
pub struct ReleaseChoice {
    pub release_id: Uuid,
}

pub(crate) async fn inspect_capabilities(
    state: &AppState,
    integration: &Integration,
    fresh: bool,
) -> ApiResult<IndexerCapabilities> {
    transport::capabilities(state, integration, fresh).await
}

#[utoipa::path(
    post,
    path = "/integrations/{id}/check-capabilities",
    operation_id = "check_indexer_capabilities",
    tag = "integrations",
    summary = "Check what an indexer supports",
    description = "Asks a Newznab indexer which categories and searches it supports. Returns a job whose result lists them.",
    params(("id" = Uuid, Path)),
    responses((status = 202, description = "Accepted", body = crate::provider_operations::models::Job)),
    extensions(("x-pureportal" = json!({"mcp": "catalog", "area": "server", "openWorld": true})))
)]
pub async fn capabilities(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(id): Path<Uuid>,
) -> ApiResult<crate::provider_operations::Accepted> {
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
#[schema(rename_all = "camelCase")]
#[serde(deny_unknown_fields)]
pub struct ReleaseSearchInput {
    pub indexer_id: Uuid,
    #[serde(default)]
    pub resolution: Option<u16>,
    #[serde(default)]
    pub format: ReleaseFormat,
    #[serde(default)]
    #[schema(max_length = 200)]
    pub query: Option<String>,
}

fn custom_query(input: &ReleaseSearchInput) -> ApiResult<Option<String>> {
    let Some(query) = input
        .query
        .as_deref()
        .map(str::trim)
        .filter(|query| !query.is_empty())
    else {
        return Ok(None);
    };
    if !(2..=200).contains(&query.chars().count()) || query.chars().any(char::is_control) {
        return Err(ApiError(StatusCode::BAD_REQUEST, "invalid_query"));
    }
    Ok(Some(query.to_owned()))
}

async fn manual_policy(
    state: &AppState,
    request: Uuid,
    input: &ReleaseSearchInput,
) -> ApiResult<ReleasePolicy> {
    let mut connection = state.db.acquire().await?;
    let language: Option<String> = sqlx::query_scalar(
        "SELECT language_override FROM request_search_monitors WHERE request_id=$1",
    )
    .bind(request)
    .fetch_optional(&mut *connection)
    .await?
    .flatten();
    let mut policy =
        crate::wanted::policy_for_request(&mut connection, request, language.as_deref()).await?;
    policy.format = input.format.clone();
    if let Some(resolution) = input.resolution {
        policy.resolution = Some(resolution);
        policy.fallback_resolution = Some(resolution);
        policy.fallback_after_hours = 0;
    }
    policy
        .validate()
        .map_err(|_| ApiError(StatusCode::BAD_REQUEST, "invalid_release_policy"))?;
    Ok(policy)
}

#[utoipa::path(
    post,
    path = "/requests/{id}/find-releases",
    operation_id = "find_releases",
    tag = "releases",
    summary = "Search indexers for releases",
    description = "Searches the indexers for releases of a request. Returns a job; then list the results with `list_releases` and download one with `download_release`. The server also does this on its own while it monitors a request.",
    params(("id" = Uuid, Path)),
    request_body = ReleaseSearchInput,
    responses((status = 202, description = "Accepted", body = crate::provider_operations::models::Job)),
    extensions(("x-pureportal" = json!({"mcp": "catalog", "area": "downloads", "synonyms": ["search releases", "find downloads", "manual search"], "openWorld": true})))
)]
pub async fn search(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(id): Path<Uuid>,
    Json(input): Json<ReleaseSearchInput>,
) -> ApiResult<crate::provider_operations::Accepted> {
    let identity = auth::authenticate(&state, &headers).await?;
    identity.require_admin()?;
    let policy = manual_policy(&state, id, &input).await?;
    let query = custom_query(&input)?;
    let integration = get(&state, input.indexer_id).await?;
    if integration.kind != "newznab" {
        return Err(ApiError(StatusCode::BAD_REQUEST, "indexer_required"));
    }
    let id = crate::provider_operations::enqueue(
        &state,
        &identity,
        &integration,
        "release_search",
        json!(search::ManualSearch { policy, query }),
        Some(crate::provider_operations::Target::Request(id)),
    )
    .await?;
    Ok(crate::provider_operations::accepted(id, "release_search"))
}

#[derive(Clone, Deserialize, Serialize, utoipa::ToSchema)]
#[schema(rename_all = "camelCase")]
#[serde(deny_unknown_fields)]
pub struct SelectRelease {
    pub library_id: Uuid,
    #[serde(default)]
    pub folder_id: Option<Uuid>,
}

#[utoipa::path(
    post,
    path = "/requests/{id}/download-release",
    operation_id = "download_release",
    tag = "releases",
    summary = "Download a release",
    description = "Sends a release from `list_releases` to the download client for a request. Returns a job. Administrators only.",
    params(("id" = Uuid, Path, description = "Request ID")),
    request_body = crate::integrations::indexer::ReleaseChoice,
    responses((status = 202, description = "Accepted", body = crate::provider_operations::models::Job)),
    extensions(("x-pureportal" = json!({"mcp": "catalog", "area": "downloads", "synonyms": ["grab", "pick release", "start download"], "openWorld": true})))
)]
pub async fn submit(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(id): Path<Uuid>,
    Json(ReleaseChoice { release_id }): Json<ReleaseChoice>,
) -> ApiResult<crate::provider_operations::Accepted> {
    let identity = auth::authenticate(&state, &headers).await?;
    let (kind, protected) = request(&state, &identity, id).await?;
    let mut tx = state.db.begin().await?;
    let destination = crate::catalog::destinations::for_request(&mut tx, id).await?;
    let input = SelectRelease {
        library_id: destination.library,
        folder_id: None,
    };
    let selection =
        selection::authorize(&mut tx, id, release_id, selection::Chooser::Owner).await?;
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
        }),
        Some(crate::provider_operations::Target::Request(id)),
    )
    .await?;
    Ok(crate::provider_operations::accepted(
        operation,
        "release_submit",
    ))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn input(query: Option<&str>) -> ReleaseSearchInput {
        ReleaseSearchInput {
            indexer_id: Uuid::nil(),
            resolution: None,
            format: ReleaseFormat::Any,
            query: query.map(str::to_owned),
        }
    }

    #[test]
    fn custom_search_terms_are_trimmed_and_bounded() {
        assert_eq!(custom_query(&input(None)).unwrap(), None);
        assert_eq!(custom_query(&input(Some("   "))).unwrap(), None);
        assert_eq!(
            custom_query(&input(Some("  Paranormal Activity XXX "))).unwrap(),
            Some("Paranormal Activity XXX".to_owned())
        );
        assert!(custom_query(&input(Some("x"))).is_err());
        assert!(custom_query(&input(Some(&"a".repeat(201)))).is_err());
        assert!(custom_query(&input(Some("line\nbreak"))).is_err());
    }
}
