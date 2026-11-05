use super::selection::{Candidate, select};
use crate::{
    AppState,
    error::{ApiError, ApiResult},
    integrations::{self, Integration},
    metadata::{adapters, discover, ratings, transport},
};
use axum::http::StatusCode;
use serde_json::Value;

fn year(value: &Value) -> Option<i32> {
    value.as_str()?.get(..4)?.parse().ok()
}

pub(super) async fn tmdb_search(
    state: &AppState,
    integration: &Integration,
    entity: &str,
    title: &str,
    release_year: Option<i32>,
    imdb: Option<&str>,
) -> ApiResult<Option<String>> {
    if let Some(imdb) = imdb {
        let value = discover::tmdb_get(
            state,
            integration,
            &format!("/3/find/{imdb}"),
            &[("external_source", "imdb_id".into())],
        )
        .await?;
        let results = value[if entity == "movie" {
            "movie_results"
        } else {
            "tv_results"
        }]
        .as_array()
        .ok_or(ApiError(
            StatusCode::BAD_GATEWAY,
            "invalid_provider_response",
        ))?;
        return Ok((results.len() == 1 && results[0]["adult"] != true)
            .then(|| results[0]["id"].as_u64().map(|id| id.to_string()))
            .flatten());
    }
    let mut parameters = vec![
        ("query", title.to_owned()),
        ("include_adult", "false".into()),
        ("language", "en-US".into()),
    ];
    if let Some(year) = release_year {
        parameters.push((
            if entity == "movie" {
                "primary_release_year"
            } else {
                "first_air_date_year"
            },
            year.to_string(),
        ));
    }
    let value = discover::tmdb_get(
        state,
        integration,
        &format!("/3/search/{entity}"),
        &parameters,
    )
    .await?;
    let results = value["results"].as_array().ok_or(ApiError(
        StatusCode::BAD_GATEWAY,
        "invalid_provider_response",
    ))?;
    let pages = value["total_pages"].as_u64().ok_or(ApiError(
        StatusCode::BAD_GATEWAY,
        "invalid_provider_response",
    ))?;
    if pages > 1 {
        return Ok(None);
    }
    let candidates: Vec<_> = results
        .iter()
        .filter(|result| result["adult"] != true)
        .filter_map(|result| {
            Some(Candidate {
                id: result["id"].as_u64()?.to_string(),
                title: result[if entity == "movie" { "title" } else { "name" }]
                    .as_str()?
                    .into(),
                original_title: result[if entity == "movie" {
                    "original_title"
                } else {
                    "original_name"
                }]
                .as_str()
                .unwrap_or_default()
                .into(),
                year: year(
                    &result[if entity == "movie" {
                        "release_date"
                    } else {
                        "first_air_date"
                    }],
                ),
            })
        })
        .collect();
    Ok(select(title, release_year, &candidates))
}

pub(super) async fn imdb_from_tmdb(
    state: &AppState,
    integration: &Integration,
    entity: &str,
    id: &str,
) -> ApiResult<Option<String>> {
    let value = match discover::tmdb_get(
        state,
        integration,
        &format!("/3/{entity}/{id}/external_ids"),
        &[],
    )
    .await
    {
        Ok(value) => value,
        Err(ApiError(_, "provider_entity_unavailable")) => return Ok(None),
        Err(error) => return Err(error),
    };
    Ok(value["imdb_id"]
        .as_str()
        .filter(|id| ratings::valid_imdb(id))
        .map(str::to_owned))
}

pub(super) async fn omdb_search(
    state: &AppState,
    integration: &Integration,
    entity: &str,
    title: &str,
    release_year: Option<i32>,
) -> ApiResult<Option<String>> {
    transport::wait_for_slot(state, integration).await?;
    let (client, url) = integrations::client(&integration.base_url, false)
        .await
        .map_err(|_| ApiError(StatusCode::BAD_GATEWAY, "provider_unavailable"))?;
    let provider = adapters::resolve("omdb").unwrap();
    let credential = adapters::credential(state, integration, provider)?;
    let mut request = provider.search(
        adapters::RequestContext {
            client: &client,
            url,
            credential: &credential,
            options: &integration.options,
        },
        adapters::SearchQuery {
            entity,
            query: title,
            locale: "en",
            page: 1,
        },
    )?;
    if let Some(year) = release_year {
        request = request.query(&[("y", year)]);
    }
    let response = request
        .send()
        .await
        .map_err(|_| ApiError(StatusCode::BAD_GATEWAY, "provider_unavailable"))?;
    transport::check_response(state, integration, &response).await?;
    let value = integrations::response_json(response)
        .await
        .map_err(|_| ApiError(StatusCode::BAD_GATEWAY, "invalid_provider_response"))?;
    if value["Response"] == "False" {
        return match value["Error"].as_str() {
            Some("Movie not found!" | "Series not found!") => Ok(None),
            Some("Request limit reached!") => Err(ApiError(
                StatusCode::TOO_MANY_REQUESTS,
                "provider_rate_limited",
            )),
            Some("Invalid API key!" | "No API key provided.") => Err(ApiError(
                StatusCode::BAD_GATEWAY,
                "provider_credentials_rejected",
            )),
            _ => Err(ApiError(StatusCode::BAD_GATEWAY, "provider_unavailable")),
        };
    }
    let results = value["Search"].as_array().ok_or(ApiError(
        StatusCode::BAD_GATEWAY,
        "invalid_provider_response",
    ))?;
    let total = value["totalResults"]
        .as_str()
        .and_then(|total| total.parse::<usize>().ok())
        .ok_or(ApiError(
            StatusCode::BAD_GATEWAY,
            "invalid_provider_response",
        ))?;
    if total > results.len() {
        return Ok(None);
    }
    let candidates: Vec<_> = results
        .iter()
        .filter(|result| result["Type"] == if entity == "movie" { "movie" } else { "series" })
        .filter_map(|result| {
            Some(Candidate {
                id: result["imdbID"]
                    .as_str()
                    .filter(|id| ratings::valid_imdb(id))?
                    .into(),
                title: result["Title"].as_str()?.into(),
                original_title: String::new(),
                year: year(&result["Year"]),
            })
        })
        .collect();
    transport::success(state, integration).await?;
    Ok(select(title, release_year, &candidates))
}
