use crate::{
    AppState,
    error::{ApiError, ApiResult},
};
use axum::http::StatusCode;
use serde::{Serialize, de::DeserializeOwned};

pub(super) const MINUTE: u64 = 60;
pub(super) const HOUR: u64 = 60 * MINUTE;

fn unavailable(_: redis::RedisError) -> ApiError {
    ApiError(StatusCode::SERVICE_UNAVAILABLE, "youtube_cache_unavailable")
}

pub(super) fn key(state: &AppState, name: &str) -> String {
    format!("foxytail:{}:youtube:{name}", state.config.schema)
}

pub(super) async fn get<T: DeserializeOwned>(state: &AppState, key: &str) -> ApiResult<Option<T>> {
    let mut redis = state.redis.clone();
    let cached: Option<String> = redis::cmd("GET")
        .arg(key)
        .query_async(&mut redis)
        .await
        .map_err(unavailable)?;
    Ok(cached.and_then(|value| serde_json::from_str(&value).ok()))
}

pub(super) async fn many<T: DeserializeOwned>(
    state: &AppState,
    keys: &[String],
) -> ApiResult<Vec<Option<T>>> {
    if keys.is_empty() {
        return Ok(Vec::new());
    }
    let mut redis = state.redis.clone();
    let cached: Vec<Option<String>> = redis::cmd("MGET")
        .arg(keys)
        .query_async(&mut redis)
        .await
        .map_err(unavailable)?;
    Ok(cached
        .into_iter()
        .map(|value| value.and_then(|value| serde_json::from_str(&value).ok()))
        .collect())
}

pub(super) async fn put<T: Serialize>(
    state: &AppState,
    key: &str,
    value: &T,
    seconds: u64,
) -> ApiResult<()> {
    let encoded = serde_json::to_string(value).map_err(|_| {
        ApiError(
            StatusCode::INTERNAL_SERVER_ERROR,
            "youtube_cache_unavailable",
        )
    })?;
    let mut redis = state.redis.clone();
    redis::cmd("SET")
        .arg(key)
        .arg(encoded)
        .arg("EX")
        .arg(seconds)
        .query_async::<()>(&mut redis)
        .await
        .map_err(unavailable)
}

pub(super) async fn forget(state: &AppState, keys: &[String]) -> ApiResult<()> {
    if keys.is_empty() {
        return Ok(());
    }
    let mut redis = state.redis.clone();
    redis::cmd("DEL")
        .arg(keys)
        .query_async::<()>(&mut redis)
        .await
        .map_err(unavailable)
}
