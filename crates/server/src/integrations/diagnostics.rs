use super::{Integration, get, indexer, sab};
use crate::{
    AppState, auth,
    error::{ApiError, ApiResult},
    provider_operations::{self, models::OperationStarted},
};
use axum::{
    Json,
    extract::{Path, State},
    http::{HeaderMap, StatusCode},
};
use serde::{Deserialize, Serialize};
use serde_json::Value;
use uuid::Uuid;

#[derive(Deserialize, Serialize, utoipa::ToSchema)]
#[serde(tag = "provider", rename_all = "snake_case")]
pub enum Diagnostic {
    Sabnzbd {
        version: String,
        categories: Vec<String>,
    },
    Foxytail {
        version: String,
        categories: Vec<String>,
    },
    Tmdb,
    Omdb,
    Musicbrainz,
    Anilist,
    #[serde(rename = "openlibrary")]
    OpenLibrary,
    Newznab {
        capabilities: indexer::models::IndexerCapabilities,
    },
}

pub(crate) async fn inspect(state: &AppState, integration: &Integration) -> ApiResult<Diagnostic> {
    if super::is_downloader(&integration.kind) {
        let version = sab(state, integration, vec![("mode", "version".into())])
            .await
            .map_err(|_| ApiError(StatusCode::BAD_GATEWAY, "integration_unavailable"))?;
        let categories = sab(state, integration, vec![("mode", "get_cats".into())])
            .await
            .map_err(|_| ApiError(StatusCode::BAD_GATEWAY, "integration_unavailable"))?;
        if integration.kind == "foxytail" && version["implementation"] != "foxytail" {
            return Err(ApiError(
                StatusCode::BAD_REQUEST,
                "native_downloader_required",
            ));
        }
        let version = version["version"]
            .as_str()
            .filter(|value| {
                !value.is_empty() && value.len() <= 64 && !value.chars().any(char::is_control)
            })
            .ok_or(ApiError(
                StatusCode::BAD_GATEWAY,
                "invalid_provider_response",
            ))?;
        let categories = categories["categories"]
            .as_array()
            .filter(|values| {
                values.len() <= 1000
                    && values.iter().all(|value| {
                        value.as_str().is_some_and(|value| {
                            value.len() <= 128 && !value.chars().any(char::is_control)
                        })
                    })
            })
            .ok_or(ApiError(
                StatusCode::BAD_GATEWAY,
                "invalid_provider_response",
            ))?;
        let categories = categories
            .iter()
            .map(|value| value.as_str().unwrap().to_owned())
            .collect();
        Ok(if integration.kind == "foxytail" {
            Diagnostic::Foxytail {
                version: version.to_owned(),
                categories,
            }
        } else {
            Diagnostic::Sabnzbd {
                version: version.to_owned(),
                categories,
            }
        })
    } else if integration.kind == "newznab" {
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
) -> ApiResult<(StatusCode, Json<OperationStarted>)> {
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
    Ok((StatusCode::ACCEPTED, Json(OperationStarted { id })))
}

#[utoipa::path(post, path = "/api/v1/integrations/{id}/test", operation_id = "integrations_test", tag = "integrations", params(("id" = Uuid, Path)), responses((status = 202, body = OperationStarted), (status = "default", body = crate::api::models::Error)), security(("bearer" = []), ("cookie" = [], "csrf" = [])))]
pub async fn start(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(id): Path<Uuid>,
) -> ApiResult<(StatusCode, Json<OperationStarted>)> {
    enqueue(&state, &headers, id, "test").await
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn metadata_diagnostics_name_their_integration_kind() {
        for kind in ["tmdb", "omdb", "musicbrainz", "anilist", "openlibrary"] {
            let diagnostic = serde_json::to_value(metadata(kind).unwrap()).unwrap();
            assert_eq!(diagnostic["provider"], kind);
        }
        assert!(metadata("newznab").is_none());
    }
}
