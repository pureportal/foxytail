mod decode;
pub mod models;
pub(crate) mod scopes;
pub(crate) mod transport;

use crate::{
    AppState, auth,
    error::{ApiError, ApiResult},
    integrations,
    provider_operations::{self as operations, models::OperationStarted},
};
use axum::{
    Json,
    extract::State,
    http::{HeaderMap, StatusCode},
};
use models::{ProviderRequestInput, ProviderSearchInput, SearchProvider};
use serde_json::json;
use uuid::Uuid;

pub(crate) fn matches_request(provider: &str, input: &ProviderRequestInput) -> bool {
    matches!(
        (
            provider,
            input.kind.as_str(),
            input.reference.entity.as_str()
        ),
        ("tmdb", "movie", "movie")
            | ("tmdb", "series" | "anime", "tv")
            | ("musicbrainz", "music", "release-group" | "release")
            | ("anilist", "anime", "media")
            | ("anilist", "manga" | "comic", "manga")
            | (
                "openlibrary",
                "book" | "children" | "comic" | "manga",
                "work"
            )
    )
}

#[utoipa::path(get, path = "/api/v1/metadata/search/providers", operation_id = "metadata_search_providers", tag = "metadata", responses((status = 200, body = Vec<SearchProvider>), (status = "default", body = crate::api::models::Error)), security(("bearer" = []), ("cookie" = [])))]
pub async fn providers(
    State(state): State<AppState>,
    headers: HeaderMap,
) -> ApiResult<Json<Vec<SearchProvider>>> {
    auth::authenticate(&state, &headers).await?;
    let rows: Vec<(Uuid,String,String)> = sqlx::query_as("SELECT id,kind,name FROM integrations WHERE enabled AND kind IN ('tmdb','musicbrainz','anilist','openlibrary') ORDER BY name,id").fetch_all(&state.db).await?;
    Ok(Json(
        rows.into_iter()
            .map(|(id, provider, name)| {
                let kinds = match provider.as_str() {
                    "tmdb" => vec!["movie", "series", "anime"],
                    "musicbrainz" => vec!["music"],
                    "anilist" => vec!["anime", "manga"],
                    "openlibrary" => vec!["book", "children", "comic"],
                    _ => unreachable!(),
                }
                .into_iter()
                .map(str::to_owned)
                .collect();
                SearchProvider {
                    id,
                    provider,
                    name,
                    kinds,
                }
            })
            .collect(),
    ))
}

#[utoipa::path(post, path = "/api/v1/metadata/search", operation_id = "metadata_search_start", tag = "metadata", request_body = ProviderSearchInput, responses((status = 202, body = OperationStarted), (status = "default", body = crate::api::models::Error)), security(("bearer" = []), ("cookie" = [], "csrf" = [])))]
pub async fn start(
    State(state): State<AppState>,
    headers: HeaderMap,
    Json(input): Json<ProviderSearchInput>,
) -> ApiResult<(StatusCode, Json<OperationStarted>)> {
    let identity = auth::authenticate(&state, &headers).await?;
    auth::throttle(
        &state,
        &format!("provider_search:{}", identity.profile_id),
        20,
    )
    .await?;
    if input.kind == "adult" {
        return Err(ApiError(StatusCode::FORBIDDEN, "local_metadata_only"));
    }
    let integration = integrations::get(&state, input.integration_id).await?;
    decode::entity(&integration.kind, &input)
        .map_err(|_| ApiError(StatusCode::BAD_REQUEST, "invalid_query"))?;
    let id = operations::enqueue(
        &state,
        &identity,
        &integration,
        "search",
        json!(input),
        None,
    )
    .await?;
    Ok((StatusCode::ACCEPTED, Json(OperationStarted { id })))
}

#[utoipa::path(post, path = "/api/v1/requests/from-provider", operation_id = "request_from_provider", tag = "requests", request_body = ProviderRequestInput, responses((status = 202, body = OperationStarted), (status = "default", body = crate::api::models::Error)), security(("bearer" = []), ("cookie" = [], "csrf" = [])))]
pub async fn request(
    State(state): State<AppState>,
    headers: HeaderMap,
    Json(input): Json<ProviderRequestInput>,
) -> ApiResult<(StatusCode, Json<OperationStarted>)> {
    let identity = auth::authenticate(&state, &headers).await?;
    identity.require_grown_up()?;
    auth::throttle(&state, &format!("request:{}", identity.profile_id), 20).await?;
    if input.kind == "adult" {
        return Err(ApiError(StatusCode::FORBIDDEN, "local_metadata_only"));
    }
    if input.protected && !identity.unlocked {
        return Err(ApiError(StatusCode::NOT_FOUND, "unavailable"));
    }
    let integration = integrations::get(&state, input.integration_id).await?;
    if !matches_request(&integration.kind, &input)
        || input.reference.validate(&integration.kind).is_err()
        || input.scope.validate(&input.kind).is_err()
    {
        return Err(ApiError(
            StatusCode::BAD_REQUEST,
            "invalid_provider_reference",
        ));
    }
    let id = operations::enqueue(
        &state,
        &identity,
        &integration,
        "request",
        json!(input),
        None,
    )
    .await?;
    Ok((StatusCode::ACCEPTED, Json(OperationStarted { id })))
}
