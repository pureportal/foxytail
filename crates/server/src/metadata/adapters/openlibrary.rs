use super::{Provider, RequestContext, SearchQuery};
use crate::{error::ApiResult, metadata::providers::Reference};
use reqwest::RequestBuilder;
use serde_json::Value;

pub(crate) struct OpenLibrary;

const FIELDS: &str = "key,title,subtitle,author_name,first_publish_year,cover_i,subject,language,number_of_pages_median,isbn,first_sentence";

fn agent(options: &Value) -> String {
    crate::metadata::providers::user_agent(options)
        .unwrap_or_else(|_| "Foxytail/0.1 (https://foxytail.net)".into())
}

impl Provider for OpenLibrary {
    fn fetch(
        &self,
        mut context: RequestContext<'_>,
        reference: &Reference,
    ) -> ApiResult<RequestBuilder> {
        context.url.set_path("/search.json");
        Ok(context
            .client
            .get(context.url)
            .header("User-Agent", agent(context.options))
            .query(&[
                ("q", format!("key:/works/{}", reference.id)),
                ("fields", FIELDS.into()),
                ("limit", "1".into()),
            ]))
    }

    fn search(
        &self,
        mut context: RequestContext<'_>,
        input: SearchQuery<'_>,
    ) -> ApiResult<RequestBuilder> {
        context.url.set_path("/search.json");
        Ok(context
            .client
            .get(context.url)
            .header("User-Agent", agent(context.options))
            .query(&[
                ("q", input.query.to_owned()),
                ("fields", FIELDS.into()),
                ("limit", "25".into()),
                ("page", input.page.to_string()),
            ]))
    }

    fn health(&self, mut context: RequestContext<'_>) -> ApiResult<RequestBuilder> {
        context.url.set_path("/search.json");
        Ok(context
            .client
            .get(context.url)
            .header("User-Agent", agent(context.options))
            .query(&[("q", "dune"), ("fields", "key"), ("limit", "1")]))
    }

    fn healthy_response(&self, value: &Value) -> bool {
        value["docs"].is_array()
    }
}
