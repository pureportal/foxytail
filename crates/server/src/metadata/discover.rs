use super::{adapters, transport};
use crate::{
    AppState, auth,
    error::{ApiError, ApiResult},
    integrations::{self, Integration},
    security,
};
use axum::{
    Json,
    extract::{Path, Query, State},
    http::{HeaderMap, HeaderValue, StatusCode, header},
    response::{IntoResponse, Response},
};
use base64::Engine;
use chrono::Utc;
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};
use std::collections::{HashMap, HashSet};
use uuid::Uuid;

const CACHE_SECONDS: f64 = 3600.0;
const IMAGE_SIZES: [&str; 5] = ["w185", "w342", "w500", "w780", "w1280"];
const IMAGE_LIMIT: u64 = 8 * 1024 * 1024;
const ADULT_KEYWORDS: &str = "385955|155139|7344|445|320667|154986";
const HENTAI_KEYWORDS: &str = "198385|384581";

#[derive(Debug, Default, Deserialize, utoipa::IntoParams)]
#[into_params(parameter_in = Query)]
pub struct DiscoverQuery {
    pub kind: String,
    pub list: Option<String>,
    pub query: Option<String>,
    pub genre: Option<u32>,
    pub year: Option<u16>,
    pub sort: Option<String>,
    pub language: Option<String>,
    pub page: Option<u32>,
}

#[derive(Serialize, Deserialize, utoipa::ToSchema)]
pub struct DiscoverRequest {
    pub id: Uuid,
    pub status: String,
}

#[derive(Serialize, Deserialize, utoipa::ToSchema)]
pub struct DiscoverItem {
    pub id: String,
    pub entity: String,
    pub kind: String,
    pub title: String,
    pub original_title: Option<String>,
    pub year: Option<u16>,
    pub release_date: Option<String>,
    pub overview: Option<String>,
    pub rating: Option<f32>,
    pub votes: u32,
    pub poster: Option<String>,
    pub backdrop: Option<String>,
    pub genres: Vec<u32>,
    pub original_language: Option<String>,
    #[serde(default)]
    pub in_library: bool,
    #[serde(default)]
    pub request: Option<DiscoverRequest>,
}

#[derive(Serialize, Deserialize, utoipa::ToSchema)]
pub struct DiscoverPage {
    pub integration_id: Uuid,
    pub items: Vec<DiscoverItem>,
    pub page: u32,
    pub total_pages: u32,
}

#[derive(Serialize, Deserialize, utoipa::ToSchema)]
pub struct DiscoverGenre {
    pub id: u32,
    pub name: String,
}

fn entity(kind: &str) -> Option<&'static str> {
    match kind {
        "movie" | "adult" => Some("movie"),
        "series" | "anime" | "hentai" => Some("tv"),
        _ => None,
    }
}

fn restricted(kind: &str) -> bool {
    matches!(kind, "adult" | "hentai")
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(crate) enum AdultTitles {
    Exclude,
    Include,
    Only,
}

pub(crate) struct Lookup {
    pub path: String,
    pub parameters: Vec<(&'static str, String)>,
}

pub(crate) fn lookup(input: &DiscoverQuery, today: &str) -> Result<Lookup, &'static str> {
    let entity = entity(&input.kind).ok_or("invalid_discover_kind")?;
    let movie = entity == "movie";
    let restricted = restricted(&input.kind);
    let anime = matches!(input.kind.as_str(), "anime" | "hentai");
    let page = input.page.unwrap_or(1).clamp(1, 500);
    let mut parameters = vec![
        ("language", "en-US".to_owned()),
        ("include_adult", restricted.to_string()),
        ("page", page.to_string()),
    ];
    let year_parameter = if movie {
        "primary_release_year"
    } else {
        "first_air_date_year"
    };
    if let Some(query) = input
        .query
        .as_deref()
        .map(str::trim)
        .filter(|q| !q.is_empty())
    {
        if query.len() > 200 || query.chars().any(char::is_control) {
            return Err("invalid_query");
        }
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
    let list = input.list.as_deref().unwrap_or("trending");
    let filtered = input.genre.is_some()
        || input.year.is_some()
        || input.language.is_some()
        || input.sort.is_some()
        || anime
        || restricted;
    if !filtered {
        let path = match (list, movie) {
            ("trending", _) => Some(format!("/3/trending/{entity}/week")),
            ("popular", _) => Some(format!("/3/{entity}/popular")),
            ("top_rated", _) => Some(format!("/3/{entity}/top_rated")),
            ("upcoming", true) => Some("/3/movie/upcoming".to_owned()),
            ("upcoming", false) => Some("/3/tv/on_the_air".to_owned()),
            ("new", _) => None,
            _ => return Err("invalid_discover_list"),
        };
        if let Some(path) = path {
            return Ok(Lookup { path, parameters });
        }
    }
    let sort = input.sort.as_deref().unwrap_or(match list {
        "new" => "newest",
        "top_rated" => "rating",
        "upcoming" => "soonest",
        _ => "popular",
    });
    let (order, minimum_votes) = match sort {
        "popular" => ("popularity.desc", 0),
        "rating" => ("vote_average.desc", if restricted { 10 } else { 300 }),
        "newest" => (
            if movie {
                "primary_release_date.desc"
            } else {
                "first_air_date.desc"
            },
            10,
        ),
        "soonest" => (
            if movie {
                "primary_release_date.asc"
            } else {
                "first_air_date.asc"
            },
            0,
        ),
        _ => return Err("invalid_discover_sort"),
    };
    parameters.push(("sort_by", order.to_owned()));
    if minimum_votes > 0 {
        parameters.push(("vote_count.gte", minimum_votes.to_string()));
    }
    match list {
        "upcoming" => parameters.push((date_from, today.to_owned())),
        "new" | "trending" | "popular" | "top_rated" => {
            parameters.push((date_to, today.to_owned()));
        }
        _ => return Err("invalid_discover_list"),
    }
    if movie && list == "new" && !restricted {
        parameters.push(("with_release_type", "4|5".to_owned()));
        parameters.push(("region", "US".to_owned()));
    }
    let mut genres = input.genre.map(|genre| genre.to_string());
    if anime {
        genres = Some(match genres {
            Some(genre) if genre != "16" => format!("16,{genre}"),
            _ => "16".to_owned(),
        });
        parameters.push(("with_original_language", "ja".to_owned()));
    } else if let Some(language) = input.language.as_deref() {
        if language.len() != 2 || !language.bytes().all(|byte| byte.is_ascii_lowercase()) {
            return Err("invalid_discover_language");
        }
        parameters.push(("with_original_language", language.to_owned()));
    }
    if let Some(genres) = genres {
        parameters.push(("with_genres", genres));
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

fn image_file(value: &Value) -> Option<String> {
    let name = value.as_str()?.strip_prefix('/')?;
    valid_image_file(name).then(|| name.to_owned())
}

pub(crate) fn valid_image_file(name: &str) -> bool {
    let Some((stem, extension)) = name.rsplit_once('.') else {
        return false;
    };
    matches!(extension, "jpg" | "png" | "webp")
        && !stem.is_empty()
        && stem.len() <= 80
        && stem
            .bytes()
            .all(|byte| byte.is_ascii_alphanumeric() || matches!(byte, b'_' | b'-'))
}

pub(crate) fn decode_page(
    integration: Uuid,
    kind: &str,
    value: &Value,
    only_animation: bool,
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
        let genres: Vec<u32> = result["genre_ids"]
            .as_array()
            .map(|genres| {
                genres
                    .iter()
                    .filter_map(|genre| genre.as_u64().and_then(|genre| u32::try_from(genre).ok()))
                    .collect()
            })
            .unwrap_or_default();
        if only_animation && !genres.contains(&16) {
            continue;
        }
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
            genres,
            original_language: text(&result["original_language"], 16),
            in_library: false,
            request: None,
        });
    }
    Ok(DiscoverPage {
        integration_id: integration,
        items,
        page: value["page"].as_u64().unwrap_or(1).clamp(1, 500) as u32,
        total_pages: value["total_pages"].as_u64().unwrap_or(1).clamp(1, 500) as u32,
    })
}

pub(crate) async fn tmdb_integration(state: &AppState) -> ApiResult<Integration> {
    sqlx::query_as("SELECT id,kind,base_url,encrypted_secret,options FROM integrations WHERE kind='tmdb' AND enabled ORDER BY name,id LIMIT 1")
        .fetch_optional(&state.db)
        .await?
        .ok_or(ApiError(StatusCode::CONFLICT, "discover_unavailable"))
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

pub(crate) async fn tmdb_get(
    state: &AppState,
    integration: &Integration,
    path: &str,
    parameters: &[(&'static str, String)],
) -> ApiResult<Value> {
    transport::wait_for_slot(state, integration).await?;
    let (client, mut url) = integrations::client(&integration.base_url, false)
        .await
        .map_err(|_| ApiError(StatusCode::BAD_GATEWAY, "provider_unavailable"))?;
    url.set_path(path);
    let provider = adapters::resolve("tmdb").ok_or(ApiError(
        StatusCode::BAD_REQUEST,
        "provider_search_unsupported",
    ))?;
    let credential = adapters::credential(state, integration, provider)?;
    let response = adapters::authenticate_tmdb(client.get(url), &credential)?
        .query(parameters)
        .send()
        .await;
    let response = match response {
        Ok(response) => response,
        Err(_) => {
            transport::failure(state, integration, None).await?;
            return Err(ApiError(StatusCode::BAD_GATEWAY, "provider_unavailable"));
        }
    };
    transport::check_response(state, integration, &response).await?;
    let value = integrations::response_json(response)
        .await
        .map_err(|_| ApiError(StatusCode::BAD_GATEWAY, "invalid_provider_response"))?;
    transport::success(state, integration).await?;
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
        "SELECT DISTINCT i.external_ids->$1->>'id' FROM items i JOIN libraries l ON l.id=i.library_id WHERE l.protected=$3 AND (NOT l.protected OR EXISTS(SELECT 1 FROM library_grants g WHERE g.library_id=l.id AND g.profile_id=$4)) AND l.available AND i.external_ids->$1->>'id'=ANY($2) AND EXISTS(SELECT 1 FROM media_files f WHERE f.item_id=i.id AND f.available)",
    )
    .bind(&namespace)
    .bind(&ids)
    .bind(restricted)
    .bind(identity.profile_id)
    .fetch_all(&state.db)
    .await?
    .into_iter()
    .collect();
    let requests: HashMap<String, (Uuid, String)> = sqlx::query_as::<_, (String, Uuid, String)>(
        "SELECT DISTINCT ON (external_id) external_id,id,status FROM requests WHERE provider=$1 AND external_id=ANY($2) AND protected=$3 AND (NOT protected OR profile_id=$4) AND status NOT IN ('cancelled','rejected') ORDER BY external_id,created_at DESC",
    )
    .bind(&namespace)
    .bind(&ids)
    .bind(restricted)
    .bind(identity.profile_id)
    .fetch_all(&state.db)
    .await?
    .into_iter()
    .map(|(id, request, status)| (id, (request, status)))
    .collect();
    for item in &mut page.items {
        item.in_library = available.contains(&item.id);
        item.request = requests.get(&item.id).map(|(id, status)| DiscoverRequest {
            id: *id,
            status: status.clone(),
        });
    }
    Ok(())
}

#[utoipa::path(get, path = "/api/v1/discover", operation_id = "discover_browse", tag = "requests", params(DiscoverQuery), responses((status = 200, body = DiscoverPage), (status = "default", body = crate::api::models::Error)), security(("bearer" = []), ("cookie" = [])))]
pub async fn browse(
    State(state): State<AppState>,
    headers: HeaderMap,
    Query(input): Query<DiscoverQuery>,
) -> ApiResult<Json<DiscoverPage>> {
    let identity = auth::authenticate(&state, &headers).await?;
    identity.require_grown_up()?;
    let restricted = restricted(&input.kind);
    if restricted && !identity.unlocked {
        return Err(ApiError(StatusCode::NOT_FOUND, "unavailable"));
    }
    let today = Utc::now().format("%Y-%m-%d").to_string();
    let lookup = lookup(&input, &today).map_err(|code| ApiError(StatusCode::BAD_REQUEST, code))?;
    let integration = tmdb_integration(&state).await?;
    let value = fetch_cached(&state, &integration, &lookup.path, &lookup.parameters).await?;
    let search = lookup.path.starts_with("/3/search");
    let adult = match input.kind.as_str() {
        "adult" => AdultTitles::Only,
        "hentai" if search => AdultTitles::Only,
        "hentai" => AdultTitles::Include,
        _ => AdultTitles::Exclude,
    };
    let mut page = decode_page(
        integration.id,
        &input.kind,
        &value,
        matches!(input.kind.as_str(), "anime" | "hentai") && search,
        adult,
    )
    .map_err(|code| ApiError(StatusCode::BAD_GATEWAY, code))?;
    annotate(
        &state,
        &identity,
        &mut page,
        entity(&input.kind).unwrap_or("movie"),
        restricted,
    )
    .await?;
    Ok(Json(page))
}

#[derive(Serialize, Deserialize, utoipa::ToSchema)]
pub struct DiscoverSeason {
    pub number: u32,
    pub name: String,
    pub episodes: u32,
    pub air_date: Option<String>,
}

#[derive(Serialize, Deserialize, utoipa::ToSchema)]
pub struct DiscoverDetails {
    pub tagline: Option<String>,
    pub runtime: Option<u32>,
    pub status: Option<String>,
    pub genres: Vec<String>,
    pub seasons: Vec<DiscoverSeason>,
}

#[derive(Debug, Deserialize, utoipa::IntoParams)]
#[into_params(parameter_in = Query)]
pub struct DetailsQuery {
    pub kind: String,
    pub id: u32,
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
    }
}

#[utoipa::path(get, path = "/api/v1/discover/details", operation_id = "discover_details", tag = "requests", params(DetailsQuery), responses((status = 200, body = DiscoverDetails), (status = "default", body = crate::api::models::Error)), security(("bearer" = []), ("cookie" = [])))]
pub async fn details(
    State(state): State<AppState>,
    headers: HeaderMap,
    Query(input): Query<DetailsQuery>,
) -> ApiResult<Json<DiscoverDetails>> {
    let identity = auth::authenticate(&state, &headers).await?;
    identity.require_grown_up()?;
    if restricted(&input.kind) && !identity.unlocked {
        return Err(ApiError(StatusCode::NOT_FOUND, "unavailable"));
    }
    let entity =
        entity(&input.kind).ok_or(ApiError(StatusCode::BAD_REQUEST, "invalid_discover_kind"))?;
    let integration = tmdb_integration(&state).await?;
    let value = fetch_cached(
        &state,
        &integration,
        &format!("/3/{entity}/{}", input.id),
        &[("language", "en-US".to_owned())],
    )
    .await?;
    Ok(Json(decode_details(&value)))
}

#[derive(Debug, Deserialize, utoipa::IntoParams)]
#[into_params(parameter_in = Query)]
pub struct GenreQuery {
    pub kind: String,
}

#[utoipa::path(get, path = "/api/v1/discover/genres", operation_id = "discover_genres", tag = "requests", params(GenreQuery), responses((status = 200, body = Vec<DiscoverGenre>), (status = "default", body = crate::api::models::Error)), security(("bearer" = []), ("cookie" = [])))]
pub async fn genres(
    State(state): State<AppState>,
    headers: HeaderMap,
    Query(input): Query<GenreQuery>,
) -> ApiResult<Json<Vec<DiscoverGenre>>> {
    let identity = auth::authenticate(&state, &headers).await?;
    identity.require_grown_up()?;
    if restricted(&input.kind) && !identity.unlocked {
        return Err(ApiError(StatusCode::NOT_FOUND, "unavailable"));
    }
    let entity =
        entity(&input.kind).ok_or(ApiError(StatusCode::BAD_REQUEST, "invalid_discover_kind"))?;
    let integration = tmdb_integration(&state).await?;
    let value = fetch_cached(
        &state,
        &integration,
        &format!("/3/genre/{entity}/list"),
        &[("language", "en-US".to_owned())],
    )
    .await?;
    let genres = value["genres"].as_array().ok_or(ApiError(
        StatusCode::BAD_GATEWAY,
        "invalid_provider_response",
    ))?;
    Ok(Json(
        genres
            .iter()
            .filter_map(|genre| {
                Some(DiscoverGenre {
                    id: u32::try_from(genre["id"].as_u64()?).ok()?,
                    name: genre["name"].as_str()?.to_owned(),
                })
            })
            .collect(),
    ))
}

async fn download_image(size: &str, file: &str) -> anyhow::Result<Vec<u8>> {
    let source = if let Some(cover) = file
        .strip_prefix("openlibrary-")
        .and_then(|name| name.strip_suffix(".jpg"))
        .filter(|id| id.bytes().all(|byte| byte.is_ascii_digit()))
    {
        let variant = if size == "w185" { "M" } else { "L" };
        format!("https://covers.openlibrary.org/b/id/{cover}-{variant}.jpg")
    } else if let Some(name) = file.strip_prefix("anilist-") {
        format!("{}{name}", crate::metadata::providers::ANILIST_COVERS)
    } else if let Some(group) = file
        .strip_prefix("caa-")
        .and_then(|name| name.strip_suffix(".jpg"))
        .filter(|id| Uuid::parse_str(id).is_ok())
    {
        let variant = if size == "w185" { "250" } else { "500" };
        format!("https://coverartarchive.org/release-group/{group}/front-{variant}")
    } else {
        format!("https://image.tmdb.org/t/p/{size}/{file}")
    };
    let mut source = url::Url::parse(&source)?;
    let mut redirects = 0;
    let mut response = loop {
        let origin = source.origin().ascii_serialization();
        let (client, mut url) = integrations::client(&origin, false).await?;
        url.set_path(source.path());
        url.set_query(source.query());
        let response = client.get(url).send().await?;
        if !response.status().is_redirection() {
            break response;
        }
        redirects += 1;
        anyhow::ensure!(redirects <= 3, "Too many artwork redirects");
        let location = response
            .headers()
            .get(reqwest::header::LOCATION)
            .and_then(|value| value.to_str().ok())
            .ok_or_else(|| anyhow::anyhow!("Artwork redirect without location"))?;
        source = source.join(location)?;
        anyhow::ensure!(
            source.scheme() == "https"
                && source.host_str().is_some_and(|host| {
                    host == "archive.org"
                        || host.ends_with(".archive.org")
                        || host == "covers.openlibrary.org"
                }),
            "Artwork redirect rejected"
        );
    };
    anyhow::ensure!(response.status().is_success(), "Artwork unavailable");
    anyhow::ensure!(
        response
            .content_length()
            .is_none_or(|length| length <= IMAGE_LIMIT),
        "Artwork too large"
    );
    let mut bytes = Vec::new();
    while let Some(chunk) = response.chunk().await? {
        anyhow::ensure!(
            (bytes.len() + chunk.len()) as u64 <= IMAGE_LIMIT,
            "Artwork too large"
        );
        bytes.extend_from_slice(&chunk);
    }
    Ok(bytes)
}

#[derive(Serialize, Deserialize, utoipa::ToSchema)]
pub struct DiscoverImage {
    pub data_url: String,
}

#[utoipa::path(get, path = "/api/v1/discover/images/{size}/{file}", operation_id = "discover_image", tag = "requests", params(("size" = String, Path), ("file" = String, Path)), responses((status = 200, body = DiscoverImage), (status = "default", body = crate::api::models::Error)), security(("bearer" = []), ("cookie" = [])))]
pub async fn image(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path((size, file)): Path<(String, String)>,
) -> ApiResult<Response> {
    auth::authenticate(&state, &headers).await?;
    if !IMAGE_SIZES.contains(&size.as_str()) || !valid_image_file(&file) {
        return Err(ApiError(StatusCode::NOT_FOUND, "unavailable"));
    }
    let directory = state.config.data_root.join("discover-images").join(&size);
    let path = directory.join(&file);
    let bytes = match tokio::fs::read(&path).await {
        Ok(bytes) => bytes,
        Err(_) => {
            let bytes = download_image(&size, &file)
                .await
                .map_err(|_| ApiError(StatusCode::BAD_GATEWAY, "provider_artwork_unavailable"))?;
            let temporary = directory.join(format!(".{}.partial", Uuid::new_v4()));
            let stored = async {
                tokio::fs::create_dir_all(&directory).await?;
                tokio::fs::write(&temporary, &bytes).await?;
                tokio::fs::rename(&temporary, &path).await
            }
            .await;
            if stored.is_err() {
                tracing::warn!(
                    error_code = "discover_image_cache_failed",
                    "Artwork not cached"
                );
                let _ = tokio::fs::remove_file(&temporary).await;
            }
            bytes
        }
    };
    let content_type = match file.rsplit_once('.').map(|(_, extension)| extension) {
        Some("png") => "image/png",
        Some("webp") => "image/webp",
        _ => "image/jpeg",
    };
    let body = DiscoverImage {
        data_url: format!(
            "data:{content_type};base64,{}",
            base64::engine::general_purpose::STANDARD.encode(bytes)
        ),
    };
    Ok((
        [(
            header::CACHE_CONTROL,
            HeaderValue::from_static("private, max-age=2592000, immutable"),
        )],
        Json(body),
    )
        .into_response())
}

#[cfg(test)]
mod tests {
    use super::*;

    fn query(kind: &str, list: &str) -> DiscoverQuery {
        DiscoverQuery {
            kind: kind.into(),
            list: Some(list.into()),
            ..Default::default()
        }
    }

    #[test]
    fn maps_lists_to_the_right_provider_endpoints() {
        let today = "2026-11-01";
        assert_eq!(
            lookup(&query("movie", "trending"), today).unwrap().path,
            "/3/trending/movie/week"
        );
        assert_eq!(
            lookup(&query("series", "popular"), today).unwrap().path,
            "/3/tv/popular"
        );
        assert_eq!(
            lookup(&query("movie", "upcoming"), today).unwrap().path,
            "/3/movie/upcoming"
        );
        let released = lookup(&query("movie", "new"), today).unwrap();
        assert_eq!(released.path, "/3/discover/movie");
        assert!(
            released
                .parameters
                .contains(&("primary_release_date.lte", today.to_owned()))
        );
        assert!(
            released
                .parameters
                .contains(&("with_release_type", "4|5".to_owned()))
        );
        assert!(
            released
                .parameters
                .contains(&("sort_by", "primary_release_date.desc".to_owned()))
        );
        assert!(lookup(&query("music", "new"), today).is_err());
        assert!(lookup(&query("movie", "secret"), today).is_err());
    }

    #[test]
    fn filters_use_discovery_and_anime_stays_animated_japanese() {
        let today = "2026-11-01";
        let mut filtered = query("movie", "popular");
        filtered.genre = Some(27);
        filtered.year = Some(2024);
        let result = lookup(&filtered, today).unwrap();
        assert_eq!(result.path, "/3/discover/movie");
        assert!(
            result
                .parameters
                .contains(&("with_genres", "27".to_owned()))
        );
        assert!(
            result
                .parameters
                .contains(&("primary_release_year", "2024".to_owned()))
        );
        let anime = lookup(&query("anime", "trending"), today).unwrap();
        assert_eq!(anime.path, "/3/discover/tv");
        assert!(anime.parameters.contains(&("with_genres", "16".to_owned())));
        assert!(
            anime
                .parameters
                .contains(&("with_original_language", "ja".to_owned()))
        );
    }

    #[test]
    fn search_ignores_lists_and_validates_text() {
        let mut search = query("movie", "trending");
        search.query = Some("  Dune ".into());
        search.year = Some(2021);
        let result = lookup(&search, "2026-11-01").unwrap();
        assert_eq!(result.path, "/3/search/movie");
        assert!(result.parameters.contains(&("query", "Dune".to_owned())));
        assert!(
            result
                .parameters
                .contains(&("primary_release_year", "2021".to_owned()))
        );
        search.query = Some("bad\nquery".into());
        assert!(lookup(&search, "2026-11-01").is_err());
    }

    #[test]
    fn decodes_results_and_drops_unusable_ones() {
        let value = json!({"page":1,"total_pages":3,"results":[
            {"id":1,"title":"Good","original_title":"Bon","release_date":"2026-05-01","vote_average":7.5,"vote_count":10,"poster_path":"/abc_1.jpg","genre_ids":[27],"overview":"Text"},
            {"id":2,"title":"Grown up","adult":true},
            {"id":3},
            {"id":4,"title":"Odd art","poster_path":"/../../secret.jpg"}
        ]});
        let page = decode_page(Uuid::nil(), "movie", &value, false, AdultTitles::Exclude).unwrap();
        assert_eq!(page.total_pages, 3);
        assert_eq!(page.items.len(), 2);
        assert_eq!(page.items[0].year, Some(2026));
        assert_eq!(page.items[0].original_title.as_deref(), Some("Bon"));
        assert_eq!(page.items[0].poster.as_deref(), Some("abc_1.jpg"));
        assert_eq!(page.items[1].poster, None);
    }

    #[test]
    fn restricted_kinds_browse_tagged_adult_titles() {
        let today = "2026-11-01";
        let adult = lookup(&query("adult", "new"), today).unwrap();
        assert_eq!(adult.path, "/3/discover/movie");
        for parameter in [
            ("include_adult", "true".to_owned()),
            ("with_keywords", ADULT_KEYWORDS.to_owned()),
            ("sort_by", "primary_release_date.desc".to_owned()),
            ("primary_release_date.lte", today.to_owned()),
        ] {
            assert!(adult.parameters.contains(&parameter), "{parameter:?}");
        }
        assert!(
            !adult
                .parameters
                .iter()
                .any(|(name, _)| *name == "with_release_type")
        );
        let hentai = lookup(&query("hentai", "popular"), today).unwrap();
        assert_eq!(hentai.path, "/3/discover/tv");
        for parameter in [
            ("include_adult", "true".to_owned()),
            ("with_keywords", HENTAI_KEYWORDS.to_owned()),
            ("with_genres", "16".to_owned()),
        ] {
            assert!(hentai.parameters.contains(&parameter), "{parameter:?}");
        }
        assert!(
            lookup(&query("movie", "new"), today)
                .unwrap()
                .parameters
                .contains(&("include_adult", "false".to_owned()))
        );
        let value = json!({"results":[
            {"id":1,"title":"General","adult":false},
            {"id":2,"title":"Adult","adult":true}
        ]});
        let titles = |adult| {
            decode_page(Uuid::nil(), "adult", &value, false, adult)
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
        let value = json!({"status":"Ended","episode_run_time":[42],"genres":[{"name":"Drama"}],"seasons":[
            {"season_number":0,"name":"Specials","episode_count":2},
            {"season_number":1,"name":"Season 1","episode_count":12,"air_date":"2022-09-21"},
            {"name":"Broken"}
        ]});
        let details = decode_details(&value);
        assert_eq!(details.runtime, Some(42));
        assert_eq!(details.seasons.len(), 2);
        assert_eq!(details.seasons[1].episodes, 12);
        assert_eq!(details.genres, vec!["Drama"]);
    }

    #[test]
    fn accepts_only_plain_image_file_names() {
        assert!(valid_image_file("a1_B-2.jpg"));
        for name in ["../a.jpg", "a.exe", ".jpg", "a/b.jpg", "a.jpg?x=1"] {
            assert!(!valid_image_file(name), "{name}");
        }
    }
}
