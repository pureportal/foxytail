use crate::{
    AppState,
    error::{ApiError, ApiResult},
};
use axum::{
    Router,
    body::{Body, to_bytes},
    extract::{Path, Request, State},
    http::{StatusCode, header},
    response::{IntoResponse, Response},
    routing::get,
};
use std::time::Duration;
use uuid::Uuid;

static REQUESTS: tokio::sync::Semaphore = tokio::sync::Semaphore::const_new(4);

pub fn router() -> Router<AppState> {
    Router::new().route("/sabnzbd/{id}/api", get(proxy).post(proxy).options(proxy))
}

async fn proxy(State(state): State<AppState>, Path(id): Path<Uuid>, request: Request) -> Response {
    match forward(&state, id, request).await {
        Ok(response) => response,
        Err(error) => error.into_response(),
    }
}

async fn forward(state: &AppState, id: Uuid, request: Request) -> ApiResult<Response> {
    let _permit = REQUESTS
        .try_acquire()
        .map_err(|_| ApiError(StatusCode::TOO_MANY_REQUESTS, "try_again_later"))?;
    let integration = super::get(state, id).await?;
    if integration.kind != "foxytail" {
        return Err(ApiError(StatusCode::NOT_FOUND, "not_found"));
    }
    let (client, mut url) = super::client(&integration.base_url, true)
        .await
        .map_err(|_| ApiError(StatusCode::BAD_GATEWAY, "integration_unavailable"))?;
    url.set_path(&format!("{}/api", url.path().trim_end_matches('/')));
    url.set_query(request.uri().query());
    let method = request.method().clone();
    let mut upstream = client.request(method, url);
    for name in [
        header::CONTENT_TYPE,
        header::ORIGIN,
        header::ACCESS_CONTROL_REQUEST_METHOD,
        header::ACCESS_CONTROL_REQUEST_HEADERS,
    ] {
        if let Some(value) = request.headers().get(&name) {
            upstream = upstream.header(name, value);
        }
    }
    let body = tokio::time::timeout(
        Duration::from_secs(120),
        to_bytes(request.into_body(), 64 * 1024 * 1024 + 65536),
    )
    .await
    .map_err(|_| ApiError(StatusCode::REQUEST_TIMEOUT, "upload_timed_out"))?
    .map_err(|_| ApiError(StatusCode::PAYLOAD_TOO_LARGE, "invalid_nzb"))?;
    let upstream = upstream
        .body(body)
        .send()
        .await
        .map_err(|_| ApiError(StatusCode::BAD_GATEWAY, "integration_unavailable"))?;
    let status = upstream.status();
    let headers = upstream.headers().clone();
    let bytes = super::response_bytes(upstream)
        .await
        .map_err(|_| ApiError(StatusCode::BAD_GATEWAY, "invalid_provider_response"))?;
    let mut response = Response::builder()
        .status(status)
        .header(header::CONTENT_TYPE, "application/json")
        .header(header::CACHE_CONTROL, "private, no-store")
        .header(header::REFERRER_POLICY, "no-referrer")
        .header(header::X_CONTENT_TYPE_OPTIONS, "nosniff");
    for name in [
        header::ACCESS_CONTROL_ALLOW_ORIGIN,
        header::ACCESS_CONTROL_ALLOW_METHODS,
        header::ACCESS_CONTROL_ALLOW_HEADERS,
        header::VARY,
    ] {
        if let Some(value) = headers.get(&name) {
            response = response.header(name, value);
        }
    }
    response.body(Body::from(bytes)).map_err(|_| {
        ApiError(
            StatusCode::INTERNAL_SERVER_ERROR,
            "response_contract_failure",
        )
    })
}
