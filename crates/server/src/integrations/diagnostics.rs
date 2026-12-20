use super::{Integration, get, indexer};
use crate::{
    AppState, auth,
    error::{ApiError, ApiResult},
    provider_operations,
};
use axum::{
    extract::{Path, State},
    http::{HeaderMap, StatusCode},
};
use serde::{Deserialize, Serialize};
use serde_json::Value;
use uuid::Uuid;

#[derive(Deserialize, Serialize, utoipa::ToSchema)]
#[serde(tag = "provider", rename_all = "snake_case")]
pub enum Diagnostic {
    Tmdb,
    Omdb,
    Mdblist,
    Musicbrainz,
    Anilist,
    #[serde(rename = "openlibrary")]
    OpenLibrary,
    Newznab {
        capabilities: indexer::models::IndexerCapabilities,
    },
}

pub(crate) async fn inspect(state: &AppState, integration: &Integration) -> ApiResult<Diagnostic> {
    if integration.kind == "newznab" {
        Ok(Diagnostic::Newznab {
            capabilities: indexer::inspect_capabilities(state, integration, true).await?,
        })
    } else {
        crate::metadata::transport::health(state, integration).await?;
        metadata(&integration.kind).ok_or(ApiError(
            StatusCode::BAD_REQUEST,
            "provider_health_unsupported",
        ))
    }
}

fn metadata(kind: &str) -> Option<Diagnostic> {
    match kind {
        "tmdb" => Some(Diagnostic::Tmdb),
        "omdb" => Some(Diagnostic::Omdb),
        "mdblist" => Some(Diagnostic::Mdblist),
        "musicbrainz" => Some(Diagnostic::Musicbrainz),
        "anilist" => Some(Diagnostic::Anilist),
        "openlibrary" => Some(Diagnostic::OpenLibrary),
        _ => None,
    }
}

pub(super) async fn enqueue(
    state: &AppState,
    headers: &HeaderMap,
    id: Uuid,
    operation: &str,
) -> ApiResult<crate::provider_operations::Accepted> {
    let identity = auth::authenticate(state, headers).await?;
    identity.require_admin()?;
    let integration = get(state, id).await?;
    if operation == "capabilities" && integration.kind != "newznab" {
        return Err(ApiError(StatusCode::BAD_REQUEST, "indexer_required"));
    }
    auth::throttle(
        state,
        &format!("integration_check:{}", identity.session_id),
        20,
    )
    .await?;
    let id =
        provider_operations::enqueue(state, &identity, &integration, operation, Value::Null, None)
            .await?;
    Ok(crate::provider_operations::accepted(id, operation))
}

#[utoipa::path(
    post,
    path = "/integrations/{id}/test",
    operation_id = "test_integration",
    tag = "integrations",
    summary = "Test an integration",
    description = "Checks that an integration can be reached and accepts its credentials. Returns a job whose result is the diagnosis.",
    params(("id" = Uuid, Path)),
    responses((status = 202, description = "Accepted", body = crate::provider_operations::models::Job)),
    extensions(("x-pureportal" = json!({"mcp": "catalog", "area": "server", "synonyms": ["check connection", "diagnose"], "openWorld": true})))
)]
pub async fn start(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(id): Path<Uuid>,
) -> ApiResult<crate::provider_operations::Accepted> {
    enqueue(&state, &headers, id, "test").await
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn metadata_diagnostics_name_their_integration_kind() {
        for kind in [
            "tmdb",
            "omdb",
            "mdblist",
            "musicbrainz",
            "anilist",
            "openlibrary",
        ] {
            let diagnostic = serde_json::to_value(metadata(kind).unwrap()).unwrap();
            assert_eq!(diagnostic["provider"], kind);
        }
        assert!(metadata("newznab").is_none());
    }
}
