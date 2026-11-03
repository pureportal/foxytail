use super::{Provider, RequestContext, SearchQuery};
use crate::{
    error::{ApiError, ApiResult},
    metadata::providers::Reference,
};
use axum::http::StatusCode;
use reqwest::RequestBuilder;
use serde_json::Value;

pub(crate) struct Tmdb;

pub(crate) fn authenticate(request: RequestBuilder, credential: &str) -> ApiResult<RequestBuilder> {
    let credential = credential.trim();
    if credential.is_empty() {
        return Err(ApiError(
            StatusCode::BAD_REQUEST,
            "provider_credentials_required",
        ));
    }
    if credential.len() == 32 && credential.bytes().all(|byte| byte.is_ascii_hexdigit()) {
        Ok(request.query(&[("api_key", credential)]))
    } else {
        Ok(request.bearer_auth(credential))
    }
}

impl Provider for Tmdb {
    fn requires_credential(&self) -> bool {
        true
    }

    fn fetch(
        &self,
        mut context: RequestContext<'_>,
        reference: &Reference,
    ) -> ApiResult<RequestBuilder> {
        context
            .url
            .set_path(&format!("/3/{}/{}", reference.entity, reference.id));
        authenticate(context.client.get(context.url), context.credential).map(|request| {
            request.query(&[
                ("language", reference.locale.as_str()),
                (
                    "append_to_response",
                    "external_ids,alternative_titles,translations",
                ),
            ])
        })
    }

    fn search(
        &self,
        mut context: RequestContext<'_>,
        input: SearchQuery<'_>,
    ) -> ApiResult<RequestBuilder> {
        context.url.set_path(&format!("/3/search/{}", input.entity));
        authenticate(context.client.get(context.url), context.credential).map(|request| {
            request.query(&[
                ("query", input.query.to_owned()),
                ("language", input.locale.to_owned()),
                ("include_adult", "false".into()),
                ("page", input.page.to_string()),
            ])
        })
    }

    fn health(&self, mut context: RequestContext<'_>) -> ApiResult<RequestBuilder> {
        context.url.set_path("/3/configuration");
        authenticate(context.client.get(context.url), context.credential)
    }

    fn healthy_response(&self, value: &Value) -> bool {
        value["images"]["secure_base_url"]
            .as_str()
            .is_some_and(|url| url.starts_with("https://"))
    }
}
