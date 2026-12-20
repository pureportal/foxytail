mod decode;
pub mod models;
pub(crate) mod scopes;
pub(crate) mod transport;

use crate::{
    AppState, auth,
    error::{ApiError, ApiResult},
    integrations,
    provider_operations::{self as operations},
};
use axum::{
    Json,
    extract::{Query, State},
    http::{HeaderMap, StatusCode},
};
use models::{ProviderRequestInput, ProviderSearchInput, SearchProvider};
use pureportal_api::cursor::Page;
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

#[utoipa::path(
    get,
    path = "/title-providers",
    operation_id = "list_title_providers",
    tag = "titles",
    summary = "List title providers",
    description = "Lists the metadata providers that `find_titles` can search, with the kinds of titles each one knows.",
    params(crate::api::Pagination),
    responses((status = 200, description = "OK", body = Page<SearchProvider>)),
    extensions(("x-pureportal" = json!({"mcp": "catalog", "area": "requests", "synonyms": ["sources", "databases", "tmdb", "musicbrainz"]})))
)]
pub async fn providers(
    State(state): State<AppState>,
    headers: HeaderMap,
    Query(page): Query<crate::api::Pagination>,
) -> ApiResult<Json<Page<SearchProvider>>> {
    auth::authenticate(&state, &headers).await?;
    let rows: Vec<(Uuid,String,String)> = sqlx::query_as("SELECT id,kind,name FROM integrations WHERE enabled AND kind IN ('tmdb','musicbrainz','anilist','openlibrary') ORDER BY name,id").fetch_all(&state.db).await?;
    let providers = rows
        .into_iter()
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
        .collect();
    Ok(Json(page.apply(providers, |provider| provider.id)?))
}

#[utoipa::path(
    post,
    path = "/title-searches",
    operation_id = "find_titles",
    tag = "titles",
    summary = "Find titles on a provider",
    description = "Searches a metadata provider such as TMDB, MusicBrainz, AniList or Open Library for movies, series, music, books or comics, including ones not in the library. Returns a job; its result lists matches with the provider reference that `request_title` needs. Use `search_library` to look through what the household already has.",
    request_body = ProviderSearchInput,
    responses((status = 202, description = "Accepted", body = crate::provider_operations::models::Job)),
    extensions(("x-pureportal" = json!({"mcp": "tool", "area": "requests", "synonyms": ["look up", "discover", "find movie", "find series", "find album"], "openWorld": true})))
)]
pub async fn start(
    State(state): State<AppState>,
    headers: HeaderMap,
    Json(input): Json<ProviderSearchInput>,
) -> ApiResult<crate::provider_operations::Accepted> {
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
    Ok(crate::provider_operations::accepted(id, "search"))
}

#[utoipa::path(
    post,
    path = "/requests/from-provider",
    operation_id = "request_title",
    tag = "requests",
    summary = "Request a title from a provider result",
    description = "Requests a title found with `find_titles`, identified by its provider reference, so the server finds and downloads it. Returns a job; its result holds the new request. Depending on the profile's request policy the request may wait for approval.",
    request_body = ProviderRequestInput,
    responses((status = 202, description = "Accepted", body = crate::provider_operations::models::Job)),
    extensions(("x-pureportal" = json!({"mcp": "tool", "area": "requests", "synonyms": ["want", "wish", "download", "add to library", "order"], "openWorld": true})))
)]
pub async fn request(
    State(state): State<AppState>,
    headers: HeaderMap,
    Json(input): Json<ProviderRequestInput>,
) -> ApiResult<crate::provider_operations::Accepted> {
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
    Ok(crate::provider_operations::accepted(id, "request"))
}
