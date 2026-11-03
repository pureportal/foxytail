#[cfg(test)]
mod tests;

use crate::{
    AppState,
    error::{ApiError, ApiResult},
    integrations::{self, Integration},
    metadata::{adapters, transport},
    security,
};
use axum::http::StatusCode;
use serde_json::Value;

fn configuration_cache_key(state: &AppState, integration: &Integration) -> String {
    format!(
        "foxytail:{}:tmdb-configuration:{}:{}",
        state.config.schema,
        integration.id,
        integration.configuration_signature()
    )
}

pub(super) async fn json_response(
    state: &AppState,
    integration: &Integration,
    path: Option<&str>,
    language: Option<&str>,
    body: Option<Value>,
) -> ApiResult<Value> {
    let configuration = integration.kind == "tmdb" && path == Some("/3/configuration");
    let key = configuration_cache_key(state, integration);
    let mut redis = state.redis.clone();
    if configuration
        && transport::cache_seconds(&integration.options, &reqwest::header::HeaderMap::new()) > 0
    {
        let mut connection = state.db.acquire().await?;
        integration.verify_configuration(&mut connection).await?;
        drop(connection);
        let cached: Option<String> = redis::cmd("GET")
            .arg(&key)
            .query_async(&mut redis)
            .await
            .map_err(|_| {
                ApiError(
                    StatusCode::SERVICE_UNAVAILABLE,
                    "provider_cache_unavailable",
                )
            })?;
        if let Some(cached) = cached {
            return serde_json::from_str(&cached).map_err(|_| {
                ApiError(StatusCode::INTERNAL_SERVER_ERROR, "invalid_provider_cache")
            });
        }
    }
    transport::wait_for_slot(state, integration).await?;
    let (client, mut url) = integrations::client(&integration.base_url, false)
        .await
        .map_err(|_| ApiError(StatusCode::BAD_GATEWAY, "provider_unavailable"))?;
    if let Some(path) = path {
        url.set_path(path);
    }
    if let Some(language) = language {
        url.query_pairs_mut().append_pair("language", language);
    }
    let request = if let Some(body) = body {
        client.post(url).json(&body)
    } else {
        let secret = security::decrypt(&integration.encrypted_secret, &state.config.master_key)
            .map_err(|_| ApiError(StatusCode::INTERNAL_SERVER_ERROR, "decryption_failed"))?;
        adapters::authenticate_tmdb(client.get(url), &secret)?
    };
    let response = match request.send().await {
        Ok(response) => response,
        Err(_) => {
            transport::failure(state, integration, None).await?;
            return Err(ApiError(StatusCode::BAD_GATEWAY, "provider_unavailable"));
        }
    };
    transport::check_response(state, integration, &response).await?;
    let lifetime = transport::cache_seconds(&integration.options, response.headers());
    let value = match integrations::response_json(response).await {
        Ok(value) => value,
        Err(_) => {
            transport::failure(state, integration, None).await?;
            return Err(ApiError(
                StatusCode::BAD_GATEWAY,
                "invalid_provider_response",
            ));
        }
    };
    if configuration && !adapters::resolve("tmdb").unwrap().healthy_response(&value) {
        transport::failure(state, integration, None).await?;
        return Err(ApiError(
            StatusCode::BAD_GATEWAY,
            "invalid_provider_response",
        ));
    }
    transport::success(state, integration).await?;
    if configuration && lifetime > 0 {
        let mut tx = state.db.begin().await?;
        integration.verify_configuration(&mut tx).await?;
        redis::cmd("SET")
            .arg(key)
            .arg(value.to_string())
            .arg("EX")
            .arg(lifetime)
            .query_async::<String>(&mut redis)
            .await
            .map_err(|_| {
                ApiError(
                    StatusCode::SERVICE_UNAVAILABLE,
                    "provider_cache_unavailable",
                )
            })?;
        tx.commit().await?;
    }
    Ok(value)
}
