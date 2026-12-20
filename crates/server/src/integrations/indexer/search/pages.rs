use super::{
    Prepared,
    prepare::{Page, fetch_page},
    snapshot,
};
use crate::{
    AppState, auth,
    error::{ApiError, ApiResult},
    integrations::{Integration, get},
    provider_operations::{self, Target},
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
#[schema(rename_all = "camelCase")]
#[serde(deny_unknown_fields)]
pub struct NextPage {
    pub search_id: Uuid,
    pub offset: u32,
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
pub(crate) struct ContinuationWork {
    pub search_id: Uuid,
    pub offset: u32,
}

#[derive(sqlx::FromRow)]
pub(super) struct Stored {
    pub indexer_id: Uuid,
    pub total: i64,
    pub next_offset: Option<i64>,
    policy: Value,
    page_size: i32,
    configuration_signature: String,
    request_fingerprint: String,
    season_focus: Option<i32>,
    custom_query: Option<String>,
}

pub(super) async fn stored(
    connection: &mut sqlx::PgConnection,
    request: Uuid,
    search: Uuid,
) -> ApiResult<Stored> {
    sqlx::query_as("SELECT indexer_id,total,next_offset,policy,page_size,configuration_signature,request_fingerprint,season_focus,custom_query FROM release_searches WHERE id=$1 AND request_id=$2 AND created_at>clock_timestamp()-interval '24 hours' AND configuration_signature IS NOT NULL AND request_fingerprint IS NOT NULL")
        .bind(search).bind(request).fetch_optional(connection).await?
        .ok_or(ApiError(StatusCode::CONFLICT,"release_search_expired"))
}

pub(crate) async fn prepare_next(
    state: &AppState,
    integration: &Integration,
    request: Uuid,
    search: Uuid,
    offset: u32,
) -> ApiResult<Prepared> {
    let mut connection = state.db.acquire().await?;
    let current = snapshot::read(&mut connection, request).await?;
    let saved = stored(&mut connection, request, search).await?;
    if saved.indexer_id != integration.id
        || saved.configuration_signature != integration.configuration_signature()
        || saved.request_fingerprint != current.fingerprint()
        || saved.next_offset != Some(i64::from(offset))
    {
        return Err(ApiError(StatusCode::CONFLICT, "release_search_changed"));
    }
    drop(connection);
    let policy = serde_json::from_value(saved.policy)
        .map_err(|_| ApiError(StatusCode::INTERNAL_SERVER_ERROR, "invalid_release_policy"))?;
    fetch_page(
        state,
        integration,
        Page {
            id: request,
            policy,
            offset,
            page_size: Some(saved.page_size as u32),
            search_id: Some(search),
            season_focus: saved.season_focus.map(|season| season as u32),
            query: saved.custom_query,
        },
    )
    .await
}

#[utoipa::path(
    post,
    path = "/requests/{id}/find-more-releases",
    operation_id = "find_more_releases",
    tag = "releases",
    summary = "Search further for releases",
    description = "Fetches the next page of indexer results for an earlier release search of a request. Returns a job.",
    params(("id" = Uuid, Path, description = "Request ID")),
    request_body=NextPage,
    responses((status = 202, description = "Accepted", body = crate::provider_operations::models::Job)),
    extensions(("x-pureportal" = json!({"mcp": "catalog", "area": "downloads", "openWorld": true})))
)]
pub async fn next(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(request): Path<Uuid>,
    Json(input): Json<NextPage>,
) -> ApiResult<crate::provider_operations::Accepted> {
    let search = input.search_id;
    let identity = auth::authenticate(&state, &headers).await?;
    identity.require_admin()?;
    let mut tx = state.db.begin().await?;
    let current = snapshot::read(&mut tx, request).await?;
    let identity =
        auth::session_identity(&mut tx, identity.session_id, identity.profile_id).await?;
    identity.require_admin()?;
    let saved = stored(&mut tx, request, search).await?;
    let integration = get(&state, saved.indexer_id).await?;
    integration.verify_configuration(&mut tx).await?;
    if saved.next_offset != Some(i64::from(input.offset))
        || saved.request_fingerprint != current.fingerprint()
        || saved.configuration_signature != integration.configuration_signature()
    {
        return Err(ApiError(StatusCode::CONFLICT, "release_search_changed"));
    }
    let operation = provider_operations::enqueue_in(
        &mut tx,
        &identity,
        &integration,
        "release_search_next",
        json!({"search_id":search,"offset":input.offset}),
        Some(Target::Request(request)),
    )
    .await?;
    tx.commit().await?;
    Ok(crate::provider_operations::accepted(
        operation,
        "release_search_next",
    ))
}
