mod access;
mod case;
pub mod models;
mod routes;
mod schemas;

use crate::{
    AppState,
    error::{ApiError, ApiResult},
};
use axum::{
    Json, Router,
    http::{StatusCode, header},
    response::{IntoResponse, Response},
};
use pureportal_api::{
    api::{
        Api, ApiConfig, ApiDocument, DEFAULT_RATE_LIMITS, MemoryIdempotencyStore, finalize_document,
    },
    cursor::{Page, decode_cursor, page_of},
    rate_limit::RateLimiter,
};
use serde::{Deserialize, Serialize, de::DeserializeOwned};
use serde_json::Value;
use std::sync::Arc;
use utoipa::OpenApi;
use utoipa_axum::router::OpenApiRouter;

pub(crate) use access::Access;
pub(crate) use case::to_camel;
pub(crate) use schemas::{
    Binary, closed_variants, labels, languages, untrusted_fields, untrusted_optional_text,
    untrusted_optional_text_with_default, untrusted_text,
};

pub const TITLE: &str = "Foxytail";
pub(crate) const DEFAULT_LIMIT: u32 = 25;
pub(crate) const MAX_LIMIT: u32 = 100;

pub fn response<T: DeserializeOwned>(value: Value) -> ApiResult<Json<T>> {
    serde_json::from_value(value).map(Json).map_err(|_| {
        tracing::error!(
            error_code = "response_contract_failure",
            "Response contract failed"
        );
        ApiError(
            StatusCode::INTERNAL_SERVER_ERROR,
            "response_contract_failure",
        )
    })
}

pub(crate) fn limit(limit: Option<u32>) -> ApiResult<usize> {
    let limit = limit.unwrap_or(DEFAULT_LIMIT);
    if !(1..=MAX_LIMIT).contains(&limit) {
        return Err(ApiError(StatusCode::BAD_REQUEST, "invalid_limit"));
    }
    Ok(limit as usize)
}

pub(crate) fn cursor<T: DeserializeOwned>(cursor: Option<&str>) -> ApiResult<Option<T>> {
    decode_cursor(cursor).map_err(|_| ApiError(StatusCode::BAD_REQUEST, "invalid_cursor"))
}

#[derive(Deserialize, utoipa::IntoParams)]
#[into_params(parameter_in = Query, rename_all = "camelCase")]
pub struct Pagination {
    #[param(max_length = 500)]
    pub cursor: Option<String>,
    #[param(minimum = 1, maximum = 100)]
    pub limit: Option<u32>,
}

impl Pagination {
    pub(crate) fn apply<T, K: Serialize + DeserializeOwned + PartialEq>(
        &self,
        items: Vec<T>,
        key: impl Fn(&T) -> K,
    ) -> ApiResult<Page<T>> {
        let limit = limit(self.limit)?;
        let start = match cursor::<K>(self.cursor.as_deref())? {
            Some(after) => {
                items
                    .iter()
                    .position(|item| key(item) == after)
                    .ok_or(ApiError(StatusCode::BAD_REQUEST, "invalid_cursor"))?
                    + 1
            }
            None => 0,
        };
        let rest = items.into_iter().skip(start).take(limit + 1).collect();
        Ok(page_of(rest, limit, key))
    }
}

pub(crate) fn created<T: Serialize>(location: String, body: T) -> Response {
    (
        StatusCode::CREATED,
        [(header::LOCATION, location)],
        Json(body),
    )
        .into_response()
}

#[derive(OpenApi)]
#[openapi(info(
    title = "Foxytail",
    version = "1.0.0",
    description = "Media library, requests, downloads and playback of a Foxytail server.",
    license(name = "FCL-1.0-ALv2", url = "https://fcl.dev/")
))]
struct Document;

fn operations() -> OpenApiRouter<AppState> {
    let mut openapi = Document::openapi();
    openapi.merge(crate::webhooks::webhook_openapi(&crate::webhooks::events()));
    OpenApiRouter::with_openapi(openapi).merge(routes::routes())
}

fn finalize(openapi: utoipa::openapi::OpenApi) -> Result<ApiDocument, String> {
    let mut document = finalize_document(openapi)?;
    document.json["webhooks"] = crate::webhooks::webhooks_document(&crate::webhooks::events());
    Ok(document)
}

pub fn document() -> Result<Value, String> {
    let (_, openapi) = operations().split_for_parts();
    finalize(openapi).map(|document| document.json)
}

pub(crate) fn build(state: &AppState) -> Result<(Api, Router), String> {
    let (routes, openapi) = operations().with_state(state.clone()).split_for_parts();
    let document = finalize(openapi)?;
    let shapes = Arc::new(document.json.clone());
    let access = Arc::new(Access::new(state));
    let api = Api::new(
        ApiConfig {
            origin: state.config.origin(),
            title: TITLE.to_owned(),
            document,
            authenticator: access.clone(),
            sessions: access,
            idempotency: Arc::new(MemoryIdempotencyStore::default()),
            limiter: Arc::new(RateLimiter::default()),
            limits: DEFAULT_RATE_LIMITS,
        },
        routes
            .route_layer(axum::middleware::from_fn_with_state(
                shapes,
                case::translate,
            ))
            .route_layer(axum::middleware::from_fn_with_state(
                state.clone(),
                crate::oauth::bridge,
            ))
            .merge(crate::webhooks::routes(state)),
    );
    let router = api.router();
    Ok((api, router))
}
