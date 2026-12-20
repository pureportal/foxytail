use super::{
    models::{FranchiseDetail, FranchisePart, FranchiseQuery, FranchiseSummary},
    resolve,
};
use crate::{
    AppState, auth,
    error::{ApiError, ApiResult},
    metadata::discover::DiscoverRequest,
    movies::models::Movie,
    television::models::TelevisionSeries,
};
use axum::{
    Json,
    extract::{Path, Query, State},
    http::{HeaderMap, StatusCode},
};
use pureportal_api::cursor::Page;
use serde_json::Value;
use std::collections::HashMap;
use uuid::Uuid;

async fn title_key(
    state: &AppState,
    identity: &auth::Identity,
    input: &FranchiseQuery,
) -> ApiResult<Option<String>> {
    let value = match (input.movie_id, input.series_id) {
        (None, None) => return Ok(None),
        (Some(id), None) => crate::movies::catalog::authorize(state, identity, id).await?,
        (None, Some(id)) => crate::television::catalog::authorize(state, identity, id).await?,
        (Some(_), Some(_)) => {
            return Err(ApiError(StatusCode::BAD_REQUEST, "invalid_franchise_query"));
        }
    };
    let entity = if input.movie_id.is_some() {
        "movie"
    } else {
        "tv"
    };
    Ok(Some(
        value["external_ids"][format!("tmdb:{entity}")]["id"]
            .as_str()
            .map_or_else(String::new, |id| format!("{entity}:{id}")),
    ))
}

fn words(text: &str) -> Vec<String> {
    text.to_lowercase()
        .split(|character: char| !character.is_alphanumeric())
        .filter(|word| !word.is_empty())
        .map(str::to_owned)
        .collect()
}

fn matches(query: &[String], text: &str) -> bool {
    let words = words(text);
    query
        .iter()
        .all(|wanted| words.iter().any(|word| word.starts_with(wanted.as_str())))
}

fn sort(summaries: &mut [FranchiseSummary]) {
    summaries.sort_by(|left, right| {
        let progress = |summary: &FranchiseSummary| {
            !(summary.started && summary.watched_count < summary.part_count)
        };
        progress(left)
            .cmp(&progress(right))
            .then(right.owned_count.cmp(&left.owned_count))
            .then_with(|| left.name.to_lowercase().cmp(&right.name.to_lowercase()))
    });
}

#[utoipa::path(
    get,
    path = "/franchises",
    operation_id = "list_franchises",
    tag = "franchises",
    summary = "List franchises",
    description = "Lists movie and series franchises the library has titles of, such as a film series.",
    params(FranchiseQuery, crate::api::Pagination),
    responses((status = 200, description = "OK", body = Page<FranchiseSummary>)),
    extensions(("x-pureportal" = json!({"mcp": "catalog", "area": "library", "synonyms": ["film series", "universe", "saga"]})))
)]
pub async fn list(
    State(state): State<AppState>,
    headers: HeaderMap,
    Query(input): Query<FranchiseQuery>,
    Query(page): Query<crate::api::Pagination>,
) -> ApiResult<Json<Page<FranchiseSummary>>> {
    let identity = auth::authenticate(&state, &headers).await?;
    if input.query.chars().count() > 200 || input.query.chars().any(char::is_control) {
        return Err(ApiError(StatusCode::BAD_REQUEST, "invalid_franchise_query"));
    }
    let query = words(&input.query);
    let key = title_key(&state, &identity, &input).await?;
    let resolve::Catalog { titles, franchises } = resolve::load(&state, &identity).await?;
    let part_matches = |parts: &[String]| {
        parts.iter().any(|part| {
            titles
                .get(part)
                .and_then(|title| title.title.as_deref())
                .is_some_and(|title| matches(&query, title))
        })
    };
    let mut summaries: Vec<FranchiseSummary> = franchises
        .into_iter()
        .filter(|franchise| key.as_ref().is_none_or(|key| franchise.parts.contains(key)))
        .filter(|franchise| {
            query.is_empty()
                || matches(&query, &franchise.summary.name)
                || part_matches(&franchise.parts)
        })
        .map(|franchise| franchise.summary)
        .collect();
    sort(&mut summaries);
    if !query.is_empty() {
        summaries.sort_by_key(|summary| !matches(&query, &summary.name));
    }
    Ok(Json(
        page.apply(summaries, |franchise| franchise.id.clone())?,
    ))
}

async fn owned_values(
    state: &AppState,
    identity: &auth::Identity,
    keys: &[String],
) -> ApiResult<HashMap<String, (String, Value)>> {
    let sql = format!(
        "SELECT DISTINCT ON (key) key,kind,value FROM (
            SELECT 'movie:'||(w.external_ids->'tmdb:movie'->>'id') AS key,'movie' AS kind,{movie} AS value FROM movie_works w JOIN libraries l ON l.id=w.library_id WHERE {access} AND {movie_age} AND {present} AND 'movie:'||(w.external_ids->'tmdb:movie'->>'id')=ANY($4)
            UNION ALL
            SELECT 'tv:'||(s.external_ids->'tmdb:tv'->>'id'),'tv',{series} FROM tv_series s JOIN libraries l ON l.id=s.library_id WHERE {series_filter} AND 'tv:'||(s.external_ids->'tmdb:tv'->>'id')=ANY($4)
        ) t ORDER BY key,(value->>'available_count')::bigint DESC,value->>'id'",
        movie = crate::movies::catalog::movie_value(),
        access = crate::catalog::ACCESS,
        movie_age = crate::catalog::MOVIE_AGE_ALLOWED,
        present = crate::movies::catalog::PRESENT,
        series = crate::television::catalog::series_value(),
        series_filter = crate::television::catalog::series_filter(),
    );
    let rows: Vec<(String, String, Value)> = sqlx::query_as(sqlx::AssertSqlSafe(sql))
        .bind(identity.age_limit)
        .bind(identity.profile_id)
        .bind(identity.unlocked)
        .bind(keys)
        .fetch_all(&state.db)
        .await?;
    Ok(rows
        .into_iter()
        .map(|(key, kind, value)| (key, (kind, value)))
        .collect())
}

async fn requests(
    state: &AppState,
    keys: &[String],
) -> ApiResult<HashMap<String, DiscoverRequest>> {
    let rows: Vec<(String, Uuid, String)> = sqlx::query_as(
        "SELECT DISTINCT ON (key) key,id,status FROM (SELECT CASE provider WHEN 'tmdb:movie' THEN 'movie:' ELSE 'tv:' END||external_id AS key,id,status,created_at FROM requests WHERE provider IN ('tmdb:movie','tmdb:tv') AND NOT protected AND resolution IS NULL AND NOT upgrade AND status NOT IN ('cancelled','rejected')) r WHERE key=ANY($1) ORDER BY key,created_at DESC",
    )
    .bind(keys)
    .fetch_all(&state.db)
    .await?;
    Ok(rows
        .into_iter()
        .map(|(key, id, status)| {
            (
                key,
                DiscoverRequest {
                    id,
                    status,
                    languages: Vec::new(),
                },
            )
        })
        .collect())
}

fn decode<T: serde::de::DeserializeOwned>(value: Value) -> ApiResult<T> {
    serde_json::from_value(value).map_err(|_| {
        ApiError(
            StatusCode::INTERNAL_SERVER_ERROR,
            "response_contract_failure",
        )
    })
}

#[utoipa::path(
    get,
    path = "/franchises/{id}",
    operation_id = "get_franchise",
    tag = "franchises",
    summary = "Get a franchise",
    description = "Returns a franchise with all its titles, which of them the library has and which are missing.",
    params(("id" = String, Path, max_length = 100)),
    responses((status = 200, description = "OK", body = FranchiseDetail)),
    extensions(("x-pureportal" = json!({"mcp": "catalog", "area": "library", "synonyms": ["film series", "saga", "missing parts"]})))
)]
pub async fn detail(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(id): Path<String>,
) -> ApiResult<Json<FranchiseDetail>> {
    let identity = auth::authenticate(&state, &headers).await?;
    let mut catalog = resolve::load(&state, &identity).await?;
    let position = catalog
        .franchises
        .iter()
        .position(|franchise| franchise.summary.id == id)
        .ok_or(ApiError(StatusCode::NOT_FOUND, "unavailable"))?;
    let franchise = catalog.franchises.swap_remove(position);
    let mut values = owned_values(&state, &identity, &franchise.parts).await?;
    let mut requests = requests(&state, &franchise.parts).await?;
    let integration: Option<Uuid> = sqlx::query_scalar(
        "SELECT id FROM integrations WHERE kind='tmdb' AND enabled ORDER BY name,id LIMIT 1",
    )
    .fetch_optional(&state.db)
    .await?;
    let auto_request =
        crate::auto_requests::franchises::status(&mut *state.db.acquire().await?, &id).await?;
    let mut parts = Vec::with_capacity(franchise.parts.len());
    for key in &franchise.parts {
        let Some((entity, provider_id)) = super::curated::split_key(key) else {
            continue;
        };
        let provider = catalog.titles.remove(key);
        let (movie, series) = match values.remove(key) {
            Some((kind, value)) if kind == "movie" => (Some(decode::<Movie>(value)?), None),
            Some((_, value)) => (None, Some(decode::<TelevisionSeries>(value)?)),
            None => (None, None),
        };
        let Some(title) = provider
            .as_ref()
            .and_then(|provider| provider.title.clone())
            .or_else(|| movie.as_ref().map(|movie| movie.title.clone()))
            .or_else(|| series.as_ref().map(|series| series.title.clone()))
        else {
            continue;
        };
        let owned = movie.is_some() || series.is_some();
        parts.push(FranchisePart {
            key: key.clone(),
            entity: entity.to_owned(),
            provider_id: provider_id.to_owned(),
            title,
            release_date: provider
                .as_ref()
                .and_then(|provider| provider.release_date)
                .map(|date| date.to_string()),
            overview: provider
                .as_ref()
                .and_then(|provider| provider.overview.clone()),
            poster: provider
                .as_ref()
                .and_then(|provider| provider.poster.clone()),
            backdrop: provider.and_then(|provider| provider.backdrop),
            movie,
            series,
            request: if owned { None } else { requests.remove(key) },
        });
    }
    Ok(Json(FranchiseDetail {
        franchise: franchise.summary,
        overview: franchise.overview,
        integration_id: integration,
        parts,
        orders: franchise.orders,
        related: franchise.related,
        auto_request,
    }))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn franchise_search_matches_word_prefixes_in_any_order() {
        let query = words("  star WA ");
        assert!(matches(&query, "Star Wars Collection"));
        assert!(matches(
            &words("wars star"),
            "Star Wars: The Empire Strikes Back"
        ));
        assert!(!matches(&query, "Stargate Collection"));
        assert!(matches(
            &words("empire strikes"),
            "Star Wars: The Empire Strikes Back"
        ));
        assert!(matches(&words(""), "Anything"));
    }
}
