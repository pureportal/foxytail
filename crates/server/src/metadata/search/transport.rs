use super::{
    decode,
    models::{ProviderSearchInput, SearchPage},
};
use crate::{
    AppState,
    error::{ApiError, ApiResult},
    integrations::{self, Integration},
    metadata::{adapters, transport},
    security,
};
use axum::http::StatusCode;
use serde_json::json;

pub(crate) async fn search(
    state: &AppState,
    integration: &Integration,
    input: &ProviderSearchInput,
) -> ApiResult<SearchPage> {
    let entity = decode::entity(&integration.kind, input)
        .map_err(|_| ApiError(StatusCode::BAD_REQUEST, "invalid_query"))?;
    let hash = security::digest(
        &json!([input.kind, entity, input.query, input.locale, input.page]).to_string(),
    );
    let signature = integration.configuration_signature();
    if integration.options["cache_ttl_seconds"]
        .as_u64()
        .is_some_and(|seconds| seconds > 0)
    {
        let mut connection = state.db.acquire().await?;
        integration.verify_configuration(&mut connection).await?;
        let cached: Option<serde_json::Value> = sqlx::query_scalar("SELECT results FROM provider_search_cache WHERE integration_id=$1 AND query_hash=$2 AND configuration_signature=$3 AND expires_at>now()").bind(integration.id).bind(&hash).bind(&signature).fetch_optional(&mut *connection).await?;
        drop(connection);
        if let Some(cached) = cached {
            return serde_json::from_value(cached).map_err(|_| {
                ApiError(StatusCode::INTERNAL_SERVER_ERROR, "invalid_provider_cache")
            });
        }
    }
    transport::acquire(state, integration).await?;
    let (client, url) = integrations::client(&integration.base_url, false)
        .await
        .map_err(|_| ApiError(StatusCode::BAD_GATEWAY, "provider_unavailable"))?;
    let provider = adapters::resolve(&integration.kind).ok_or(ApiError(
        StatusCode::BAD_REQUEST,
        "provider_search_unsupported",
    ))?;
    let credential = adapters::credential(state, integration, provider)?;
    let request = provider.search(
        adapters::RequestContext {
            client: &client,
            url,
            credential: &credential,
            options: &integration.options,
        },
        adapters::SearchQuery {
            entity: &entity,
            query: &input.query,
            locale: &input.locale,
            page: input.page,
        },
    )?;
    let response = match request.send().await {
        Ok(response) => response,
        Err(_) => {
            transport::failure(state, integration, None).await?;
            return Err(ApiError(StatusCode::BAD_GATEWAY, "provider_unavailable"));
        }
    };
    transport::check_response(state, integration, &response).await?;
    let lifetime = transport::cache_seconds(&integration.options, response.headers());
    let result = async {
        let value = integrations::response_json(response).await?;
        decode::page(&integration.kind, input, value)
    }
    .await;
    let page = match result {
        Ok(page) => page,
        Err(_) => {
            transport::failure(state, integration, None).await?;
            return Err(ApiError(
                StatusCode::BAD_GATEWAY,
                "invalid_provider_response",
            ));
        }
    };
    transport::success(state, integration).await?;
    sqlx::query("DELETE FROM provider_search_cache WHERE expires_at<=now()")
        .execute(&state.db)
        .await?;
    let mut tx = state.db.begin().await?;
    integration.verify_configuration(&mut tx).await?;
    if lifetime > 0 {
        sqlx::query("INSERT INTO provider_search_cache(integration_id,query_hash,results,expires_at,configuration_signature) VALUES($1,$2,$3,now()+$4*interval '1 second',$5) ON CONFLICT(integration_id,query_hash) DO UPDATE SET results=excluded.results,expires_at=excluded.expires_at,configuration_signature=excluded.configuration_signature")
            .bind(integration.id).bind(hash).bind(json!(page)).bind(lifetime as f64).bind(&signature).execute(&mut *tx).await?;
    }
    tx.commit().await?;
    Ok(page)
}
