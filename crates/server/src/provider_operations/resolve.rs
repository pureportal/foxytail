use crate::{
    AppState,
    error::{ApiError, ApiResult},
    integrations::{
        self, Integration, diagnostics::Diagnostic, indexer::models::IndexerCapabilities,
    },
    metadata::{
        providers::{ContentScope, Patch, Reference},
        search::{
            self,
            models::{ProviderRequestInput, ProviderSearchInput, SearchPage},
            scopes, transport,
        },
        transport as provider_transport,
    },
    requests::creation::ResolvedRequest,
};
use axum::http::StatusCode;
use serde_json::Value;

pub(super) enum Resolved {
    ReleaseSubmission(Box<integrations::indexer::submission::Prepared>),
    ReleaseSearch(Box<integrations::indexer::search::Prepared>),
    Diagnostic(Diagnostic),
    Capabilities(IndexerCapabilities),
    Search(SearchPage),
    Request(Box<ResolvedRequest>),
    Metadata(Patch),
    Artwork(Box<crate::artwork::provider::Staged>),
}

pub(super) async fn resolve(
    state: &AppState,
    identity: &crate::auth::Identity,
    integration: &Integration,
    operation: &str,
    payload: Value,
    request_id: Option<uuid::Uuid>,
    artwork: Option<(crate::artwork::models::Target, &str)>,
) -> ApiResult<Resolved> {
    match operation {
        "artwork" => {
            let reference = serde_json::from_value(payload)
                .map_err(|_| ApiError(StatusCode::BAD_REQUEST, "invalid_provider_reference"))?;
            let (target, generation) = artwork.ok_or(ApiError(
                StatusCode::BAD_REQUEST,
                "invalid_provider_operation",
            ))?;
            crate::artwork::provider::prepare(
                state,
                identity,
                integration,
                target,
                generation,
                reference,
            )
            .await
            .map(|staged| Resolved::Artwork(Box::new(staged)))
        }
        "release_submit" => {
            let input = serde_json::from_value(payload)
                .map_err(|_| ApiError(StatusCode::BAD_REQUEST, "invalid_submission_payload"))?;
            let request = request_id.ok_or(ApiError(
                StatusCode::BAD_REQUEST,
                "invalid_provider_operation",
            ))?;
            integrations::indexer::submission::prepare(state, identity, integration, request, input)
                .await
                .map(|prepared| Resolved::ReleaseSubmission(Box::new(prepared)))
        }
        "release_search_next" => {
            let input: integrations::indexer::search::pages::ContinuationWork =
                serde_json::from_value(payload)
                    .map_err(|_| ApiError(StatusCode::BAD_REQUEST, "invalid_release_query"))?;
            let request = request_id.ok_or(ApiError(
                StatusCode::BAD_REQUEST,
                "invalid_provider_operation",
            ))?;
            integrations::indexer::search::pages::prepare_next(
                state,
                integration,
                request,
                input.search_id,
                input.offset,
            )
            .await
            .map(|result| Resolved::ReleaseSearch(Box::new(result)))
        }
        "release_search" => {
            let search: integrations::indexer::search::ManualSearch =
                serde_json::from_value(payload)
                    .map_err(|_| ApiError(StatusCode::BAD_REQUEST, "invalid_release_policy"))?;
            let request = request_id.ok_or(ApiError(
                StatusCode::BAD_REQUEST,
                "invalid_provider_operation",
            ))?;
            integrations::indexer::search::prepare(
                state,
                integration,
                request,
                search.policy,
                None,
                search.query,
            )
            .await
            .map(|result| Resolved::ReleaseSearch(Box::new(result)))
        }
        "test" => integrations::diagnostics::inspect(state, integration)
            .await
            .map(Resolved::Diagnostic),
        "capabilities" => integrations::indexer::inspect_capabilities(state, integration, false)
            .await
            .map(Resolved::Capabilities),
        "search" => {
            let input: ProviderSearchInput = serde_json::from_value(payload)
                .map_err(|_| ApiError(StatusCode::BAD_REQUEST, "invalid_query"))?;
            transport::search(state, integration, &input)
                .await
                .map(Resolved::Search)
        }
        "request" => {
            let input: ProviderRequestInput = serde_json::from_value(payload)
                .map_err(|_| ApiError(StatusCode::BAD_REQUEST, "invalid_provider_reference"))?;
            if !search::matches_request(&integration.kind, &input) {
                return Err(ApiError(
                    StatusCode::BAD_REQUEST,
                    "provider_entity_mismatch",
                ));
            }
            let scope = if input.protected {
                ContentScope::Protected
            } else {
                ContentScope::General
            };
            let languages = crate::requests::creation::languages(&input.kind, &input.languages)?;
            let resolution = crate::requests::creation::resolution(&input.kind, input.resolution)?;
            let mut source =
                provider_transport::fetch(state, integration, &input.reference, scope).await?;
            if !languages.is_empty() && integration.kind == "openlibrary" {
                source.fields["edition_titles"] = serde_json::json!(
                    crate::books::editions::titles(
                        state,
                        integration,
                        &input.reference.id,
                        &languages
                    )
                    .await?
                );
            }
            let title = source.fields["title"]
                .as_str()
                .filter(|title| {
                    !title.trim().is_empty()
                        && title.len() <= 300
                        && !title.chars().any(char::is_control)
                })
                .ok_or(ApiError(
                    StatusCode::BAD_GATEWAY,
                    "invalid_provider_response",
                ))?
                .to_owned();
            let episodes = scopes::resolve(state, integration, &input, &source).await?;
            Ok(Resolved::Request(Box::new(ResolvedRequest {
                title,
                kind: input.kind,
                protected: input.protected,
                scope: input.scope,
                source: Some(source),
                episodes,
                languages,
                resolution,
                upgrade_files: Vec::new(),
            })))
        }
        "fetch" | "refresh" => {
            let reference: Reference = serde_json::from_value(payload)
                .map_err(|_| ApiError(StatusCode::BAD_REQUEST, "invalid_provider_reference"))?;
            provider_transport::fetch(state, integration, &reference, ContentScope::General)
                .await
                .map(Resolved::Metadata)
        }
        _ => Err(ApiError(
            StatusCode::BAD_REQUEST,
            "invalid_provider_operation",
        )),
    }
}
