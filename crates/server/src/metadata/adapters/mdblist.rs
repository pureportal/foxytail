use super::{Provider, RequestContext, SearchQuery};
use crate::{
    error::{ApiError, ApiResult},
    metadata::providers::Reference,
};
use axum::http::StatusCode;
use reqwest::RequestBuilder;
use serde_json::Value;

pub(crate) struct MdbList;

fn credential<'a>(context: &RequestContext<'a>) -> ApiResult<&'a str> {
    let key = context.credential.trim();
    if key.is_empty() {
        return Err(ApiError(
            StatusCode::BAD_REQUEST,
            "provider_credentials_required",
        ));
    }
    Ok(key)
}

impl Provider for MdbList {
    fn requires_credential(&self) -> bool {
        true
    }

    fn fetch(
        &self,
        context: RequestContext<'_>,
        reference: &Reference,
    ) -> ApiResult<RequestBuilder> {
        let key = credential(&context)?;
        if !crate::metadata::ratings::valid_imdb(&reference.id) {
            return Err(ApiError(
                StatusCode::BAD_REQUEST,
                "invalid_provider_reference",
            ));
        }
        let kind = if reference.entity == "movie" {
            "movie"
        } else {
            "show"
        };
        let mut url = context.url;
        url.set_path(&format!("/imdb/{kind}/{}", reference.id));
        Ok(context.client.get(url).query(&[("apikey", key)]))
    }

    fn search(&self, _: RequestContext<'_>, _: SearchQuery<'_>) -> ApiResult<RequestBuilder> {
        Err(ApiError(
            StatusCode::BAD_REQUEST,
            "provider_search_unsupported",
        ))
    }

    fn health(&self, context: RequestContext<'_>) -> ApiResult<RequestBuilder> {
        self.fetch(
            context,
            &Reference {
                entity: "movie".into(),
                id: "tt0133093".into(),
                locale: "en".into(),
            },
        )
    }

    fn healthy_response(&self, value: &Value) -> bool {
        value["ratings"].is_array()
    }
}
