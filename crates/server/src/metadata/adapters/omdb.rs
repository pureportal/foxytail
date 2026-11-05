use super::{Provider, RequestContext, SearchQuery};
use crate::{
    error::{ApiError, ApiResult},
    metadata::providers::Reference,
};
use axum::http::StatusCode;
use reqwest::RequestBuilder;
use serde_json::Value;

pub(crate) struct Omdb;

impl Provider for Omdb {
    fn requires_credential(&self) -> bool {
        true
    }

    fn fetch(
        &self,
        context: RequestContext<'_>,
        reference: &Reference,
    ) -> ApiResult<RequestBuilder> {
        if context.credential.trim().is_empty() {
            return Err(ApiError(
                StatusCode::BAD_REQUEST,
                "provider_credentials_required",
            ));
        }
        Ok(context.client.get(context.url).query(&[
            ("apikey", context.credential.trim()),
            ("i", reference.id.as_str()),
            (
                "type",
                if reference.entity == "movie" {
                    "movie"
                } else {
                    "series"
                },
            ),
        ]))
    }

    fn search(
        &self,
        context: RequestContext<'_>,
        input: SearchQuery<'_>,
    ) -> ApiResult<RequestBuilder> {
        if context.credential.trim().is_empty() {
            return Err(ApiError(
                StatusCode::BAD_REQUEST,
                "provider_credentials_required",
            ));
        }
        Ok(context.client.get(context.url).query(&[
            ("apikey", context.credential.trim().to_owned()),
            ("s", input.query.to_owned()),
            (
                "type",
                if input.entity == "movie" {
                    "movie".into()
                } else {
                    "series".into()
                },
            ),
            ("page", input.page.to_string()),
        ]))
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
        value["Response"] == "True"
            && value["imdbID"]
                .as_str()
                .is_some_and(crate::metadata::ratings::valid_imdb)
    }
}
