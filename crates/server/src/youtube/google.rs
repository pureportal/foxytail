use crate::error::{ApiError, ApiResult};
use axum::http::StatusCode;
use reqwest::Method;
use serde::Deserialize;
use serde_json::Value;
use std::{sync::LazyLock, time::Duration};

const SCOPE: &str = "https://www.googleapis.com/auth/youtube";
const DEVICE_ENDPOINT: &str = "https://oauth2.googleapis.com/device/code";
const TOKEN_ENDPOINT: &str = "https://oauth2.googleapis.com/token";
const REVOKE_ENDPOINT: &str = "https://oauth2.googleapis.com/revoke";
const DATA_API: &str = "https://www.googleapis.com/youtube/v3/";

static CLIENT: LazyLock<Option<reqwest::Client>> = LazyLock::new(|| {
    reqwest::Client::builder()
        .https_only(true)
        .connect_timeout(Duration::from_secs(10))
        .timeout(Duration::from_secs(20))
        .redirect(reqwest::redirect::Policy::none())
        .user_agent("Foxytail")
        .build()
        .ok()
});

fn client() -> ApiResult<&'static reqwest::Client> {
    CLIENT.as_ref().ok_or(ApiError(
        StatusCode::INTERNAL_SERVER_ERROR,
        "youtube_unavailable",
    ))
}

fn unreachable(error: reqwest::Error) -> ApiError {
    tracing::warn!(error_code = "youtube_unreachable", cause = %error, "YouTube could not be reached");
    ApiError(StatusCode::BAD_GATEWAY, "youtube_unavailable")
}

#[derive(Deserialize)]
pub(super) struct DeviceCode {
    pub device_code: String,
    pub user_code: String,
    pub verification_url: String,
    pub expires_in: i64,
    pub interval: i32,
}

#[derive(Deserialize)]
pub(super) struct Tokens {
    pub access_token: String,
    pub refresh_token: Option<String>,
    pub expires_in: i64,
}

pub(super) enum Exchange {
    Pending,
    SlowDown,
    Granted(Tokens),
    Denied,
    Expired,
}

async fn form(endpoint: &str, fields: &[(&str, &str)]) -> ApiResult<(StatusCode, Value)> {
    let response = client()?
        .post(endpoint)
        .form(fields)
        .send()
        .await
        .map_err(unreachable)?;
    let status = StatusCode::from_u16(response.status().as_u16())
        .map_err(|_| ApiError(StatusCode::BAD_GATEWAY, "youtube_unavailable"))?;
    let body = response.json::<Value>().await.unwrap_or(Value::Null);
    Ok((status, body))
}

fn oauth_failure(body: &Value) -> ApiError {
    match body["error"].as_str() {
        Some("invalid_client") => ApiError(StatusCode::BAD_REQUEST, "youtube_client_invalid"),
        Some("unauthorized_client") => ApiError(StatusCode::BAD_REQUEST, "youtube_client_type"),
        Some("invalid_scope" | "restricted_client" | "org_internal") => {
            ApiError(StatusCode::BAD_REQUEST, "youtube_client_restricted")
        }
        error => {
            tracing::warn!(error_code = "youtube_oauth_failed", provider_error = ?error, "YouTube sign-in failed");
            ApiError(StatusCode::BAD_GATEWAY, "youtube_unavailable")
        }
    }
}

pub(super) async fn device_code(client_id: &str) -> ApiResult<DeviceCode> {
    let (status, body) = form(
        DEVICE_ENDPOINT,
        &[("client_id", client_id), ("scope", SCOPE)],
    )
    .await?;
    if !status.is_success() {
        return Err(oauth_failure(&body));
    }
    serde_json::from_value(body)
        .map_err(|_| ApiError(StatusCode::BAD_GATEWAY, "youtube_unavailable"))
}

pub(super) async fn exchange(
    client_id: &str,
    client_secret: &str,
    device_code: &str,
) -> ApiResult<Exchange> {
    let (status, body) = form(
        TOKEN_ENDPOINT,
        &[
            ("client_id", client_id),
            ("client_secret", client_secret),
            ("device_code", device_code),
            ("grant_type", "urn:ietf:params:oauth:grant-type:device_code"),
        ],
    )
    .await?;
    if status.is_success() {
        return serde_json::from_value(body)
            .map(Exchange::Granted)
            .map_err(|_| ApiError(StatusCode::BAD_GATEWAY, "youtube_unavailable"));
    }
    match body["error"].as_str() {
        Some("authorization_pending") => Ok(Exchange::Pending),
        Some("slow_down") => Ok(Exchange::SlowDown),
        Some("access_denied") => Ok(Exchange::Denied),
        Some("expired_token" | "invalid_grant") => Ok(Exchange::Expired),
        _ => Err(oauth_failure(&body)),
    }
}

pub(super) async fn refresh(
    client_id: &str,
    client_secret: &str,
    refresh_token: &str,
) -> ApiResult<Option<Tokens>> {
    let (status, body) = form(
        TOKEN_ENDPOINT,
        &[
            ("client_id", client_id),
            ("client_secret", client_secret),
            ("refresh_token", refresh_token),
            ("grant_type", "refresh_token"),
        ],
    )
    .await?;
    if status.is_success() {
        return serde_json::from_value(body)
            .map(Some)
            .map_err(|_| ApiError(StatusCode::BAD_GATEWAY, "youtube_unavailable"));
    }
    match body["error"].as_str() {
        Some("invalid_grant") => Ok(None),
        _ => Err(oauth_failure(&body)),
    }
}

pub(super) async fn revoke(token: &str) {
    match form(REVOKE_ENDPOINT, &[("token", token)]).await {
        Ok((status, _)) if status.is_success() || status == StatusCode::BAD_REQUEST => {}
        Ok((status, _)) => {
            tracing::warn!(
                error_code = "youtube_revoke_failed",
                status = status.as_u16(),
                "YouTube access could not be revoked"
            )
        }
        Err(_) => tracing::warn!(
            error_code = "youtube_revoke_failed",
            "YouTube access could not be revoked"
        ),
    }
}

#[derive(Clone, Copy, PartialEq, Eq)]
pub(super) enum Bucket {
    General,
    Search,
}

fn reason(body: &Value) -> Option<&str> {
    body["error"]["errors"][0]["reason"].as_str().or_else(|| {
        body["error"]["details"]
            .as_array()?
            .iter()
            .find_map(|detail| detail["reason"].as_str())
    })
}

fn data_failure(status: StatusCode, body: &Value, bucket: Bucket) -> ApiError {
    let reason = reason(body);
    match (status.as_u16(), reason) {
        (
            401 | 403,
            Some("youtubeSignupRequired" | "channelNotFound" | "NoLinkedYouTubeAccount"),
        ) => ApiError(StatusCode::FORBIDDEN, "youtube_channel_required"),
        (401, _) => {
            tracing::warn!(error_code = "youtube_unauthorized", reason = ?reason, "YouTube rejected the access token");
            ApiError(StatusCode::FORBIDDEN, "youtube_signed_out")
        }
        (
            403 | 429,
            Some(
                "quotaExceeded"
                | "dailyLimitExceeded"
                | "rateLimitExceeded"
                | "userRateLimitExceeded"
                | "RATE_LIMIT_EXCEEDED",
            ),
        )
        | (429, _) => ApiError(
            StatusCode::TOO_MANY_REQUESTS,
            if bucket == Bucket::Search {
                "youtube_search_limit"
            } else {
                "youtube_quota_exhausted"
            },
        ),
        (403, Some("accessNotConfigured" | "SERVICE_DISABLED")) => {
            ApiError(StatusCode::SERVICE_UNAVAILABLE, "youtube_api_disabled")
        }
        (403, _) => ApiError(StatusCode::FORBIDDEN, "youtube_forbidden"),
        (404, _) => ApiError(StatusCode::NOT_FOUND, "unavailable"),
        (400, Some("subscriptionDuplicate")) => ApiError(StatusCode::CONFLICT, "already_exists"),
        (400, _) => ApiError(StatusCode::BAD_REQUEST, "youtube_rejected"),
        _ => {
            tracing::warn!(error_code = "youtube_request_failed", status = status.as_u16(), reason = ?reason, "YouTube request failed");
            ApiError(StatusCode::BAD_GATEWAY, "youtube_unavailable")
        }
    }
}

pub(super) struct Call<'a> {
    pub method: Method,
    pub resource: &'a str,
    pub query: &'a [(&'a str, &'a str)],
    pub body: Option<Value>,
    pub bucket: Bucket,
}

impl<'a> Call<'a> {
    pub fn get(resource: &'a str, query: &'a [(&'a str, &'a str)]) -> Self {
        Self {
            method: Method::GET,
            resource,
            query,
            body: None,
            bucket: Bucket::General,
        }
    }
}

pub(super) async fn data(token: &str, call: Call<'_>) -> ApiResult<Value> {
    let mut request = client()?
        .request(call.method, format!("{DATA_API}{}", call.resource))
        .bearer_auth(token)
        .query(call.query);
    if let Some(body) = call.body {
        request = request.json(&body);
    }
    let response = request.send().await.map_err(unreachable)?;
    let status = StatusCode::from_u16(response.status().as_u16())
        .map_err(|_| ApiError(StatusCode::BAD_GATEWAY, "youtube_unavailable"))?;
    if status == StatusCode::NO_CONTENT {
        return Ok(Value::Null);
    }
    if status.is_success() {
        return response
            .json::<Value>()
            .await
            .map_err(|_| ApiError(StatusCode::BAD_GATEWAY, "youtube_unavailable"));
    }
    let body = response.json::<Value>().await.unwrap_or(Value::Null);
    Err(data_failure(status, &body, call.bucket))
}
