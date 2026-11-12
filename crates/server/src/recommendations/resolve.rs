use super::{
    models::{RecommendedKind, RecommendedTitle},
    prompt::{Pick, Viewer},
};
use crate::{
    AppState, catalog,
    error::ApiError,
    integrations::Integration,
    metadata::discover::{DiscoverItem, DiscoverRequest, images::valid_image_file, tmdb_get},
    movies, television,
};
use anyhow::Result;
use serde_json::Value;
use uuid::Uuid;

fn image(value: &Value) -> Option<String> {
    value
        .as_str()?
        .strip_prefix('/')
        .filter(|file| valid_image_file(file))
        .map(str::to_owned)
}

fn text(value: &Value, limit: usize) -> Option<String> {
    value
        .as_str()
        .map(str::trim)
        .filter(|text| !text.is_empty())
        .map(|text| {
            text.chars()
                .filter(|c| !c.is_control())
                .take(limit)
                .collect()
        })
}

async fn search(
    state: &AppState,
    integration: &Integration,
    pick: &Pick,
    language: &str,
) -> Result<Option<DiscoverItem>> {
    let (entity, path, year_field) = match pick.kind {
        RecommendedKind::Movie => ("movie", "/3/search/movie", "primary_release_year"),
        RecommendedKind::Series => ("tv", "/3/search/tv", "first_air_date_year"),
    };
    let mut parameters = vec![
        ("query", pick.title.clone()),
        ("include_adult", "false".to_owned()),
        ("language", language.to_owned()),
    ];
    if let Some(year) = pick.year {
        parameters.push((year_field, year.to_string()));
    }
    let value = match tmdb_get(state, integration, path, &parameters).await {
        Ok(value) => value,
        Err(ApiError(_, "provider_rate_limited" | "provider_cooling_down")) => return Ok(None),
        Err(error) => anyhow::bail!(error.1),
    };
    let Some(result) = value["results"]
        .as_array()
        .and_then(|results| results.iter().find(|result| result["adult"] != true))
    else {
        return Ok(None);
    };
    let Some(id) = result["id"].as_u64().filter(|id| *id > 0) else {
        return Ok(None);
    };
    let movie = entity == "movie";
    let title = text(&result[if movie { "title" } else { "name" }], 300)
        .unwrap_or_else(|| pick.title.clone());
    let release_date = text(
        &result[if movie {
            "release_date"
        } else {
            "first_air_date"
        }],
        10,
    )
    .filter(|date| chrono::NaiveDate::parse_from_str(date, "%Y-%m-%d").is_ok());
    let mut item = DiscoverItem::new(
        id.to_string(),
        entity,
        if movie { "movie" } else { "series" },
        title,
    );
    item.year = release_date
        .as_deref()
        .and_then(|date| date.get(..4))
        .and_then(|year| year.parse().ok());
    item.release_date = release_date;
    item.overview = text(&result["overview"], 2000);
    item.poster = image(&result["poster_path"]);
    item.backdrop = image(&result["backdrop_path"]);
    item.original_language = text(&result["original_language"], 16);
    item.rating = result["vote_average"]
        .as_f64()
        .filter(|rating| *rating > 0.0 && *rating <= 10.0)
        .map(|rating| rating as f32);
    item.votes = result["vote_count"]
        .as_u64()
        .and_then(|votes| u32::try_from(votes).ok())
        .unwrap_or(0);
    Ok(Some(item))
}

async fn owned(
    state: &AppState,
    viewer: Viewer,
    pick: &Pick,
    provider_id: Option<&str>,
) -> Result<Option<Value>> {
    let query = match pick.kind {
        RecommendedKind::Movie => sqlx::query_scalar(sqlx::AssertSqlSafe(format!(
            "SELECT {} FROM movie_works w JOIN libraries l ON l.id=w.library_id WHERE {} AND NOT l.protected AND {} AND ((lower(w.title)=lower($4) AND ($6::int IS NULL OR w.year IS NULL OR abs(w.year-$6)<=1)) OR w.external_ids->'tmdb:movie'->>'id'=$5) ORDER BY (w.external_ids->'tmdb:movie'->>'id'=$5) DESC NULLS LAST,w.id LIMIT 1",
            movies::catalog::movie_value(),
            catalog::ACCESS,
            movies::catalog::PRESENT
        ))),
        RecommendedKind::Series => sqlx::query_scalar(sqlx::AssertSqlSafe(format!(
            "SELECT {} FROM tv_series s JOIN libraries l ON l.id=s.library_id WHERE {} AND NOT l.protected AND (lower(s.title)=lower($4) OR s.external_ids->'tmdb:tv'->>'id'=$5) ORDER BY (s.external_ids->'tmdb:tv'->>'id'=$5) DESC NULLS LAST,s.id LIMIT 1",
            television::catalog::series_value(),
            television::catalog::series_filter()
        ))),
    };
    let query = query
        .bind(viewer.admin)
        .bind(viewer.profile)
        .bind(false)
        .bind(&pick.title)
        .bind(provider_id);
    let query = if pick.kind == RecommendedKind::Movie {
        query.bind(pick.year)
    } else {
        query
    };
    Ok(query.fetch_optional(&state.db).await?)
}

async fn request(state: &AppState, item: &DiscoverItem) -> Result<Option<DiscoverRequest>> {
    let row: Option<(Uuid, String)> = sqlx::query_as("SELECT id,status FROM requests WHERE provider=$1 AND external_id=$2 AND NOT protected AND status NOT IN ('cancelled','rejected') ORDER BY created_at DESC LIMIT 1")
        .bind(format!("tmdb:{}", item.entity))
        .bind(&item.id)
        .fetch_optional(&state.db)
        .await?;
    Ok(row.map(|(id, status)| DiscoverRequest {
        id,
        status,
        languages: Vec::new(),
    }))
}

pub(super) async fn title(
    state: &AppState,
    viewer: Viewer,
    integration: Option<&Integration>,
    language: &str,
    pick: Pick,
) -> Result<RecommendedTitle> {
    let found = match integration {
        Some(integration) => search(state, integration, &pick, language).await?,
        None => None,
    };
    let owned = owned(
        state,
        viewer,
        &pick,
        found.as_ref().map(|item| item.id.as_str()),
    )
    .await?;
    let (movie, series) = match (pick.kind, owned) {
        (RecommendedKind::Movie, Some(value)) => (Some(serde_json::from_value(value)?), None),
        (RecommendedKind::Series, Some(value)) => (None, Some(serde_json::from_value(value)?)),
        (_, None) => (None, None),
    };
    let discover = match found {
        Some(mut item) if movie.is_none() && series.is_none() => {
            item.request = request(state, &item).await?;
            Some(item)
        }
        _ => None,
    };
    Ok(RecommendedTitle {
        year: pick
            .year
            .or(discover.as_ref().and_then(|item| item.year.map(i32::from))),
        title: pick.title,
        kind: pick.kind,
        reason: pick.reason,
        movie,
        series,
        discover,
    })
}
