use super::{release::version_code, upstream_error};
use crate::{
    AppState, auth,
    error::{ApiError, ApiResult},
};
use axum::{
    Json,
    extract::{Path, State},
    http::{HeaderMap, StatusCode, header},
    response::{IntoResponse, Response},
};
use serde::Serialize;
use utoipa::ToSchema;

#[derive(Serialize, ToSchema)]
pub struct WindowsUpdate {
    version: String,
    url: String,
    signature: String,
    size: u64,
}

#[utoipa::path(get, path = "/api/v1/app-updates/windows/{installer}", operation_id = "windowsAppUpdate", params(("installer" = String, Path)), responses((status = 200, body = WindowsUpdate), (status = 204), (status = "default", body = crate::api::models::Error)), security(("bearer" = []), ("cookie" = [])))]
pub async fn latest(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(installer): Path<String>,
) -> ApiResult<Response> {
    auth::authenticate(&state, &headers).await?;
    if !matches!(installer.as_str(), "nsis" | "msi") {
        return Err(ApiError(StatusCode::BAD_REQUEST, "invalid_app_variant"));
    }
    let Some(release) = state.app_updates.latest().await? else {
        return Ok(StatusCode::NO_CONTENT.into_response());
    };
    let Some((version, asset, signature)) = release.windows(&installer)? else {
        return Ok(StatusCode::NO_CONTENT.into_response());
    };
    let mut response = state
        .app_updates
        .request(
            &format!("releases/assets/{}", signature.id),
            "application/octet-stream",
        )?
        .send()
        .await
        .map_err(|_| upstream_error())?;
    if !response.status().is_success() {
        return Err(upstream_error());
    }
    let mut bytes = Vec::new();
    while let Some(chunk) = response.chunk().await.map_err(|_| upstream_error())? {
        if bytes.len() + chunk.len() > 16384 {
            return Err(upstream_error());
        }
        bytes.extend_from_slice(&chunk);
    }
    if bytes.len() as u64 != signature.size {
        return Err(upstream_error());
    }
    let signature = String::from_utf8(bytes)
        .map_err(|_| upstream_error())?
        .trim()
        .to_owned();
    let origin = state
        .config
        .public_origin(&headers)
        .filter(|url| url.scheme() == "https")
        .ok_or(ApiError(StatusCode::BAD_REQUEST, "https_required"))?;
    let url = origin
        .join(&format!(
            "/api/v1/app-updates/windows/{installer}/{version}/installer"
        ))
        .map_err(|_| upstream_error())?;
    Ok((
        [(header::CACHE_CONTROL, "private, no-store")],
        Json(WindowsUpdate {
            version,
            url: url.to_string(),
            signature,
            size: asset.size,
        }),
    )
        .into_response())
}

#[utoipa::path(get, path = "/api/v1/app-updates/windows/{installer}/{version}/installer", operation_id = "downloadWindowsAppUpdate", params(("installer" = String, Path), ("version" = String, Path)), responses((status = 200, content_type = "application/octet-stream", body = Vec<u8>), (status = "default", body = crate::api::models::Error)), security(("bearer" = []), ("cookie" = [])))]
pub async fn download(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path((installer, version)): Path<(String, String)>,
) -> ApiResult<Response> {
    auth::authenticate(&state, &headers).await?;
    version_code(&version).ok_or(ApiError(StatusCode::BAD_REQUEST, "invalid_app_version"))?;
    let release = state
        .app_updates
        .release(&format!("releases/tags/v{version}"))
        .await?
        .ok_or(ApiError(StatusCode::NOT_FOUND, "app_update_unavailable"))?;
    let (selected, asset, _) = release
        .windows(&installer)?
        .ok_or(ApiError(StatusCode::NOT_FOUND, "app_update_unavailable"))?;
    if selected != version {
        return Err(upstream_error());
    }
    state
        .app_updates
        .stream_asset(asset.id, asset.size, "application/octet-stream")
        .await
}
