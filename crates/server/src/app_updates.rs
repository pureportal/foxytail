mod release;
pub mod windows;

use crate::{
    AppState, auth,
    error::{ApiError, ApiResult},
};
use axum::{
    Json,
    body::Body,
    extract::{Path, State},
    http::{HeaderMap, StatusCode, header},
    response::{IntoResponse, Response},
};
use release::Release;
use serde::{Deserialize, Serialize};
use std::time::{Duration, Instant};
use tokio::sync::Mutex;
use utoipa::ToSchema;

const REPOSITORY_API: &str = "https://api.github.com/repos/pureportal/foxytail";

#[derive(Clone, Serialize, Deserialize, ToSchema)]
pub struct AndroidUpdate {
    pub version: String,
    pub version_code: u32,
    pub size: u64,
    pub sha256: String,
    pub download_path: String,
}

pub(crate) struct ReleaseSource {
    token: Option<String>,
    http: reqwest::Client,
    cached: Mutex<Option<(Instant, Option<Release>)>>,
}

fn upstream_error() -> ApiError {
    ApiError(StatusCode::BAD_GATEWAY, "app_update_source_failed")
}

impl ReleaseSource {
    pub(crate) fn new(token: Option<String>) -> anyhow::Result<Self> {
        Ok(Self {
            token,
            http: reqwest::Client::builder()
                .https_only(true)
                .user_agent("Foxytail app updates")
                .connect_timeout(Duration::from_secs(10))
                .timeout(Duration::from_secs(600))
                .redirect(reqwest::redirect::Policy::limited(5))
                .build()?,
            cached: Mutex::new(None),
        })
    }

    fn request(&self, path: &str, accept: &str) -> ApiResult<reqwest::RequestBuilder> {
        let token = self.token.as_ref().ok_or(ApiError(
            StatusCode::SERVICE_UNAVAILABLE,
            "app_updates_not_configured",
        ))?;
        Ok(self
            .http
            .get(format!("{REPOSITORY_API}/{path}"))
            .bearer_auth(token)
            .header("Accept", accept)
            .header("X-GitHub-Api-Version", "2026-03-10"))
    }

    async fn release(&self, path: &str) -> ApiResult<Option<Release>> {
        let mut response = self
            .request(path, "application/vnd.github+json")?
            .timeout(Duration::from_secs(20))
            .send()
            .await
            .map_err(|_| upstream_error())?;
        if response.status() == StatusCode::NOT_FOUND {
            return Err(ApiError(
                StatusCode::BAD_GATEWAY,
                "app_update_source_unavailable",
            ));
        }
        if !response.status().is_success() {
            return Err(upstream_error());
        }
        let mut bytes = Vec::new();
        while let Some(chunk) = response.chunk().await.map_err(|_| upstream_error())? {
            if bytes.len() + chunk.len() > 2 * 1024 * 1024 {
                return Err(upstream_error());
            }
            bytes.extend_from_slice(&chunk);
        }
        let release: Release = serde_json::from_slice(&bytes).map_err(|_| upstream_error())?;
        Ok((!release.draft && !release.prerelease).then_some(release))
    }

    async fn latest(&self) -> ApiResult<Option<Release>> {
        let mut cached = self.cached.lock().await;
        if let Some((checked, release)) = &*cached
            && checked.elapsed() < Duration::from_secs(900)
        {
            return Ok(release.clone());
        }
        let release = self.release("releases/latest").await?;
        *cached = Some((Instant::now(), release.clone()));
        Ok(release)
    }
}

#[utoipa::path(get, path = "/api/v1/app-updates/android/{variant}", operation_id = "androidAppUpdate", params(("variant" = String, Path)), responses((status = 200, body = Option<AndroidUpdate>), (status = "default", body = crate::api::models::Error)), security(("bearer" = []), ("cookie" = [])))]
pub async fn latest(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(variant): Path<String>,
) -> ApiResult<Json<Option<AndroidUpdate>>> {
    auth::authenticate(&state, &headers).await?;
    release::validate_variant(&variant)?;
    let release = state.app_updates.latest().await?;
    Ok(Json(
        release
            .map(|release| release.select(&variant))
            .transpose()?
            .flatten()
            .map(|(_, update)| update),
    ))
}

#[utoipa::path(get, path = "/api/v1/app-updates/android/{variant}/{version}/apk", operation_id = "downloadAndroidAppUpdate", params(("variant" = String, Path), ("version" = String, Path)), responses((status = 200, content_type = "application/vnd.android.package-archive", body = Vec<u8>), (status = "default", body = crate::api::models::Error)), security(("bearer" = []), ("cookie" = [])))]
pub async fn download(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path((variant, version)): Path<(String, String)>,
) -> ApiResult<Response> {
    auth::authenticate(&state, &headers).await?;
    release::validate_variant(&variant)?;
    release::version_code(&version)
        .ok_or(ApiError(StatusCode::BAD_REQUEST, "invalid_app_version"))?;
    let release = state
        .app_updates
        .release(&format!("releases/tags/v{version}"))
        .await?
        .ok_or(ApiError(StatusCode::NOT_FOUND, "app_update_unavailable"))?;
    if release.tag_name != format!("v{version}") {
        return Err(upstream_error());
    }
    let (asset, update) = release
        .select(&variant)?
        .ok_or(ApiError(StatusCode::NOT_FOUND, "app_update_unavailable"))?;
    state
        .app_updates
        .stream_asset(
            asset,
            update.size,
            "application/vnd.android.package-archive",
        )
        .await
}

impl ReleaseSource {
    async fn stream_asset(
        &self,
        asset: u64,
        size: u64,
        content_type: &'static str,
    ) -> ApiResult<Response> {
        let response = self
            .request(
                &format!("releases/assets/{asset}"),
                "application/octet-stream",
            )?
            .send()
            .await
            .map_err(|_| upstream_error())?;
        if !response.status().is_success() {
            return Err(upstream_error());
        }
        let stream = futures_util::stream::try_unfold(
            (response, 0u64),
            move |(mut response, received)| async move {
                match response.chunk().await.map_err(std::io::Error::other)? {
                    Some(chunk) if received + chunk.len() as u64 <= size => {
                        let count = received + chunk.len() as u64;
                        Ok(Some((chunk, (response, count))))
                    }
                    None if received == size => Ok(None),
                    _ => Err(std::io::Error::other("Invalid update size")),
                }
            },
        );
        Ok((
            [
                (header::CONTENT_TYPE, content_type),
                (header::CACHE_CONTROL, "private, no-store"),
            ],
            Body::from_stream(stream),
        )
            .into_response())
    }
}
