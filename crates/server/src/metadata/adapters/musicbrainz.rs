use super::{Provider, RequestContext, SearchQuery};
use crate::{
    error::{ApiError, ApiResult},
    metadata::providers::{Reference, user_agent},
};
use axum::http::StatusCode;
use reqwest::RequestBuilder;
use serde_json::Value;

pub(crate) struct MusicBrainz;

impl Provider for MusicBrainz {
    fn fetch(
        &self,
        mut context: RequestContext<'_>,
        reference: &Reference,
    ) -> ApiResult<RequestBuilder> {
        let agent = user_agent(context.options)
            .map_err(|_| ApiError(StatusCode::BAD_REQUEST, "provider_contact_required"))?;
        context
            .url
            .set_path(&format!("/ws/2/{}/{}", reference.entity, reference.id));
        let includes = match reference.entity.as_str() {
            "artist" => "genres",
            "release" => "artist-credits+genres+recordings+release-groups",
            _ => "artist-credits+genres",
        };
        Ok(context
            .client
            .get(context.url)
            .header("User-Agent", agent)
            .query(&[("fmt", "json"), ("inc", includes)]))
    }

    fn search(
        &self,
        mut context: RequestContext<'_>,
        input: SearchQuery<'_>,
    ) -> ApiResult<RequestBuilder> {
        let agent = user_agent(context.options)
            .map_err(|_| ApiError(StatusCode::BAD_REQUEST, "provider_contact_required"))?;
        context.url.set_path(&format!("/ws/2/{}/", input.entity));
        Ok(context
            .client
            .get(context.url)
            .header("User-Agent", agent)
            .query(&[
                ("query", input.query.to_owned()),
                ("fmt", "json".into()),
                ("limit", "25".into()),
                ("offset", ((input.page - 1) * 25).to_string()),
                ("dismax", "true".into()),
            ]))
    }

    fn health(&self, mut context: RequestContext<'_>) -> ApiResult<RequestBuilder> {
        let agent = user_agent(context.options)
            .map_err(|_| ApiError(StatusCode::BAD_REQUEST, "provider_contact_required"))?;
        context.url.set_path("/ws/2/genre/all");
        Ok(context
            .client
            .get(context.url)
            .header("User-Agent", agent)
            .query(&[("fmt", "json"), ("limit", "1")]))
    }

    fn healthy_response(&self, value: &Value) -> bool {
        value["genres"].is_array()
    }
}
