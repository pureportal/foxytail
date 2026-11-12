use crate::{
    AppState,
    error::{ApiError, ApiResult},
    integrations::{self, Integration},
    metadata::transport,
};
use axum::http::StatusCode;
use serde_json::Value;
use std::collections::BTreeMap;

fn title(body: &Value) -> Option<String> {
    body["docs"][0]["editions"]["docs"][0]["title"]
        .as_str()
        .map(str::trim)
        .filter(|title| {
            !title.is_empty() && title.len() <= 300 && !title.chars().any(char::is_control)
        })
        .map(str::to_owned)
}

pub(crate) async fn titles(
    state: &AppState,
    integration: &Integration,
    work: &str,
    languages: &[String],
) -> ApiResult<BTreeMap<String, String>> {
    if !work.bytes().all(|byte| byte.is_ascii_alphanumeric()) || work.len() > 40 {
        return Err(ApiError(
            StatusCode::BAD_REQUEST,
            "invalid_provider_reference",
        ));
    }
    let agent = crate::metadata::providers::user_agent(&integration.options)
        .unwrap_or_else(|_| "Foxytail/0.1 (https://foxytail.net)".into());
    let mut found = BTreeMap::new();
    for language in languages {
        transport::wait_for_slot(state, integration).await?;
        let (client, mut url) = integrations::client(&integration.base_url, false)
            .await
            .map_err(|_| ApiError(StatusCode::BAD_GATEWAY, "provider_unavailable"))?;
        url.set_path("/search.json");
        let response = client
            .get(url)
            .header("User-Agent", &agent)
            .query(&[
                ("q", format!("key:/works/{work}")),
                (
                    "fields",
                    "key,editions,editions.title,editions.language".into(),
                ),
                ("lang", language.clone()),
                ("limit", "1".into()),
            ])
            .send()
            .await
            .map_err(|_| ApiError(StatusCode::BAD_GATEWAY, "provider_unavailable"))?;
        transport::check_response(state, integration, &response).await?;
        let body = integrations::response_json(response)
            .await
            .map_err(|_| ApiError(StatusCode::BAD_GATEWAY, "invalid_provider_response"))?;
        let matches_language = body["docs"][0]["editions"]["docs"][0]["language"]
            .as_array()
            .into_iter()
            .flatten()
            .filter_map(Value::as_str)
            .any(|code| {
                crate::integrations::indexer::release_name::language_code(code)
                    == Some(language.as_str())
            });
        if matches_language && let Some(title) = title(&body) {
            found.insert(language.clone(), title);
        }
    }
    transport::success(state, integration).await?;
    Ok(found)
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn the_best_edition_title_is_used() {
        let body = json!({"docs":[{"key":"/works/OL27482W","editions":{"docs":[{"title":" Der kleine Hobbit ","language":["ger"]}]}}]});
        assert_eq!(title(&body).as_deref(), Some("Der kleine Hobbit"));
        assert_eq!(title(&json!({"docs":[]})), None);
    }
}
