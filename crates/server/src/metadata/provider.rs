use super::providers::{Manifest, Reference};
use crate::{
    AppState, auth, catalog,
    error::{ApiError, ApiResult},
    integrations,
    provider_operations::{self as operations, models::OperationStarted},
};
use axum::{
    Json,
    extract::{Path, State},
    http::{HeaderMap, StatusCode},
};
use serde::Deserialize;
use serde_json::json;
use uuid::Uuid;

#[utoipa::path(get, path = "/api/v1/metadata/providers", operation_id = "metadata_providers", tag = "metadata", responses((status = 200, body = Vec<Manifest>), (status = "default", body = crate::api::models::Error)), security(("bearer" = []), ("cookie" = [])))]
pub async fn manifests(
    State(state): State<AppState>,
    headers: HeaderMap,
) -> ApiResult<Json<Vec<Manifest>>> {
    auth::authenticate(&state, &headers).await?;
    Ok(Json(super::providers::manifests()))
}

#[utoipa::path(get, path = "/api/v1/metadata/credits", operation_id = "metadata_credits", tag = "metadata", responses((status = 200, body = Vec<Manifest>), (status = "default", body = crate::api::models::Error)), security(("bearer" = []), ("cookie" = [])))]
pub async fn credits(
    State(state): State<AppState>,
    headers: HeaderMap,
) -> ApiResult<Json<Vec<Manifest>>> {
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
    Ok(Json(manifests))
}

#[utoipa::path(post, path = "/api/v1/integrations/{id}/metadata", operation_id = "metadata_fetch", tag = "metadata", params(("id" = Uuid, Path)), request_body = Reference, responses((status = 202, body = OperationStarted), (status = "default", body = crate::api::models::Error)), security(("bearer" = []), ("cookie" = [], "csrf" = [])))]
pub async fn fetch(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(id): Path<Uuid>,
    Json(reference): Json<Reference>,
) -> ApiResult<(StatusCode, Json<OperationStarted>)> {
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
    Ok((StatusCode::ACCEPTED, Json(OperationStarted { id })))
}

#[derive(Deserialize, utoipa::ToSchema)]
#[serde(deny_unknown_fields)]
pub struct Refresh {
    integration_id: Uuid,
    reference: Reference,
}

#[utoipa::path(post, path = "/api/v1/items/{id}/metadata/refresh", operation_id = "metadata_refresh", tag = "metadata", params(("id" = Uuid, Path)), request_body = Refresh, responses((status = 202, body = OperationStarted), (status = "default", body = crate::api::models::Error)), security(("bearer" = []), ("cookie" = [], "csrf" = [])))]
pub async fn refresh(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(id): Path<Uuid>,
    Json(input): Json<Refresh>,
) -> ApiResult<(StatusCode, Json<OperationStarted>)> {
    let identity = auth::authenticate(&state, &headers).await?;
    identity.require_admin()?;
    let item = catalog::authorize_item(&state, &identity, id).await?;
    if item["protected"] == true {
        return Err(ApiError(StatusCode::FORBIDDEN, "local_metadata_only"));
    }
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
    Ok((
        StatusCode::ACCEPTED,
        Json(OperationStarted { id: operation }),
    ))
}
