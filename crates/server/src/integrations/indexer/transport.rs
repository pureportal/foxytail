use super::{models::IndexerCapabilities, xml};
use crate::{
    AppState,
    error::{ApiError, ApiResult},
    integrations::{Integration, client},
    metadata::transport,
    security,
};
use axum::http::StatusCode;

fn same_site(target: &url::Url, base: &url::Url) -> bool {
    let (Some(target_host), Some(base_host)) = (target.host_str(), base.host_str()) else {
        return false;
    };
    if target_host == base_host {
        return true;
    }
    let labels: Vec<&str> = base_host.split('.').collect();
    labels.len() >= 2
        && target_host
            .strip_suffix(&labels[labels.len() - 2..].join("."))
            .is_some_and(|prefix| prefix.ends_with('.'))
}

async fn follow_redirects(
    mut response: reqwest::Response,
    base: &str,
) -> anyhow::Result<reqwest::Response> {
    let base = url::Url::parse(base)?;
    for _ in 0..3 {
        if !response.status().is_redirection() {
            return Ok(response);
        }
        let location = response
            .headers()
            .get(reqwest::header::LOCATION)
            .and_then(|value| value.to_str().ok())
            .ok_or_else(|| anyhow::anyhow!("Redirect target missing"))?;
        let target = response.url().join(location)?;
        anyhow::ensure!(
            same_site(&target, &base) && (target.scheme() == "https" || base.scheme() == "http"),
            "Redirect leaves the indexer"
        );
        let (client, _) = client(&target.origin().ascii_serialization(), true).await?;
        response = client.get(target).send().await?;
    }
    anyhow::bail!("Too many indexer redirects")
}

pub(super) async fn request(
    state: &AppState,
    integration: &Integration,
    parameters: &[(&str, String)],
    limit: usize,
) -> ApiResult<String> {
    if integration.kind != "newznab" {
        return Err(ApiError(StatusCode::BAD_REQUEST, "indexer_required"));
    }
    for attempt in 0..3 {
        match transport::acquire(state, integration).await {
            Ok(()) => break,
            Err(error) if error.1 == "provider_rate_limited" && attempt < 2 => {
                tokio::time::sleep(std::time::Duration::from_millis(2100)).await
            }
            Err(error) => return Err(error),
        }
    }
    let (client, mut url) = client(&integration.base_url, true)
        .await
        .map_err(|_| ApiError(StatusCode::BAD_GATEWAY, "indexer_unavailable"))?;
    url.set_path(&format!("{}/api", url.path().trim_end_matches('/')));
    let secret = security::decrypt(&integration.encrypted_secret, &state.config.master_key)
        .map_err(|_| ApiError(StatusCode::INTERNAL_SERVER_ERROR, "decryption_failed"))?;
    let mut query = vec![("apikey", secret)];
    query.extend_from_slice(parameters);
    let response = match client.get(url).query(&query).send().await {
        Ok(response) => follow_redirects(response, &integration.base_url).await,
        Err(error) => Err(error.into()),
    };
    let mut response = match response {
        Ok(response) => response,
        Err(_) => {
            transport::failure(state, integration, None).await?;
            return Err(ApiError(StatusCode::BAD_GATEWAY, "indexer_unavailable"));
        }
    };
    transport::check_response(state, integration, &response).await?;
    let result = async {
        anyhow::ensure!(
            response.content_length().is_none_or(|n| n <= limit as u64),
            "Indexer response too large"
        );
        let mut bytes = Vec::new();
        while let Some(chunk) = response.chunk().await? {
            anyhow::ensure!(
                bytes.len() + chunk.len() <= limit,
                "Indexer response too large"
            );
            bytes.extend_from_slice(&chunk);
        }
        Ok::<_, anyhow::Error>(String::from_utf8_lossy(&bytes).into_owned())
    }
    .await;
    match result {
        Ok(value) => {
            let error = roxmltree::Document::parse_with_options(
                &value,
                roxmltree::ParsingOptions {
                    allow_dtd: false,
                    nodes_limit: 50_000,
                    entity_resolver: None,
                },
            )
            .ok()
            .and_then(|document| {
                let root = document.root_element();
                root.has_tag_name("error").then(|| {
                    root.attribute("code")
                        .and_then(|code| code.parse::<u32>().ok())
                        .unwrap_or(900)
                })
            });
            if let Some(code) = error {
                let limited = matches!(code, 500 | 501);
                transport::failure(state, integration, limited.then_some(60)).await?;
                return Err(if limited {
                    ApiError(StatusCode::TOO_MANY_REQUESTS, "indexer_rate_limited")
                } else {
                    ApiError(StatusCode::BAD_GATEWAY, "indexer_unavailable")
                });
            }
            Ok(value)
        }
        Err(error) => {
            let cause = match error.downcast::<reqwest::Error>() {
                Ok(error) => error.without_url().to_string(),
                Err(error) => error.to_string(),
            };
            tracing::warn!(error_code = "invalid_indexer_response", indexer_id = %integration.id, cause = %cause, "Indexer response unreadable");
            transport::failure(state, integration, None).await?;
            Err(ApiError(
                StatusCode::BAD_GATEWAY,
                "invalid_indexer_response",
            ))
        }
    }
}

pub(super) async fn capabilities(
    state: &AppState,
    integration: &Integration,
    fresh: bool,
) -> ApiResult<IndexerCapabilities> {
    if integration.kind != "newznab" {
        return Err(ApiError(StatusCode::BAD_REQUEST, "indexer_required"));
    }
    let signature = integration.configuration_signature();
    if !fresh && let Some(value) = sqlx::query_scalar::<_, serde_json::Value>("SELECT capabilities FROM indexer_capabilities WHERE integration_id=$1 AND configuration_signature=$2 AND fetched_at>now()-interval '1 hour'").bind(integration.id).bind(&signature).fetch_optional(&state.db).await? {
        return serde_json::from_value(value).map_err(|_| ApiError(StatusCode::INTERNAL_SERVER_ERROR, "invalid_capabilities_cache"));
    }
    let document = request(state, integration, &[("t", "caps".into())], 4 * 1024 * 1024).await?;
    let capabilities = match xml::capabilities(&document) {
        Ok(caps) => caps,
        Err(_) => {
            transport::failure(state, integration, None).await?;
            return Err(ApiError(
                StatusCode::BAD_GATEWAY,
                "invalid_indexer_response",
            ));
        }
    };
    let mut tx = state.db.begin().await?;
    integration.verify_configuration(&mut tx).await?;
    sqlx::query("INSERT INTO indexer_capabilities(integration_id,capabilities,configuration_signature) VALUES($1,$2,$3) ON CONFLICT(integration_id) DO UPDATE SET capabilities=excluded.capabilities,configuration_signature=excluded.configuration_signature,fetched_at=now()")
        .bind(integration.id).bind(serde_json::to_value(&capabilities).map_err(|_| ApiError(StatusCode::INTERNAL_SERVER_ERROR, "response_contract_failure"))?).bind(signature).execute(&mut *tx).await?;
    tx.commit().await?;
    transport::success(state, integration).await?;
    Ok(capabilities)
}

#[cfg(test)]
mod tests {
    use super::same_site;

    #[test]
    fn redirects_stay_on_the_indexer_site() {
        let base = url::Url::parse("https://treasure-maps.com").unwrap();
        for (target, allowed) in [
            ("https://treasure-maps.com/x", true),
            ("https://file.treasure-maps.com/getnzb?id=1", true),
            ("https://nottreasure-maps.com/x", false),
            ("https://treasure-maps.com.evil.test/x", false),
            ("https://169.254.169.254/latest", false),
        ] {
            assert_eq!(
                same_site(&url::Url::parse(target).unwrap(), &base),
                allowed,
                "{target}"
            );
        }
    }
}
