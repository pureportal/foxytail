use axum::{
    Json,
    extract::Request,
    http::StatusCode,
    middleware::Next,
    response::{IntoResponse, Response},
};

#[derive(Debug)]
pub struct ApiError(pub StatusCode, pub &'static str);
pub type ApiResult<T> = Result<T, ApiError>;

impl IntoResponse for ApiError {
    fn into_response(self) -> Response {
        (
            self.0,
            Json(crate::api::models::Error {
                error: self.1.to_owned(),
            }),
        )
            .into_response()
    }
}

pub async fn normalize(request: Request, next: Next) -> Response {
    let path = request.uri().path();
    let api = path.starts_with("/api/v1/") || path.starts_with("/oauth/");
    let response = next.run(request).await;
    if !api
        || !(response.status().is_client_error() || response.status().is_server_error())
        || response
            .headers()
            .get(axum::http::header::CONTENT_TYPE)
            .and_then(|value| value.to_str().ok())
            .is_some_and(|value| value.starts_with("application/json"))
    {
        return response;
    }
    let code = match response.status() {
        StatusCode::PAYLOAD_TOO_LARGE => "request_too_large",
        StatusCode::METHOD_NOT_ALLOWED => "method_not_allowed",
        StatusCode::BAD_REQUEST | StatusCode::UNPROCESSABLE_ENTITY => "invalid_request",
        _ => "request_failed",
    };
    let mut normalized = ApiError(response.status(), code).into_response();
    if let Some(allow) = response.headers().get(axum::http::header::ALLOW) {
        normalized
            .headers_mut()
            .insert(axum::http::header::ALLOW, allow.clone());
    }
    normalized
}
impl From<sqlx::Error> for ApiError {
    fn from(error: sqlx::Error) -> Self {
        if matches!(error, sqlx::Error::RowNotFound) {
            return Self(StatusCode::NOT_FOUND, "unavailable");
        }
        if let sqlx::Error::Database(ref db) = error
            && db.is_unique_violation()
        {
            return Self(StatusCode::CONFLICT, "already_exists");
        }
        tracing::error!(error_code = "database_failure", "Database operation failed");
        Self(StatusCode::INTERNAL_SERVER_ERROR, "database_failure")
    }
}
impl From<std::io::Error> for ApiError {
    fn from(_: std::io::Error) -> Self {
        Self(StatusCode::NOT_FOUND, "unavailable")
    }
}
