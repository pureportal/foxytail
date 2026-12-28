pub mod android;
pub mod windows;

use crate::error::{ApiError, ApiResult};
use axum::{body::Body, extract::Request, http::StatusCode, response::Response};
use std::path::Path;
use tower_http::services::ServeFile;

pub(crate) const VERSION: &str = env!("CARGO_PKG_VERSION");

async fn file_size(path: &Path) -> std::io::Result<Option<u64>> {
    match tokio::fs::metadata(path).await {
        Ok(metadata) => Ok(Some(metadata.len())),
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => Ok(None),
        Err(error) => Err(error),
    }
}

fn unreadable(error: std::io::Error) -> ApiError {
    tracing::error!(%error, "App package could not be read");
    ApiError(StatusCode::INTERNAL_SERVER_ERROR, "app_update_unreadable")
}

async fn deliver(package: &Path, version: &str, request: Request) -> ApiResult<Response> {
    if version != VERSION {
        return Err(ApiError(StatusCode::NOT_FOUND, "app_update_unavailable"));
    }
    let response = ServeFile::new(package).try_call(request).await?;
    Ok(response.map(Body::new))
}
