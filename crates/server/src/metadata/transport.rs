use super::{
    adapters,
    providers::{ContentScope, Patch, Reference, adult, decode},
};
use crate::{
    AppState,
    error::{ApiError, ApiResult},
    integrations::{self, Integration},
    security,
};
use axum::http::StatusCode;
use reqwest::header::HeaderMap;
use serde_json::{Value, json};
use std::time::SystemTime;

fn retry_delay(headers: &HeaderMap) -> Option<u64> {
    let value = headers.get("retry-after")?.to_str().ok()?;
    let delay = value.parse::<u64>().ok().or_else(|| {
        httpdate::parse_http_date(value)
            .ok()?
            .duration_since(SystemTime::now())
            .ok()
            .map(|d| d.as_secs())
    })?;
    Some(delay.clamp(1, i64::MAX as u64 / 1000))
}

fn keys(integration: &Integration) -> ApiResult<(String, String, String)> {
    let url = url::Url::parse(&integration.base_url)
        .map_err(|_| ApiError(StatusCode::BAD_REQUEST, "invalid_integration_url"))?;
    let host = url
        .host_str()
        .ok_or(ApiError(StatusCode::BAD_REQUEST, "invalid_integration_url"))?;
    let key = format!(
        "foxytail:provider:{}",
        security::digest(&format!(
            "{}:{}",
            integration.kind,
            if integration.kind == "newznab" {
                url.origin().ascii_serialization()
            } else {
                host.to_owned()
            }
        ))
    );
    Ok((
        format!("{key}:gate"),
        format!("{key}:failures"),
        format!("{key}:cooldown"),
    ))
}

fn request_interval(integration: &Integration) -> u64 {
    match integration.kind.as_str() {
        "musicbrainz" => 1100,
        "tmdb" => 60,
        _ => 2100,
    }
}

pub async fn acquire(state: &AppState, integration: &Integration) -> ApiResult<()> {
    let (gate, _, cooldown) = keys(integration)?;
    let mut redis = state.redis.clone();
    let interval = request_interval(integration);
    let result: i32 = redis::Script::new("if redis.call('EXISTS',KEYS[2])==1 then return 2 end; if redis.call('SET',KEYS[1],'1','NX','PX',ARGV[1]) then return 0 end; return 1")
        .key(gate).key(cooldown).arg(interval).invoke_async(&mut redis).await
        .map_err(|_| ApiError(StatusCode::SERVICE_UNAVAILABLE, "rate_limit_unavailable"))?;
    match result {
        0 => Ok(()),
        1 => Err(ApiError(
            StatusCode::TOO_MANY_REQUESTS,
            "provider_rate_limited",
        )),
        _ => Err(ApiError(
            StatusCode::SERVICE_UNAVAILABLE,
            "provider_cooling_down",
        )),
    }
}

pub(crate) async fn wait_for_slot(state: &AppState, integration: &Integration) -> ApiResult<()> {
    wait_for_turn(
        state,
        integration,
        if integration.kind == "tmdb" { 40 } else { 3 },
    )
    .await
}

async fn wait_for_turn(
    state: &AppState,
    integration: &Integration,
    attempts: u32,
) -> ApiResult<()> {
    let interval = request_interval(integration);
    for attempt in 0..attempts {
        match acquire(state, integration).await {
            Ok(()) => return Ok(()),
            Err(error) if error.1 == "provider_rate_limited" && attempt < attempts - 1 => {
                tokio::time::sleep(std::time::Duration::from_millis(interval)).await
            }
            Err(error) => return Err(error),
        }
    }
    Err(ApiError(
        StatusCode::TOO_MANY_REQUESTS,
        "provider_rate_limited",
    ))
}

pub async fn failure(
    state: &AppState,
    integration: &Integration,
    delay: Option<u64>,
) -> ApiResult<()> {
    let (_, failures, cooldown) = keys(integration)?;
    let mut redis = state.redis.clone();
    redis::Script::new("local n=redis.call('INCR',KEYS[1]); redis.call('EXPIRE',KEYS[1],300); local delay=tonumber(ARGV[1]); if delay>0 or n>=3 then local duration=math.max(delay,30); if redis.call('TTL',KEYS[2])<duration then redis.call('SET',KEYS[2],'1','EX',duration) end end; return n")
        .key(failures).key(cooldown).arg(delay.unwrap_or(0)).invoke_async::<i64>(&mut redis).await
        .map_err(|_| ApiError(StatusCode::SERVICE_UNAVAILABLE, "rate_limit_unavailable"))?;
    Ok(())
}

pub async fn check_response(
    state: &AppState,
    integration: &Integration,
    response: &reqwest::Response,
) -> ApiResult<()> {
    if response.status().is_success() {
        let (gate, _, cooldown) = keys(integration)?;
        let mut redis = state.redis.clone();
        if let Some(limit) = response
            .headers()
            .get("x-ratelimit-limit")
            .and_then(|v| v.to_str().ok())
            .and_then(|v| v.parse::<u64>().ok())
            .filter(|v| *v > 0)
        {
            let spacing = (60000 / limit + 100).max(2100);
            redis::cmd("SET")
                .arg(gate)
                .arg("1")
                .arg("PX")
                .arg(spacing)
                .query_async::<String>(&mut redis)
                .await
                .map_err(|_| ApiError(StatusCode::SERVICE_UNAVAILABLE, "rate_limit_unavailable"))?;
        }
        if response
            .headers()
            .get("x-ratelimit-remaining")
            .is_some_and(|v| v == "0")
        {
            let delay = retry_delay(response.headers())
                .or_else(|| {
                    response
                        .headers()
                        .get("x-ratelimit-reset")?
                        .to_str()
                        .ok()?
                        .parse::<u64>()
                        .ok()?
                        .checked_sub(
                            SystemTime::now()
                                .duration_since(SystemTime::UNIX_EPOCH)
                                .ok()?
                                .as_secs(),
                        )
                })
                .unwrap_or(60)
                .clamp(1, i64::MAX as u64 / 1000);
            redis::Script::new("if redis.call('TTL',KEYS[1])<tonumber(ARGV[1]) then redis.call('SET',KEYS[1],'1','EX',ARGV[1]) end; return 1")
                .key(cooldown)
                .arg(delay)
                .invoke_async::<i64>(&mut redis)
                .await
                .map_err(|_| ApiError(StatusCode::SERVICE_UNAVAILABLE, "rate_limit_unavailable"))?;
        }
        return Ok(());
    }
    if response.status() != reqwest::StatusCode::NOT_FOUND {
        let delay = retry_delay(response.headers()).or_else(|| {
            (response.status() == reqwest::StatusCode::TOO_MANY_REQUESTS).then_some(30)
        });
        failure(state, integration, delay).await?;
    }
    Err(
        if response.status() == reqwest::StatusCode::TOO_MANY_REQUESTS {
            ApiError(StatusCode::TOO_MANY_REQUESTS, "provider_rate_limited")
        } else if response.status() == reqwest::StatusCode::NOT_FOUND {
            ApiError(StatusCode::NOT_FOUND, "provider_entity_unavailable")
        } else {
            ApiError(StatusCode::BAD_GATEWAY, "provider_unavailable")
        },
    )
}

pub async fn success(state: &AppState, integration: &Integration) -> ApiResult<()> {
    let (_, failures, _) = keys(integration)?;
    redis::cmd("DEL")
        .arg(failures)
        .query_async::<i64>(&mut state.redis.clone())
        .await
        .map_err(|_| ApiError(StatusCode::SERVICE_UNAVAILABLE, "rate_limit_unavailable"))?;
    Ok(())
}

pub(crate) fn cache_seconds(options: &Value, headers: &HeaderMap) -> u64 {
    let configured = options["cache_ttl_seconds"]
        .as_u64()
        .unwrap_or(0)
        .min(86400);
    let mut maximum_age = None;
    for header in headers.get_all("cache-control") {
        let Ok(directives) = header.to_str() else {
            return 0;
        };
        for directive in directives.split(',') {
            let (name, value) = directive.trim().split_once('=').unwrap_or((directive, ""));
            let name = name.trim();
            if name.eq_ignore_ascii_case("no-store") || name.eq_ignore_ascii_case("no-cache") {
                return 0;
            }
            if name.eq_ignore_ascii_case("max-age") {
                let Ok(seconds) = value.trim().trim_matches('"').parse::<u64>() else {
                    return 0;
                };
                maximum_age = Some(maximum_age.unwrap_or(seconds).min(seconds));
            }
        }
    }
    let age = match headers.get("age") {
        Some(value) => match value
            .to_str()
            .ok()
            .and_then(|value| value.parse::<u64>().ok())
        {
            Some(seconds) => seconds,
            None => return 0,
        },
        None => 0,
    };
    maximum_age.map_or(configured, |seconds| {
        configured.min(seconds.saturating_sub(age))
    })
}

pub async fn fetch(
    state: &AppState,
    integration: &Integration,
    reference: &Reference,
    scope: ContentScope,
) -> ApiResult<Patch> {
    reference
        .validate(&integration.kind)
        .map_err(|_| ApiError(StatusCode::BAD_REQUEST, "invalid_provider_reference"))?;
    let signature = integration.configuration_signature();
    if integration.options["cache_ttl_seconds"]
        .as_u64()
        .is_some_and(|seconds| seconds > 0)
    {
        let mut connection = state.db.acquire().await?;
        integration.verify_configuration(&mut connection).await?;
        let cached: Option<Value> = sqlx::query_scalar("SELECT patch FROM provider_cache WHERE integration_id=$1 AND entity=$2 AND external_id=$3 AND locale=$4 AND configuration_signature=$5 AND expires_at>now()")
            .bind(integration.id).bind(&reference.entity).bind(&reference.id).bind(&reference.locale).bind(&signature).fetch_optional(&mut *connection).await?;
        drop(connection);
        if let Some(cached) = cached {
            let patch: Patch = serde_json::from_value(cached).map_err(|_| {
                ApiError(StatusCode::INTERNAL_SERVER_ERROR, "invalid_provider_cache")
            })?;
            if patch.provider != integration.kind || patch.reference != *reference {
                return Err(ApiError(
                    StatusCode::INTERNAL_SERVER_ERROR,
                    "invalid_provider_cache",
                ));
            }
            return Ok(patch);
        }
    }
    acquire(state, integration).await?;
    let (client, url) = integrations::client(&integration.base_url, false)
        .await
        .map_err(|_| ApiError(StatusCode::BAD_GATEWAY, "provider_unavailable"))?;
    let provider = adapters::resolve(&integration.kind).ok_or(ApiError(
        StatusCode::BAD_REQUEST,
        "provider_fetch_unsupported",
    ))?;
    let credential = adapters::credential(state, integration, provider)?;
    let request = provider.fetch(
        adapters::RequestContext {
            client: &client,
            url,
            credential: &credential,
            options: &integration.options,
        },
        reference,
    )?;
    let response = match request.send().await {
        Ok(response) => response,
        Err(_) => {
            failure(state, integration, None).await?;
            return Err(ApiError(StatusCode::BAD_GATEWAY, "provider_unavailable"));
        }
    };
    check_response(state, integration, &response).await?;
    let lifetime = cache_seconds(&integration.options, response.headers());
    let response = match integrations::response_json(response).await {
        Ok(value) => value,
        Err(_) => {
            failure(state, integration, None).await?;
            return Err(ApiError(
                StatusCode::BAD_GATEWAY,
                "invalid_provider_response",
            ));
        }
    };
    let adult = adult(&integration.kind, &response);
    let patch = match decode(&integration.kind, reference, response, scope) {
        Ok(patch) => patch,
        Err(_) => {
            failure(state, integration, None).await?;
            return Err(ApiError(
                StatusCode::BAD_GATEWAY,
                "invalid_provider_response",
            ));
        }
    };
    success(state, integration).await?;
    sqlx::query("DELETE FROM provider_cache WHERE expires_at<=now()")
        .execute(&state.db)
        .await?;
    let mut tx = state.db.begin().await?;
    integration.verify_configuration(&mut tx).await?;
    if lifetime > 0 && !adult {
        sqlx::query("INSERT INTO provider_cache(integration_id,entity,external_id,locale,patch,expires_at,configuration_signature) VALUES($1,$2,$3,$4,$5,now()+$6*interval '1 second',$7) ON CONFLICT(integration_id,entity,external_id,locale) DO UPDATE SET patch=excluded.patch,expires_at=excluded.expires_at,configuration_signature=excluded.configuration_signature")
            .bind(integration.id).bind(&reference.entity).bind(&reference.id).bind(&reference.locale).bind(json!(patch)).bind(lifetime as f64).bind(&signature).execute(&mut *tx).await?;
    }
    tx.commit().await?;
    Ok(patch)
}

const FEED_ATTEMPTS: u32 = 15;

pub(crate) async fn fetch_queued(
    state: &AppState,
    integration: &Integration,
    reference: &Reference,
) -> ApiResult<Patch> {
    let interval = std::time::Duration::from_millis(request_interval(integration));
    for _ in 1..FEED_ATTEMPTS {
        match fetch(state, integration, reference, ContentScope::General).await {
            Err(error) if error.1 == "provider_rate_limited" => tokio::time::sleep(interval).await,
            result => return result,
        }
    }
    fetch(state, integration, reference, ContentScope::General).await
}

pub(crate) struct Feed<'a> {
    pub namespace: &'static str,
    pub origin: Option<&'a str>,
    pub path: &'a str,
    pub parameters: Vec<(&'static str, String)>,
    pub body: Option<Value>,
}

pub(crate) async fn feed(
    state: &AppState,
    integration: &Integration,
    feed: Feed<'_>,
    lifetime_seconds: f64,
) -> ApiResult<Value> {
    let hash = security::digest(
        &json!([
            feed.namespace,
            feed.origin,
            feed.path,
            feed.parameters,
            feed.body
        ])
        .to_string(),
    );
    let signature = integration.configuration_signature();
    let cached: Option<Value> = sqlx::query_scalar("SELECT results FROM provider_search_cache WHERE integration_id=$1 AND query_hash=$2 AND configuration_signature=$3 AND expires_at>now()")
        .bind(integration.id).bind(&hash).bind(&signature).fetch_optional(&state.db).await?;
    if let Some(cached) = cached {
        return Ok(cached);
    }
    wait_for_turn(state, integration, FEED_ATTEMPTS).await?;
    let (client, mut url) =
        integrations::client(feed.origin.unwrap_or(&integration.base_url), false)
            .await
            .map_err(|_| ApiError(StatusCode::BAD_GATEWAY, "provider_unavailable"))?;
    let mut builder = match feed.body {
        Some(body) => client.post(url).json(&body),
        None => {
            url.set_path(feed.path);
            client.get(url).query(&feed.parameters)
        }
    };
    if integration.kind == "musicbrainz" {
        builder = builder.header(
            "User-Agent",
            super::providers::user_agent(&integration.options)
                .map_err(|_| ApiError(StatusCode::BAD_REQUEST, "provider_contact_required"))?,
        );
    }
    let response = match builder.send().await {
        Ok(response) => response,
        Err(_) => {
            failure(state, integration, None).await?;
            return Err(ApiError(StatusCode::BAD_GATEWAY, "provider_unavailable"));
        }
    };
    check_response(state, integration, &response).await?;
    let value = integrations::response_json(response)
        .await
        .map_err(|_| ApiError(StatusCode::BAD_GATEWAY, "invalid_provider_response"))?;
    success(state, integration).await?;
    sqlx::query("INSERT INTO provider_search_cache(integration_id,query_hash,results,expires_at,configuration_signature) VALUES($1,$2,$3,now()+$4*interval '1 second',$5) ON CONFLICT(integration_id,query_hash) DO UPDATE SET results=excluded.results,expires_at=excluded.expires_at,configuration_signature=excluded.configuration_signature")
        .bind(integration.id).bind(hash).bind(&value).bind(lifetime_seconds).bind(&signature).execute(&state.db).await?;
    Ok(value)
}

pub async fn health(state: &AppState, integration: &Integration) -> ApiResult<()> {
    acquire(state, integration).await?;
    let (client, url) = integrations::client(&integration.base_url, false)
        .await
        .map_err(|_| ApiError(StatusCode::BAD_GATEWAY, "provider_unavailable"))?;
    let provider = adapters::resolve(&integration.kind).ok_or(ApiError(
        StatusCode::BAD_REQUEST,
        "provider_health_unsupported",
    ))?;
    let credential = adapters::credential(state, integration, provider)?;
    let request = provider.health(adapters::RequestContext {
        client: &client,
        url,
        credential: &credential,
        options: &integration.options,
    })?;
    let response = match request.send().await {
        Ok(response) => response,
        Err(_) => {
            failure(state, integration, None).await?;
            return Err(ApiError(StatusCode::BAD_GATEWAY, "provider_unavailable"));
        }
    };
    check_response(state, integration, &response).await?;
    let value = integrations::response_json(response)
        .await
        .map_err(|_| ApiError(StatusCode::BAD_GATEWAY, "invalid_provider_response"))?;
    if !provider.healthy_response(&value) {
        failure(state, integration, None).await?;
        return Err(ApiError(
            StatusCode::BAD_GATEWAY,
            "invalid_provider_response",
        ));
    }
    success(state, integration).await?;
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::time::Duration;
    #[test]
    fn cache_controls_and_retry_after_are_bounded() {
        let mut headers = HeaderMap::new();
        headers.insert("retry-after", "45".parse().unwrap());
        assert_eq!(retry_delay(&headers), Some(45));
        headers.insert(
            "retry-after",
            httpdate::fmt_http_date(SystemTime::now() + Duration::from_secs(120))
                .parse()
                .unwrap(),
        );
        assert!((118..=120).contains(&retry_delay(&headers).unwrap()));
        headers.insert("cache-control", "max-age=60, private".parse().unwrap());
        assert_eq!(
            cache_seconds(&json!({"cache_ttl_seconds":3600}), &headers),
            60
        );
        headers.insert("cache-control", "no-store".parse().unwrap());
        assert_eq!(
            cache_seconds(&json!({"cache_ttl_seconds":3600}), &headers),
            0
        );
        assert_eq!(cache_seconds(&json!({}), &HeaderMap::new()), 0);
    }

    #[test]
    fn cache_lifetime_respects_all_headers_directive_forms_and_response_age() {
        let options = json!({"cache_ttl_seconds":3600});
        let mut headers = HeaderMap::new();
        headers.append("cache-control", "public, max-age=600".parse().unwrap());
        headers.append("cache-control", "MAX-AGE = \"120\"".parse().unwrap());
        headers.insert("age", "30".parse().unwrap());
        assert_eq!(cache_seconds(&options, &headers), 90);
        headers.insert("age", "150".parse().unwrap());
        assert_eq!(cache_seconds(&options, &headers), 0);
        headers.remove("age");
        headers.append(
            "cache-control",
            "No-Cache=\"Content-Type\"".parse().unwrap(),
        );
        assert_eq!(cache_seconds(&options, &headers), 0);
        headers.insert("cache-control", "public, max-age=600".parse().unwrap());
        headers.append("cache-control", "NO-STORE".parse().unwrap());
        assert_eq!(cache_seconds(&options, &headers), 0);
        headers.insert("cache-control", "max-age=invalid".parse().unwrap());
        assert_eq!(cache_seconds(&options, &headers), 0);
        assert_eq!(
            cache_seconds(&json!({"cache_ttl_seconds":u64::MAX}), &HeaderMap::new()),
            86400
        );
    }
}
