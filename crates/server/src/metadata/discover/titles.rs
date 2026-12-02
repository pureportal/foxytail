use super::{
    DetailsQuery, DiscoverDetails, DiscoverGenre, DiscoverItem, DiscoverPage, DiscoverQuery,
    DiscoverRequest, DiscoverSeason, DiscoverVersion, List, Sort, bad_request, tmdb_get,
    tmdb_integration,
};
use crate::{
    AppState, auth,
    error::{ApiError, ApiResult},
    integrations::Integration,
    security,
};
use axum::http::StatusCode;
use chrono::{Days, NaiveDate, Utc};
use futures_util::future::try_join_all;
use serde_json::{Value, json};
use std::collections::{BTreeMap, HashSet};
use uuid::Uuid;

const CACHE_SECONDS: f64 = 3600.0;
const ADULT_KEYWORDS: &str = "385955|155139|154986";
const HENTAI_KEYWORDS: &str = "198385|384581";
const ANIMATION_GENRE: u32 = 16;

fn entity(kind: &str) -> Option<&'static str> {
    match kind {
        "movie" | "anime_movie" | "adult" => Some("movie"),
        "series" | "anime" | "hentai" => Some("tv"),
        _ => None,
    }
}

fn restricted(kind: &str) -> bool {
    matches!(kind, "adult" | "hentai")
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
enum AdultTitles {
    Exclude,
    Include,
    Only,
}

struct Refinement {
    genres: Vec<u32>,
    language: Option<String>,
    sort: Option<Sort>,
}

fn refinement(input: &DiscoverQuery) -> Result<Refinement, &'static str> {
    let anime = matches!(input.kind.as_str(), "anime" | "anime_movie" | "hentai");
    let mut genres = Vec::new();
    if anime {
        genres.push(ANIMATION_GENRE);
    }
    if let Some(genre) = input
        .genre
        .as_deref()
        .map(|genre| genre.parse::<u32>().map_err(|_| "invalid_discover_genre"))
        .transpose()?
        .filter(|genre| !genres.contains(genre))
    {
        genres.push(genre);
    }
    let language = if anime {
        Some("ja".to_owned())
    } else {
        input.language()?.map(str::to_owned)
    };
    Ok(Refinement {
        genres,
        language,
        sort: input.sort()?,
    })
}

fn rating_votes(restricted: bool) -> u64 {
    if restricted { 5 } else { 300 }
}

fn refine_search(value: &mut Value, refinement: &Refinement, kind: &str) {
    let Some(results) = value["results"].as_array_mut() else {
        return;
    };
    results.retain(|result| {
        refinement.genres.iter().all(|genre| {
            result["genre_ids"]
                .as_array()
                .is_some_and(|ids| ids.iter().any(|id| id.as_u64() == Some(u64::from(*genre))))
        }) && refinement
            .language
            .as_deref()
            .is_none_or(|language| result["original_language"] == language)
    });
    let number = |result: &Value, field: &str| result[field].as_f64().unwrap_or(0.0);
    match refinement.sort {
        None => {}
        Some(Sort::Popular) => results.sort_by(|left, right| {
            number(right, "popularity").total_cmp(&number(left, "popularity"))
        }),
        Some(Sort::Rating) => {
            let minimum = rating_votes(restricted(kind)) as f64;
            let key = |result: &Value| {
                (
                    number(result, "vote_count") >= minimum,
                    number(result, "vote_average"),
                )
            };
            results.sort_by(|left, right| {
                let (left, right) = (key(left), key(right));
                right.0.cmp(&left.0).then(right.1.total_cmp(&left.1))
            });
        }
        Some(Sort::Newest) => {
            let date = if entity(kind) == Some("tv") {
                "first_air_date"
            } else {
                "release_date"
            };
            results.sort_by(|left, right| {
                right[date]
                    .as_str()
                    .unwrap_or_default()
                    .cmp(left[date].as_str().unwrap_or_default())
            });
        }
    }
}

struct Lookup {
    path: String,
    parameters: Vec<(&'static str, String)>,
}

fn lookup(
    input: &DiscoverQuery,
    refinement: &Refinement,
    today: NaiveDate,
) -> Result<Lookup, &'static str> {
    let entity = entity(&input.kind).ok_or("invalid_discover_kind")?;
    let movie = entity == "movie";
    let restricted = restricted(&input.kind);
    let mut parameters = vec![
        ("language", "en-US".to_owned()),
        ("include_adult", restricted.to_string()),
        ("page", input.page().min(500).to_string()),
    ];
    let year_parameter = if movie {
        "primary_release_year"
    } else {
        "first_air_date_year"
    };
    if let Some(query) = input.search()? {
        parameters.push(("query", query.to_owned()));
        if let Some(year) = input.year {
            parameters.push((year_parameter, year.to_string()));
        }
        return Ok(Lookup {
            path: format!("/3/search/{entity}"),
            parameters,
        });
    }
    let (date_from, date_to) = if movie {
        ("primary_release_date.gte", "primary_release_date.lte")
    } else {
        ("first_air_date.gte", "first_air_date.lte")
    };
    let list = input.list()?;
    let filtered = !refinement.genres.is_empty()
        || refinement.language.is_some()
        || refinement.sort.is_some()
        || input.year.is_some()
        || restricted;
    if !filtered {
        let path = match list {
            List::Trending => Some(format!("/3/trending/{entity}/week")),
            List::Popular => Some(format!("/3/{entity}/popular")),
            List::TopRated => Some(format!("/3/{entity}/top_rated")),
            List::New | List::Upcoming => None,
        };
        if let Some(path) = path {
            return Ok(Lookup { path, parameters });
        }
    }
    let sort = refinement.sort.unwrap_or(match list {
        List::New => Sort::Newest,
        List::TopRated => Sort::Rating,
        _ => Sort::Popular,
    });
    let (order, minimum_votes) = match sort {
        Sort::Popular => ("popularity.desc", 0),
        Sort::Rating => ("vote_average.desc", rating_votes(restricted)),
        Sort::Newest => (
            if movie {
                "primary_release_date.desc"
            } else {
                "first_air_date.desc"
            },
            if restricted { 0 } else { 10 },
        ),
    };
    parameters.push(("sort_by", order.to_owned()));
    if minimum_votes > 0 && list != List::Upcoming {
        parameters.push(("vote_count.gte", minimum_votes.to_string()));
    }
    if list == List::Upcoming {
        parameters.push((date_from, today.to_string()));
    } else {
        parameters.push((date_to, today.to_string()));
    }
    if list == List::Trending && !movie {
        parameters.push(("air_date.gte", (today - Days::new(7)).to_string()));
        parameters.push(("air_date.lte", today.to_string()));
    }
    if movie && list == List::New && !restricted {
        parameters.push(("with_release_type", "4|5".to_owned()));
        parameters.push(("region", "US".to_owned()));
    }
    if let Some(language) = &refinement.language {
        parameters.push(("with_original_language", language.clone()));
    }
    if !refinement.genres.is_empty() {
        parameters.push((
            "with_genres",
            refinement
                .genres
                .iter()
                .map(u32::to_string)
                .collect::<Vec<_>>()
                .join(","),
        ));
    }
    match input.kind.as_str() {
        "adult" => parameters.push(("with_keywords", ADULT_KEYWORDS.to_owned())),
        "hentai" => parameters.push(("with_keywords", HENTAI_KEYWORDS.to_owned())),
        _ => {}
    }
    if let Some(year) = input.year {
        parameters.push((year_parameter, year.to_string()));
    }
    Ok(Lookup {
        path: format!("/3/discover/{entity}"),
        parameters,
    })
}

fn localized(parameters: &[(&'static str, String)], locale: &str) -> Vec<(&'static str, String)> {
    parameters
        .iter()
        .map(|(name, value)| {
            let value = if *name == "language" {
                locale.to_owned()
            } else {
                value.clone()
            };
            (*name, value)
        })
        .collect()
}

fn merge_results(primary: &mut Value, translated: Vec<Value>) {
    if translated.is_empty() {
        return;
    }
    let total_pages = translated
        .iter()
        .chain(std::iter::once(&*primary))
        .filter_map(|value| value["total_pages"].as_u64())
        .max();
    let lists: Vec<Vec<Value>> = std::iter::once(primary["results"].take())
        .chain(
            translated
                .into_iter()
                .map(|mut value| value["results"].take()),
        )
        .map(|results| match results {
            Value::Array(results) => results,
            _ => Vec::new(),
        })
        .collect();
    let longest = lists.iter().map(Vec::len).max().unwrap_or(0);
    let mut seen = HashSet::new();
    let mut merged = Vec::new();
    for rank in 0..longest {
        for result in lists.iter().filter_map(|list| list.get(rank)) {
            if seen.insert(result["id"].as_u64()) {
                merged.push(result.clone());
            }
        }
    }
    primary["results"] = Value::Array(merged);
    if let Some(total_pages) = total_pages {
        primary["total_pages"] = total_pages.into();
    }
}

fn image_file(value: &Value) -> Option<String> {
    let name = value.as_str()?.strip_prefix('/')?;
    super::images::valid_image_file(name).then(|| name.to_owned())
}

fn decode_page(
    integration: Uuid,
    kind: &str,
    value: &Value,
    adult: AdultTitles,
) -> Result<DiscoverPage, &'static str> {
    const INVALID: &str = "invalid_provider_response";
    let results = value["results"].as_array().ok_or(INVALID)?;
    let entity = entity(kind).ok_or(INVALID)?;
    let tv = entity == "tv";
    let text = |value: &Value, limit: usize| {
        value
            .as_str()
            .map(str::trim)
            .filter(|text| !text.is_empty() && text.len() <= limit)
            .map(str::to_owned)
    };
    let mut items = Vec::with_capacity(results.len());
    for result in results {
        let flagged = result["adult"] == true;
        if match adult {
            AdultTitles::Exclude => flagged,
            AdultTitles::Include => false,
            AdultTitles::Only => !flagged,
        } {
            continue;
        }
        let Some(id) = result["id"]
            .as_u64()
            .filter(|id| *id > 0 && *id <= i32::MAX as u64)
        else {
            continue;
        };
        let Some(title) = text(&result[if tv { "name" } else { "title" }], 300) else {
            continue;
        };
        let release_date = text(
            &result[if tv { "first_air_date" } else { "release_date" }],
            10,
        );
        items.push(DiscoverItem {
            id: id.to_string(),
            entity: entity.to_owned(),
            kind: kind.to_owned(),
            original_title: text(
                &result[if tv {
                    "original_name"
                } else {
                    "original_title"
                }],
                300,
            )
            .filter(|original| *original != title),
            title,
            creators: Vec::new(),
            format: None,
            year: release_date
                .as_deref()
                .and_then(|date| date.split('-').next())
                .and_then(|year| year.parse().ok()),
            release_date,
            overview: text(&result["overview"], 16000),
            rating: result["vote_average"]
                .as_f64()
                .filter(|rating| *rating > 0.0 && *rating <= 10.0)
                .map(|rating| rating as f32),
            votes: result["vote_count"]
                .as_u64()
                .and_then(|votes| u32::try_from(votes).ok())
                .unwrap_or(0),
            poster: image_file(&result["poster_path"]),
            backdrop: image_file(&result["backdrop_path"]),
            genres: result["genre_ids"]
                .as_array()
                .map(|genres| {
                    genres
                        .iter()
                        .filter_map(|genre| {
                            genre.as_u64().and_then(|genre| u32::try_from(genre).ok())
                        })
                        .collect()
                })
                .unwrap_or_default(),
            original_language: text(&result["original_language"], 16),
            in_library: false,
            request: None,
            library_languages: Vec::new(),
            versions: Vec::new(),
        });
    }
    Ok(DiscoverPage {
        integration_id: integration,
        items,
        page: value["page"].as_u64().unwrap_or(1).clamp(1, 500) as u32,
        total_pages: value["total_pages"].as_u64().unwrap_or(1).clamp(1, 500) as u32,
    })
}

async fn fetch_cached(
    state: &AppState,
    integration: &Integration,
    path: &str,
    parameters: &[(&'static str, String)],
) -> ApiResult<Value> {
    let hash = security::digest(&json!(["discover", path, parameters]).to_string());
    let signature = integration.configuration_signature();
    let cached: Option<Value> = sqlx::query_scalar("SELECT results FROM provider_search_cache WHERE integration_id=$1 AND query_hash=$2 AND configuration_signature=$3 AND expires_at>now()")
        .bind(integration.id).bind(&hash).bind(&signature).fetch_optional(&state.db).await?;
    if let Some(cached) = cached {
        return Ok(cached);
    }
    let value = tmdb_get(state, integration, path, parameters).await?;
    sqlx::query("INSERT INTO provider_search_cache(integration_id,query_hash,results,expires_at,configuration_signature) VALUES($1,$2,$3,now()+$4*interval '1 second',$5) ON CONFLICT(integration_id,query_hash) DO UPDATE SET results=excluded.results,expires_at=excluded.expires_at,configuration_signature=excluded.configuration_signature")
        .bind(integration.id).bind(hash).bind(&value).bind(CACHE_SECONDS).bind(&signature).execute(&state.db).await?;
    Ok(value)
}

async fn annotate(
    state: &AppState,
    identity: &auth::Identity,
    page: &mut DiscoverPage,
    entity: &str,
    restricted: bool,
) -> ApiResult<()> {
    let ids: Vec<String> = page.items.iter().map(|item| item.id.clone()).collect();
    let namespace = format!("tmdb:{entity}");
    let available: HashSet<String> = sqlx::query_scalar::<_, String>(
        "SELECT DISTINCT i.external_ids->$1->>'id' FROM items i JOIN libraries l ON l.id=i.library_id WHERE (NOT l.protected OR $3) AND l.available AND i.external_ids->$1->>'id'=ANY($2) AND EXISTS(SELECT 1 FROM media_files f WHERE f.item_id=i.id AND f.available)",
    )
    .bind(&namespace)
    .bind(&ids)
    .bind(restricted)
    .fetch_all(&state.db)
    .await?
    .into_iter()
    .collect();
    let requests: Vec<(String, Uuid, String, Option<i16>)> = sqlx::query_as(
        "SELECT DISTINCT ON (external_id,resolution) external_id,id,status,resolution FROM requests WHERE provider=$1 AND external_id=ANY($2) AND NOT upgrade AND protected=$3 AND (NOT protected OR profile_id=$4) AND status NOT IN ('cancelled','rejected') ORDER BY external_id,resolution,created_at DESC",
    )
    .bind(&namespace)
    .bind(&ids)
    .bind(restricted)
    .bind(identity.profile_id)
    .fetch_all(&state.db)
    .await?;
    let held: Vec<(String, i16)> = sqlx::query_as(
        "SELECT DISTINCT i.external_ids->$1->>'id',video_resolution_class(f.video_resolution) FROM items i JOIN libraries l ON l.id=i.library_id JOIN media_files f ON f.item_id=i.id WHERE (NOT l.protected OR $3) AND l.available AND f.available AND f.video_resolution IS NOT NULL AND i.external_ids->$1->>'id'=ANY($2)",
    )
    .bind(&namespace)
    .bind(&ids)
    .bind(restricted)
    .fetch_all(&state.db)
    .await?;
    for item in &mut page.items {
        item.in_library = available.contains(&item.id);
        let mut versions: BTreeMap<u16, DiscoverVersion> = BTreeMap::new();
        for (_, resolution) in held.iter().filter(|(id, _)| *id == item.id) {
            let resolution = *resolution as u16;
            versions.insert(
                resolution,
                DiscoverVersion {
                    resolution,
                    held: true,
                    request: None,
                },
            );
        }
        for (_, id, status, resolution) in requests.iter().filter(|(id, ..)| *id == item.id) {
            let request = DiscoverRequest {
                id: *id,
                status: status.clone(),
                languages: Vec::new(),
            };
            match resolution {
                None => item.request = Some(request),
                Some(resolution) => {
                    let resolution = *resolution as u16;
                    versions
                        .entry(resolution)
                        .or_insert(DiscoverVersion {
                            resolution,
                            held: false,
                            request: None,
                        })
                        .request = Some(request);
                }
            }
        }
        item.versions = versions.into_values().rev().collect();
    }
    Ok(())
}

pub(crate) async fn chart(
    state: &AppState,
    kind: &str,
    list: &str,
) -> ApiResult<Vec<DiscoverItem>> {
    let input = DiscoverQuery {
        kind: kind.into(),
        list: Some(list.into()),
        ..Default::default()
    };
    if restricted(kind) {
        return Err(bad_request("invalid_discover_kind"));
    }
    let refinement = refinement(&input).map_err(bad_request)?;
    let lookup = lookup(&input, &refinement, Utc::now().date_naive()).map_err(bad_request)?;
    let integration = tmdb_integration(state).await?;
    let value = fetch_cached(state, &integration, &lookup.path, &lookup.parameters).await?;
    decode_page(integration.id, kind, &value, AdultTitles::Exclude)
        .map(|page| page.items)
        .map_err(|code| ApiError(StatusCode::BAD_GATEWAY, code))
}

fn require_access(identity: &auth::Identity, kind: &str) -> ApiResult<&'static str> {
    if restricted(kind) && !identity.unlocked {
        return Err(ApiError(StatusCode::NOT_FOUND, "unavailable"));
    }
    entity(kind).ok_or(bad_request("invalid_discover_kind"))
}

pub(super) async fn browse(
    state: &AppState,
    identity: &auth::Identity,
    input: &DiscoverQuery,
) -> ApiResult<DiscoverPage> {
    let entity = require_access(identity, &input.kind)?;
    let restricted = restricted(&input.kind);
    let refinement = refinement(input).map_err(bad_request)?;
    let lookup = lookup(input, &refinement, Utc::now().date_naive()).map_err(bad_request)?;
    let search = lookup.path.starts_with("/3/search");
    let locales = if search {
        input.search_locales().map_err(bad_request)?
    } else {
        Vec::new()
    };
    let integration = tmdb_integration(state).await?;
    let mut value = fetch_cached(state, &integration, &lookup.path, &lookup.parameters).await?;
    if search {
        let translated = try_join_all(locales.into_iter().map(|locale| {
            let parameters = localized(&lookup.parameters, locale);
            let (integration, path) = (&integration, &lookup.path);
            async move { fetch_cached(state, integration, path, &parameters).await }
        }))
        .await?;
        merge_results(&mut value, translated);
        refine_search(&mut value, &refinement, &input.kind);
    }
    let adult = match (restricted, search) {
        (false, _) => AdultTitles::Exclude,
        (true, true) => AdultTitles::Only,
        (true, false) => AdultTitles::Include,
    };
    let mut page = decode_page(integration.id, &input.kind, &value, adult)
        .map_err(|code| ApiError(StatusCode::BAD_GATEWAY, code))?;
    annotate(state, identity, &mut page, entity, restricted).await?;
    Ok(page)
}

fn decode_details(value: &Value) -> DiscoverDetails {
    let text = |value: &Value| {
        value
            .as_str()
            .map(str::trim)
            .filter(|text| !text.is_empty())
            .map(str::to_owned)
    };
    DiscoverDetails {
        overview: text(&value["overview"]),
        tagline: text(&value["tagline"]),
        runtime: value["runtime"]
            .as_u64()
            .or_else(|| value["episode_run_time"][0].as_u64())
            .or_else(|| value["last_episode_to_air"]["runtime"].as_u64())
            .and_then(|minutes| u32::try_from(minutes).ok())
            .filter(|minutes| *minutes > 0),
        status: text(&value["status"]),
        genres: value["genres"]
            .as_array()
            .map(|genres| {
                genres
                    .iter()
                    .filter_map(|genre| text(&genre["name"]))
                    .collect()
            })
            .unwrap_or_default(),
        seasons: value["seasons"]
            .as_array()
            .map(|seasons| {
                seasons
                    .iter()
                    .filter_map(|season| {
                        Some(DiscoverSeason {
                            number: u32::try_from(season["season_number"].as_u64()?).ok()?,
                            name: text(&season["name"])?,
                            episodes: u32::try_from(season["episode_count"].as_u64()?).ok()?,
                            air_date: text(&season["air_date"]),
                        })
                    })
                    .collect()
            })
            .unwrap_or_default(),
        ..DiscoverDetails::default()
    }
}

pub(super) async fn details(
    state: &AppState,
    identity: &auth::Identity,
    input: &DetailsQuery,
) -> ApiResult<DiscoverDetails> {
    let entity = require_access(identity, &input.kind)?;
    let id = input
        .id
        .parse::<u32>()
        .ok()
        .filter(|id| *id > 0)
        .ok_or(bad_request("invalid_discover_id"))?;
    let integration = tmdb_integration(state).await?;
    let value = fetch_cached(
        state,
        &integration,
        &format!("/3/{entity}/{id}"),
        &[("language", "en-US".to_owned())],
    )
    .await?;
    Ok(decode_details(&value))
}

pub(super) async fn genres(
    state: &AppState,
    identity: &auth::Identity,
    kind: &str,
) -> ApiResult<Vec<DiscoverGenre>> {
    let entity = require_access(identity, kind)?;
    let integration = tmdb_integration(state).await?;
    let value = fetch_cached(
        state,
        &integration,
        &format!("/3/genre/{entity}/list"),
        &[("language", "en-US".to_owned())],
    )
    .await?;
    let genres = value["genres"].as_array().ok_or(ApiError(
        StatusCode::BAD_GATEWAY,
        "invalid_provider_response",
    ))?;
    Ok(genres
        .iter()
        .filter_map(|genre| {
            Some(DiscoverGenre {
                id: genre["id"].as_u64()?.to_string(),
                name: genre["name"].as_str()?.to_owned(),
            })
        })
        .collect())
}

#[cfg(test)]
mod tests {
    use super::*;

    const TODAY: &str = "2026-11-01";

    fn query(kind: &str, list: &str) -> DiscoverQuery {
        DiscoverQuery {
            kind: kind.into(),
            list: Some(list.into()),
            ..Default::default()
        }
    }

    fn resolve(input: &DiscoverQuery) -> Result<Lookup, &'static str> {
        lookup(input, &refinement(input)?, TODAY.parse().unwrap())
    }

    fn has(lookup: &Lookup, name: &str, value: &str) -> bool {
        lookup
            .parameters
            .iter()
            .any(|(key, entry)| *key == name && entry == value)
    }

    fn names(lookup: &Lookup) -> Vec<&'static str> {
        lookup.parameters.iter().map(|(name, _)| *name).collect()
    }

    #[test]
    fn maps_lists_to_the_right_provider_endpoints() {
        assert_eq!(
            resolve(&query("movie", "trending")).unwrap().path,
            "/3/trending/movie/week"
        );
        assert_eq!(
            resolve(&query("series", "popular")).unwrap().path,
            "/3/tv/popular"
        );
        let released = resolve(&query("movie", "new")).unwrap();
        assert_eq!(released.path, "/3/discover/movie");
        assert!(has(&released, "primary_release_date.lte", TODAY));
        assert!(has(&released, "with_release_type", "4|5"));
        assert!(has(&released, "sort_by", "primary_release_date.desc"));
        assert!(has(&released, "vote_count.gte", "10"));
        assert!(resolve(&query("music", "new")).is_err());
        assert!(resolve(&query("movie", "secret")).is_err());
    }

    #[test]
    fn coming_soon_lists_unreleased_titles_for_every_sort() {
        for (kind, from) in [
            ("movie", "primary_release_date.gte"),
            ("anime_movie", "primary_release_date.gte"),
            ("series", "first_air_date.gte"),
            ("anime", "first_air_date.gte"),
            ("hentai", "first_air_date.gte"),
        ] {
            let upcoming = resolve(&query(kind, "upcoming")).unwrap();
            assert!(upcoming.path.starts_with("/3/discover/"), "{kind}");
            assert!(has(&upcoming, from, TODAY), "{kind}");
            assert!(has(&upcoming, "sort_by", "popularity.desc"), "{kind}");
            for sort in ["rating", "newest"] {
                let mut sorted = query(kind, "upcoming");
                sorted.sort = Some(sort.into());
                assert!(
                    !names(&resolve(&sorted).unwrap()).contains(&"vote_count.gte"),
                    "{kind} {sort}"
                );
            }
        }
    }

    #[test]
    fn filters_use_discovery_and_anime_stays_animated_japanese() {
        let mut filtered = query("movie", "popular");
        filtered.genre = Some("27".into());
        filtered.year = Some(2024);
        filtered.language = Some("de".into());
        let result = resolve(&filtered).unwrap();
        assert_eq!(result.path, "/3/discover/movie");
        assert!(has(&result, "with_genres", "27"));
        assert!(has(&result, "primary_release_year", "2024"));
        assert!(has(&result, "with_original_language", "de"));
        let mut anime = query("anime", "popular");
        anime.genre = Some("35".into());
        anime.language = Some("de".into());
        let anime = resolve(&anime).unwrap();
        assert_eq!(anime.path, "/3/discover/tv");
        assert!(has(&anime, "with_genres", "16,35"));
        assert!(has(&anime, "with_original_language", "ja"));
        assert!(!names(&anime).contains(&"air_date.gte"));
        let films = resolve(&query("anime_movie", "popular")).unwrap();
        assert_eq!(films.path, "/3/discover/movie");
        assert!(has(&films, "with_genres", "16"));
        assert!(has(&films, "with_original_language", "ja"));
        let mut animation = query("anime", "popular");
        animation.genre = Some(ANIMATION_GENRE.to_string());
        assert!(has(&resolve(&animation).unwrap(), "with_genres", "16"));
        let mut invalid = query("movie", "popular");
        invalid.genre = Some("horror".into());
        assert!(resolve(&invalid).is_err());
    }

    #[test]
    fn trending_series_are_currently_airing() {
        let anime = resolve(&query("anime", "trending")).unwrap();
        assert!(has(&anime, "sort_by", "popularity.desc"));
        assert!(has(&anime, "air_date.gte", "2026-10-25"));
        assert!(has(&anime, "air_date.lte", TODAY));
        let mut series = query("series", "trending");
        series.genre = Some("18".into());
        assert!(has(
            &resolve(&series).unwrap(),
            "air_date.gte",
            "2026-10-25"
        ));
        let mut movies = query("movie", "trending");
        movies.genre = Some("18".into());
        assert!(!names(&resolve(&movies).unwrap()).contains(&"air_date.gte"));
    }

    #[test]
    fn search_ignores_lists_and_validates_text() {
        let mut search = query("movie", "trending");
        search.query = Some("  Dune ".into());
        search.year = Some(2021);
        let result = resolve(&search).unwrap();
        assert_eq!(result.path, "/3/search/movie");
        assert!(has(&result, "query", "Dune"));
        assert!(has(&result, "primary_release_year", "2021"));
        search.sort = Some("soonest".into());
        assert!(resolve(&search).is_err());
        search.sort = None;
        search.language = Some("German".into());
        assert!(resolve(&search).is_err());
        search.language = None;
        search.query = Some("bad\nquery".into());
        assert!(resolve(&search).is_err());
    }

    #[test]
    fn search_results_follow_genre_language_and_sort() {
        let results = json!({"results":[
            {"id":1,"name":"Old drama","genre_ids":[16,18],"original_language":"ja","first_air_date":"2001-01-01","popularity":5.0,"vote_average":9.5,"vote_count":20},
            {"id":2,"name":"Western","genre_ids":[16,18],"original_language":"en","first_air_date":"2020-01-01","popularity":9.0,"vote_average":8.0,"vote_count":900},
            {"id":3,"name":"New drama","genre_ids":[18,16],"original_language":"ja","first_air_date":"2024-01-01","popularity":1.0,"vote_average":7.0,"vote_count":400},
            {"id":4,"name":"Comedy","genre_ids":[16,35],"original_language":"ja","first_air_date":"2025-01-01","popularity":8.0,"vote_average":8.5,"vote_count":500},
            {"id":5,"name":"Undated drama","genre_ids":[16,18],"original_language":"ja","popularity":9.0,"vote_average":6.0,"vote_count":350}
        ]});
        let titles = |sort: Option<&str>| {
            let mut input = query("anime", "trending");
            input.query = Some("drama".into());
            input.genre = Some("18".into());
            input.sort = sort.map(str::to_owned);
            let mut value = results.clone();
            refine_search(&mut value, &refinement(&input).unwrap(), &input.kind);
            value["results"]
                .as_array()
                .unwrap()
                .iter()
                .map(|result| result["name"].as_str().unwrap().to_owned())
                .collect::<Vec<_>>()
        };
        assert_eq!(titles(None), ["Old drama", "New drama", "Undated drama"]);
        assert_eq!(
            titles(Some("newest")),
            ["New drama", "Old drama", "Undated drama"]
        );
        assert_eq!(
            titles(Some("rating")),
            ["New drama", "Undated drama", "Old drama"]
        );
        assert_eq!(
            titles(Some("popular")),
            ["Undated drama", "Old drama", "New drama"]
        );
    }

    #[test]
    fn translated_searches_add_titles_in_rank_order() {
        let mut primary = json!({"page":1,"total_pages":2,"results":[{"id":1,"title":"Perfect"},{"id":2,"title":"Perfect Day"}]});
        let german = json!({"page":1,"total_pages":3,"results":[{"id":3,"title":"Perfekte Lügner"},{"id":1,"title":"Perfekt"}]});
        merge_results(&mut primary, vec![german]);
        let ids: Vec<u64> = primary["results"]
            .as_array()
            .unwrap()
            .iter()
            .map(|result| result["id"].as_u64().unwrap())
            .collect();
        assert_eq!(ids, [1, 3, 2]);
        assert_eq!(primary["total_pages"], 3);
        assert_eq!(primary["results"][0]["title"], "Perfect");
        let mut search = query("movie", "trending");
        search.query = Some("Perfekte Lügner".into());
        let german = localized(&resolve(&search).unwrap().parameters, "de-DE");
        assert!(german.contains(&("language", "de-DE".to_owned())));
        assert!(german.contains(&("query", "Perfekte Lügner".to_owned())));
    }

    #[test]
    fn decodes_results_and_drops_unusable_ones() {
        let value = json!({"page":1,"total_pages":3,"results":[
            {"id":1,"title":"Good","original_title":"Bon","release_date":"2026-05-01","vote_average":7.5,"vote_count":10,"poster_path":"/abc_1.jpg","genre_ids":[27],"overview":"Text"},
            {"id":2,"title":"Grown up","adult":true},
            {"id":3},
            {"id":4,"title":"Odd art","poster_path":"/../../secret.jpg"}
        ]});
        let page = decode_page(Uuid::nil(), "movie", &value, AdultTitles::Exclude).unwrap();
        assert_eq!(page.total_pages, 3);
        assert_eq!(page.items.len(), 2);
        assert_eq!(page.items[0].year, Some(2026));
        assert_eq!(page.items[0].original_title.as_deref(), Some("Bon"));
        assert_eq!(page.items[0].poster.as_deref(), Some("abc_1.jpg"));
        assert_eq!(page.items[1].poster, None);
    }

    #[test]
    fn restricted_kinds_browse_tagged_adult_titles() {
        let adult = resolve(&query("adult", "new")).unwrap();
        assert_eq!(adult.path, "/3/discover/movie");
        for (name, value) in [
            ("include_adult", "true"),
            ("with_keywords", ADULT_KEYWORDS),
            ("sort_by", "primary_release_date.desc"),
            ("primary_release_date.lte", TODAY),
        ] {
            assert!(has(&adult, name, value), "{name}");
        }
        assert!(!names(&adult).contains(&"with_release_type"));
        assert!(!names(&adult).contains(&"vote_count.gte"));
        let popular = resolve(&query("adult", "popular")).unwrap();
        assert!(has(&popular, "sort_by", "popularity.desc"));
        assert!(has(&popular, "with_keywords", ADULT_KEYWORDS));
        assert!(has(
            &resolve(&query("adult", "top_rated")).unwrap(),
            "vote_count.gte",
            "5"
        ));
        let hentai = resolve(&query("hentai", "popular")).unwrap();
        assert_eq!(hentai.path, "/3/discover/tv");
        for (name, value) in [
            ("include_adult", "true"),
            ("with_keywords", HENTAI_KEYWORDS),
            ("with_genres", "16"),
        ] {
            assert!(has(&hentai, name, value), "{name}");
        }
        assert!(has(
            &resolve(&query("movie", "new")).unwrap(),
            "include_adult",
            "false"
        ));
        let value = json!({"results":[
            {"id":1,"title":"General","adult":false},
            {"id":2,"title":"Adult","adult":true}
        ]});
        let titles = |adult| {
            decode_page(Uuid::nil(), "adult", &value, adult)
                .unwrap()
                .items
                .into_iter()
                .map(|item| item.title)
                .collect::<Vec<_>>()
        };
        assert_eq!(titles(AdultTitles::Exclude), ["General"]);
        assert_eq!(titles(AdultTitles::Only), ["Adult"]);
        assert_eq!(titles(AdultTitles::Include), ["General", "Adult"]);
    }

    #[test]
    fn details_keep_seasons_and_episode_runtime() {
        let value = json!({"status":"Ended","overview":"Plot","episode_run_time":[42],"genres":[{"name":"Drama"}],"seasons":[
            {"season_number":0,"name":"Specials","episode_count":2},
            {"season_number":1,"name":"Season 1","episode_count":12,"air_date":"2022-09-21"},
            {"name":"Broken"}
        ]});
        let details = decode_details(&value);
        assert_eq!(details.runtime, Some(42));
        assert_eq!(details.overview.as_deref(), Some("Plot"));
        assert_eq!(details.seasons.len(), 2);
        assert_eq!(details.seasons[1].episodes, 12);
        assert_eq!(details.genres, vec!["Drama"]);
    }
}
