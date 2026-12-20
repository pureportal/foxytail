mod details;

use axum::{
    extract::Request,
    http::{StatusCode, header},
    middleware::Next,
    response::{IntoResponse, Response},
};
use pureportal_api::problem::{ErrorCode, Problem};

#[derive(Debug)]
pub struct ApiError(pub StatusCode, pub &'static str);
pub type ApiResult<T> = Result<T, ApiError>;

fn code_of(status: StatusCode) -> ErrorCode {
    match status {
        StatusCode::UNAUTHORIZED => ErrorCode::Unauthorized,
        StatusCode::FORBIDDEN => ErrorCode::Forbidden,
        StatusCode::NOT_FOUND | StatusCode::GONE => ErrorCode::NotFound,
        StatusCode::CONFLICT => ErrorCode::Conflict,
        StatusCode::PRECONDITION_FAILED => ErrorCode::PreconditionFailed,
        StatusCode::TOO_MANY_REQUESTS => ErrorCode::RateLimited,
        StatusCode::BAD_GATEWAY | StatusCode::SERVICE_UNAVAILABLE | StatusCode::GATEWAY_TIMEOUT => {
            ErrorCode::Unavailable
        }
        status if status.is_client_error() => ErrorCode::InvalidInput,
        _ => ErrorCode::Internal,
    }
}

fn fallback_detail(code: ErrorCode) -> &'static str {
    match code {
        ErrorCode::InvalidInput => "Check the input and try again.",
        ErrorCode::Unauthorized => "Sign in to continue.",
        ErrorCode::Forbidden => "You can't do this.",
        ErrorCode::NotFound => "This item does not exist.",
        ErrorCode::Conflict => "This changed in the meantime. Reload and try again.",
        ErrorCode::PreconditionFailed => "This changed since you read it. Read it again and retry.",
        ErrorCode::RateLimited => "Too many requests. Try again in a moment.",
        ErrorCode::Unavailable => "This is unavailable right now. Try again later.",
        ErrorCode::Internal => "Something went wrong. Try again later.",
    }
}

pub(crate) fn describe(reason: &str) -> &'static str {
    details::detail(reason).unwrap_or_else(|| fallback_detail(ErrorCode::Unavailable))
}

impl ApiError {
    pub(crate) fn kit(&self) -> pureportal_api::problem::ApiError {
        let code = code_of(self.0);
        let detail = details::detail(self.1).unwrap_or_else(|| fallback_detail(code));
        pureportal_api::problem::ApiError::new(code, detail).with_reason(self.1)
    }
}

impl IntoResponse for ApiError {
    fn into_response(self) -> Response {
        self.kit().into_response()
    }
}

pub async fn normalize(request: Request, next: Next) -> Response {
    let path = request.uri().path();
    let api = path.starts_with("/api/");
    let response = next.run(request).await;
    let status = response.status();
    if !api
        || !(status.is_client_error() || status.is_server_error())
        || response
            .headers()
            .get(header::CONTENT_TYPE)
            .is_some_and(|value| !value.is_empty())
    {
        return response;
    }
    let error = response
        .extensions()
        .get::<pureportal_api::problem::ApiError>()
        .cloned()
        .unwrap_or_else(|| {
            let code = code_of(status);
            pureportal_api::problem::ApiError::new(code, fallback_detail(code))
        });
    let detail = if error.code == ErrorCode::Internal {
        fallback_detail(ErrorCode::Internal).to_owned()
    } else {
        error.message.clone()
    };
    let mut problem = Problem::new(error.code, detail, uuid::Uuid::new_v4().to_string())
        .with_reason(error.reason.clone())
        .into_response();
    for name in [header::ALLOW, header::RETRY_AFTER] {
        if let Some(value) = response.headers().get(&name) {
            problem.headers_mut().insert(name, value.clone());
        }
    }
    problem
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
