use super::providers::{Manifest, Reference};
use crate::{
    AppState, auth, catalog,
    error::{ApiError, ApiResult},
    integrations,
    provider_operations::{self as operations},
};
use axum::{
    Json,
    extract::{Path, Query, State},
    http::{HeaderMap, StatusCode},
};
use pureportal_api::cursor::Page;
use serde::Deserialize;
use serde_json::json;
use uuid::Uuid;

#[utoipa::path(
    get,
    path = "/metadata-providers",
    operation_id = "list_metadata_providers",
    tag = "metadata",
    summary = "List metadata providers",
    description = "Lists the metadata providers the server supports and the fields each one offers.",
    params(crate::api::Pagination),
    responses((status = 200, description = "OK", body = Page<Manifest>)),
    extensions(("x-pureportal" = json!({"mcp": "catalog", "area": "library"})))
)]
pub async fn manifests(
    State(state): State<AppState>,
    headers: HeaderMap,
    Query(page): Query<crate::api::Pagination>,
) -> ApiResult<Json<Page<Manifest>>> {
    auth::authenticate(&state, &headers).await?;
    Ok(Json(
        page.apply(super::providers::manifests(), |manifest| {
            manifest.provider.clone()
        })?,
    ))
}

#[utoipa::path(
    get,
    path = "/metadata-providers/credits",
    operation_id = "list_metadata_credits",
    tag = "metadata",
    summary = "List metadata credits",
    description = "Lists the attributions of the metadata providers in use.",
    params(crate::api::Pagination),
    responses((status = 200, description = "OK", body = Page<Manifest>)),
    extensions(("x-pureportal" = json!({"mcp": "excluded", "area": "library", "reason": "Attribution shown in the app's about page"})))
)]
pub async fn credits(
    State(state): State<AppState>,
    headers: HeaderMap,
    Query(page): Query<crate::api::Pagination>,
) -> ApiResult<Json<Page<Manifest>>> {
    let identity = auth::authenticate(&state, &headers).await?;
    let query = format!(
        "SELECT kind FROM integrations WHERE enabled UNION SELECT 'omdb' WHERE EXISTS(SELECT 1 FROM title_ratings) UNION SELECT payload->'provenance'->>'provider' FROM metadata_sources WHERE source='provider' AND payload->'provenance'->>'provider' IS NOT NULL UNION SELECT a.credit->>'provider' FROM artwork_links a JOIN libraries l ON l.id=a.library_id WHERE a.credit IS NOT NULL AND NOT l.protected AND {}",
        crate::catalog::ACCESS
    );
    let providers: Vec<String> = sqlx::query_scalar(sqlx::AssertSqlSafe(query))
        .bind(identity.age_limit)
        .bind(identity.profile_id)
        .bind(identity.unlocked)
        .fetch_all(&state.db)
        .await?;
    let mut manifests = super::providers::manifests()
        .into_iter()
        .filter(|manifest| providers.contains(&manifest.provider))
        .collect::<Vec<_>>();
    if providers
        .iter()
        .any(|provider| provider == "coverartarchive")
    {
        manifests.push(Manifest {
            provider: "coverartarchive".into(),
            version: "1".into(),
            search: false,
            fetch_entities: vec![],
            artwork: true,
            artwork_entities: vec!["release".into(), "release-group".into()],
            episode_orders: false,
            terms_url: "https://musicbrainz.org/doc/Cover_Art_Archive".into(),
            attribution: "Cover Art Archive".into(),
        });
    }
    Ok(Json(
        page.apply(manifests, |manifest| manifest.provider.clone())?,
    ))
}

#[utoipa::path(
    post,
    path = "/integrations/{id}/fetch-metadata",
    operation_id = "fetch_provider_metadata",
    tag = "metadata",
    summary = "Fetch metadata from a provider",
    description = "Loads a title's metadata from one provider by its reference, for example to compare it before matching. Returns a job.",
    params(("id" = Uuid, Path)),
    request_body = Reference,
    responses((status = 202, description = "Accepted", body = crate::provider_operations::models::Job)),
    extensions(("x-pureportal" = json!({"mcp": "excluded", "area": "library", "reason": "Previews a provider's metadata in the match editor; agents match titles directly"})))
)]
pub async fn fetch(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(id): Path<Uuid>,
    Json(reference): Json<Reference>,
) -> ApiResult<crate::provider_operations::Accepted> {
    let identity = auth::authenticate(&state, &headers).await?;
    identity.require_admin()?;
    let integration = integrations::get(&state, id).await?;
    reference
        .validate(&integration.kind)
        .map_err(|_| ApiError(StatusCode::BAD_REQUEST, "invalid_provider_reference"))?;
    auth::throttle(
        &state,
        &format!("provider_metadata:{}", identity.profile_id),
        20,
    )
    .await?;
    let id = operations::enqueue(
        &state,
        &identity,
        &integration,
        "fetch",
        json!(reference),
        None,
    )
    .await?;
    Ok(crate::provider_operations::accepted(id, "fetch"))
}

#[derive(Deserialize, utoipa::ToSchema)]
#[schema(rename_all = "camelCase")]
#[serde(deny_unknown_fields)]
pub struct Refresh {
    integration_id: Uuid,
    reference: Reference,
}

#[utoipa::path(
    post,
    path = "/items/{id}/refresh-metadata",
    operation_id = "refresh_metadata",
    tag = "metadata",
    summary = "Refresh a title's metadata",
    description = "Fetches a library item's metadata again from its providers. Returns a job.",
    params(("id" = Uuid, Path)),
    request_body = Refresh,
    responses((status = 202, description = "Accepted", body = crate::provider_operations::models::Job)),
    extensions(("x-pureportal" = json!({"mcp": "catalog", "area": "library", "synonyms": ["update info", "reload metadata"], "openWorld": true})))
)]
pub async fn refresh(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(id): Path<Uuid>,
    Json(input): Json<Refresh>,
) -> ApiResult<crate::provider_operations::Accepted> {
    let identity = auth::authenticate(&state, &headers).await?;
    identity.require_admin()?;
    let item = catalog::authorize_item(&state, &identity, id).await?;
    let integration = integrations::get(&state, input.integration_id).await?;
    if !input
        .reference
        .matches_item(&integration.kind, item["kind"].as_str().unwrap())
    {
        return Err(ApiError(
            StatusCode::BAD_REQUEST,
            "provider_entity_mismatch",
        ));
    }
    input
        .reference
        .validate(&integration.kind)
        .map_err(|_| ApiError(StatusCode::BAD_REQUEST, "invalid_provider_reference"))?;
    auth::throttle(
        &state,
        &format!("provider_metadata:{}", identity.profile_id),
        20,
    )
    .await?;
    let operation = operations::enqueue(
        &state,
        &identity,
        &integration,
        "refresh",
        json!(input.reference),
        Some(operations::Target::Item(id)),
    )
    .await?;
    Ok(crate::provider_operations::accepted(operation, "refresh"))
}
