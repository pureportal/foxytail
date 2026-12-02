use super::models::ProviderRequestInput;
use crate::requests::scope::ExpectedEpisode;
use crate::{
    AppState,
    error::{ApiError, ApiResult},
    integrations::{self, Integration},
    metadata::{providers::Patch, transport},
    requests::scope::RequestScope,
};
use axum::http::StatusCode;
use serde_json::{Value, json};

pub(super) fn season(value: &Value, number: u32) -> anyhow::Result<Vec<ExpectedEpisode>> {
    anyhow::ensure!(
        value["season_number"].as_u64() == Some(number as u64),
        "Season identity mismatch"
    );
    let episodes = value["episodes"]
        .as_array()
        .ok_or_else(|| anyhow::anyhow!("Missing season episodes"))?;
    anyhow::ensure!(episodes.len() <= 1000, "Invalid episode count");
    let mut result = Vec::new();
    let mut numbers = std::collections::HashSet::new();
    for episode in episodes {
        let episode_number = episode["episode_number"]
            .as_u64()
            .filter(|n| (1..=10000).contains(n))
            .ok_or_else(|| anyhow::anyhow!("Invalid episode number"))?
            as u32;
        let id = episode["id"]
            .as_u64()
            .filter(|n| *n > 0 && *n <= i32::MAX as u64)
            .ok_or_else(|| anyhow::anyhow!("Invalid episode identity"))?
            .to_string();
        anyhow::ensure!(
            episode["season_number"].as_u64() == Some(number as u64)
                && numbers.insert(episode_number),
            "Invalid episode season"
        );
        let title = episode["name"]
            .as_str()
            .filter(|name| {
                !name.is_empty() && name.len() <= 300 && !name.chars().any(char::is_control)
            })
            .map(str::to_owned);
        let air_date = episode["air_date"]
            .as_str()
            .filter(|s| !s.is_empty())
            .map(|s| chrono::NaiveDate::parse_from_str(s, "%Y-%m-%d"))
            .transpose()?;
        result.push(ExpectedEpisode {
            season: number,
            episode: episode_number,
            provider_id: Some(id),
            title,
            air_date,
        });
    }
    result.sort_by_key(|episode| episode.episode);
    Ok(result)
}

async fn tmdb_season(
    state: &AppState,
    integration: &Integration,
    input: &ProviderRequestInput,
    number: u32,
) -> ApiResult<Vec<ExpectedEpisode>> {
    let entity = format!("tv/{}/season", input.reference.id);
    let signature = integration.configuration_signature();
    if integration.options["cache_ttl_seconds"]
        .as_u64()
        .is_some_and(|n| n > 0)
    {
        let mut connection = state.db.acquire().await?;
        integration.verify_configuration(&mut connection).await?;
        let cached:Option<Value>=sqlx::query_scalar("SELECT scope FROM provider_scope_cache WHERE integration_id=$1 AND entity=$2 AND external_id=$3 AND locale=$4 AND configuration_signature=$5 AND expires_at>now()").bind(integration.id).bind(&entity).bind(number.to_string()).bind(&input.reference.locale).bind(&signature).fetch_optional(&mut *connection).await?;
        drop(connection);
        if let Some(value) = cached {
            return serde_json::from_value(value).map_err(|_| {
                ApiError(StatusCode::INTERNAL_SERVER_ERROR, "invalid_provider_cache")
            });
        }
    }
    transport::wait_for_slot(state, integration).await?;
    let (client, mut url) = integrations::client(&integration.base_url, false)
        .await
        .map_err(|_| ApiError(StatusCode::BAD_GATEWAY, "provider_unavailable"))?;
    url.set_path(&format!("/3/tv/{}/season/{number}", input.reference.id));
    let secret = crate::security::decrypt(&integration.encrypted_secret, &state.config.master_key)
        .map_err(|_| ApiError(StatusCode::INTERNAL_SERVER_ERROR, "decryption_failed"))?;
    let response = crate::metadata::adapters::authenticate_tmdb(client.get(url), &secret)?
        .query(&[("language", input.reference.locale.as_str())])
        .send()
        .await
        .map_err(|_| ApiError(StatusCode::BAD_GATEWAY, "provider_unavailable"))?;
    transport::check_response(state, integration, &response).await?;
    let lifetime = transport::cache_seconds(&integration.options, response.headers());
    let value = integrations::response_json(response)
        .await
        .map_err(|_| ApiError(StatusCode::BAD_GATEWAY, "invalid_provider_response"))?;
    let episodes = season(&value, number)
        .map_err(|_| ApiError(StatusCode::BAD_GATEWAY, "invalid_provider_response"))?;
    transport::success(state, integration).await?;
    let mut tx = state.db.begin().await?;
    integration.verify_configuration(&mut tx).await?;
    if lifetime > 0 {
        sqlx::query("INSERT INTO provider_scope_cache(integration_id,entity,external_id,locale,scope,expires_at,configuration_signature) VALUES($1,$2,$3,$4,$5,now()+$6*interval '1 second',$7) ON CONFLICT(integration_id,entity,external_id,locale) DO UPDATE SET scope=excluded.scope,expires_at=excluded.expires_at,configuration_signature=excluded.configuration_signature")
        .bind(integration.id).bind(entity).bind(number.to_string()).bind(&input.reference.locale).bind(json!(episodes)).bind(lifetime as f64).bind(&signature).execute(&mut *tx).await?;
    }
    tx.commit().await?;
    Ok(episodes)
}

pub(crate) async fn resolve(
    state: &AppState,
    integration: &Integration,
    input: &ProviderRequestInput,
    source: &Patch,
) -> ApiResult<Vec<ExpectedEpisode>> {
    input
        .scope
        .validate(&input.kind)
        .map_err(|_| ApiError(StatusCode::BAD_REQUEST, "invalid_request_scope"))?;
    match (&*integration.kind, &input.scope) {
        ("tmdb", RequestScope::Season { season }) => {
            let episodes = tmdb_season(state, integration, input, *season).await?;
            if episodes.is_empty() {
                return Err(ApiError(
                    StatusCode::BAD_REQUEST,
                    "provider_episode_unavailable",
                ));
            }
            Ok(episodes)
        }
        ("tmdb", RequestScope::Episode { season, episode }) => {
            let episodes = tmdb_season(state, integration, input, *season).await?;
            let requested = episodes
                .into_iter()
                .filter(|e| e.episode == *episode)
                .collect::<Vec<_>>();
            if requested.is_empty() {
                return Err(ApiError(
                    StatusCode::BAD_REQUEST,
                    "provider_episode_unavailable",
                ));
            }
            Ok(requested)
        }
        ("tmdb", RequestScope::Title) if matches!(input.kind.as_str(), "series" | "anime") => {
            let seasons = source.fields["seasons"].as_array().ok_or(ApiError(
                StatusCode::BAD_GATEWAY,
                "provider_scope_unavailable",
            ))?;
            if seasons.is_empty() || seasons.len() > 100 {
                return Err(ApiError(
                    StatusCode::BAD_GATEWAY,
                    "provider_scope_unavailable",
                ));
            }
            let mut episodes = Vec::new();
            for season in seasons {
                let number = season["number"]
                    .as_u64()
                    .filter(|n| *n <= 1000)
                    .ok_or(ApiError(
                        StatusCode::BAD_GATEWAY,
                        "invalid_provider_response",
                    ))?;
                if number == 0 {
                    continue;
                }
                episodes.extend(tmdb_season(state, integration, input, number as u32).await?);
                if episodes.len() > 10000 {
                    return Err(ApiError(
                        StatusCode::BAD_GATEWAY,
                        "provider_scope_unavailable",
                    ));
                }
            }
            if episodes.is_empty() {
                return Err(ApiError(
                    StatusCode::BAD_REQUEST,
                    "provider_episode_unavailable",
                ));
            }
            Ok(episodes)
        }
        ("anilist", RequestScope::Title | RequestScope::AbsoluteEpisode { .. })
            if input.kind == "anime" =>
        {
            let count = source.fields["episode_count"]
                .as_u64()
                .filter(|n| (1..=10000).contains(n))
                .ok_or(ApiError(
                    StatusCode::BAD_GATEWAY,
                    "provider_scope_unavailable",
                ))?;
            let numbers = match input.scope {
                RequestScope::AbsoluteEpisode { episode } if episode as u64 <= count => {
                    vec![episode]
                }
                RequestScope::Title => (1..=count as u32).collect(),
                _ => {
                    return Err(ApiError(
                        StatusCode::BAD_REQUEST,
                        "provider_episode_unavailable",
                    ));
                }
            };
            Ok(numbers
                .into_iter()
                .map(|episode| ExpectedEpisode {
                    season: 0,
                    episode,
                    provider_id: None,
                    title: None,
                    air_date: None,
                })
                .collect())
        }
        (_, RequestScope::Title) => Ok(Vec::new()),
        _ => Err(ApiError(
            StatusCode::BAD_REQUEST,
            "provider_scope_unavailable",
        )),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn announced_seasons_have_no_episodes_yet() {
        assert!(
            season(&json!({"season_number":5,"episodes":[]}), 5)
                .unwrap()
                .is_empty()
        );
        assert!(season(&json!({"season_number":4,"episodes":[]}), 5).is_err());
    }
}
