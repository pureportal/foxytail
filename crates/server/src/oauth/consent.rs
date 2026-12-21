use crate::{
    AppState,
    auth::{self, Identity},
    error::{ApiError, ApiResult},
};
use axum::{
    Json, Router,
    body::Bytes,
    extract::{Query, State},
    http::{HeaderMap, StatusCode},
    response::Response,
    routing::{get, get_service},
};
use pureportal_api::oauth::{ConsentState, TrustLine};
use serde::{Deserialize, Serialize};
use std::path::PathBuf;
use tower_http::services::ServeFile;

#[derive(Deserialize)]
struct ConsentQuery {
    request: String,
}

#[derive(Serialize)]
#[serde(
    tag = "kind",
    rename_all = "snake_case",
    rename_all_fields = "camelCase"
)]
enum Trust {
    Verified { domain: String },
    Desktop,
    Unverified { redirect_host: String },
}

#[derive(Serialize)]
#[serde(
    tag = "state",
    rename_all = "snake_case",
    rename_all_fields = "camelCase"
)]
enum ConsentDetails {
    Ready {
        request_id: String,
        csrf: String,
        client_name: String,
        logo_uri: Option<String>,
        trust: Trust,
        scopes: Vec<&'static str>,
        account_name: String,
    },
    Redirect {
        location: String,
    },
    Invalid {
        message: String,
    },
}

pub(crate) fn routes(index: PathBuf) -> Router<AppState> {
    Router::new()
        .route(
            "/oauth/consent",
            get_service(ServeFile::new(index)).post(submit),
        )
        .route("/oauth/consent/details", get(details))
}

async fn account(state: &AppState, headers: &HeaderMap) -> ApiResult<Identity> {
    let identity = auth::authenticate(state, headers).await?;
    if !identity.browser {
        return Err(ApiError(StatusCode::FORBIDDEN, "browser_session_required"));
    }
    Ok(identity)
}

async fn details(
    State(state): State<AppState>,
    headers: HeaderMap,
    Query(query): Query<ConsentQuery>,
) -> ApiResult<Json<ConsentDetails>> {
    let identity = account(&state, &headers).await?;
    let consent = state
        .oauth
        .load_consent(&query.request, &identity.account_id.to_string())
        .await
        .map_err(|error| ApiError(error.status, error.code))?;
    Ok(Json(match consent {
        ConsentState::Ready(view) => ConsentDetails::Ready {
            request_id: view.request_id,
            csrf: view.csrf,
            client_name: view.client_name,
            logo_uri: view.logo_uri,
            trust: match view.trust {
                TrustLine::Verified { domain } => Trust::Verified { domain },
                TrustLine::Desktop => Trust::Desktop,
                TrustLine::Unverified { redirect_host } => Trust::Unverified { redirect_host },
            },
            scopes: view.scopes.iter().map(|scope| scope.as_str()).collect(),
            account_name: identity.profile_name,
        },
        ConsentState::Redirect(location) => ConsentDetails::Redirect { location },
        ConsentState::Invalid(message) => ConsentDetails::Invalid { message },
    }))
}

async fn submit(
    State(state): State<AppState>,
    headers: HeaderMap,
    body: Bytes,
) -> ApiResult<Response> {
    let identity = account(&state, &headers).await?;
    Ok(state
        .oauth
        .submit_consent(&headers, &body, &identity.account_id.to_string())
        .await)
}
