use super::{Provider, RequestContext, SearchQuery};
use crate::{
    error::{ApiError, ApiResult},
    metadata::providers::Reference,
};
use axum::http::StatusCode;
use reqwest::RequestBuilder;
use serde_json::{Value, json};

pub(crate) struct AniList;

impl Provider for AniList {
    fn fetch(
        &self,
        context: RequestContext<'_>,
        reference: &Reference,
    ) -> ApiResult<RequestBuilder> {
        let id = reference
            .id
            .parse::<i32>()
            .map_err(|_| ApiError(StatusCode::BAD_REQUEST, "invalid_provider_reference"))?;
        Ok(context.client.post(context.url).json(&json!({
            "query": "query ($id: Int) { Media(id: $id, type: ANIME, isAdult: false) { id type isAdult title { english romaji native } description(asHtml: false) seasonYear genres episodes } }",
            "variables": {"id": id}
        })))
    }

    fn search(
        &self,
        context: RequestContext<'_>,
        input: SearchQuery<'_>,
    ) -> ApiResult<RequestBuilder> {
        Ok(context.client.post(context.url).json(&json!({
            "query": "query ($search: String, $page: Int) { Page(page: $page, perPage: 25) { pageInfo { currentPage hasNextPage } media(search: $search, type: ANIME, isAdult: false) { id type isAdult title { romaji english native } seasonYear } } }",
            "variables": {"search": input.query, "page": input.page}
        })))
    }

    fn health(&self, context: RequestContext<'_>) -> ApiResult<RequestBuilder> {
        Ok(context
            .client
            .post(context.url)
            .json(&json!({"query": "query { __typename }"})))
    }

    fn healthy_response(&self, value: &Value) -> bool {
        value.get("errors").is_none() && value["data"]["__typename"].is_string()
    }
}
