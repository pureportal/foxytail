pub mod images;
mod library;
pub mod people;
pub(crate) mod titles;

use super::{adapters, details::TitleDetails, transport};
use crate::{
    AppState, auth,
    books::models::BookCategory,
    error::{ApiError, ApiResult},
    integrations::{self, Integration},
};
use axum::{
    Json,
    extract::{Query, State},
    http::{HeaderMap, StatusCode},
};
use pureportal_api::cursor::Page;
use pureportal_api::cursor::{decode_cursor, encode_cursor};
use serde::{Deserialize, Deserializer, Serialize};
use serde_json::Value;
use uuid::Uuid;

const MAX_SEARCH_LOCALES: usize = 3;

#[derive(Debug, Default, Deserialize, utoipa::IntoParams)]
#[into_params(rename_all = "camelCase", parameter_in = Query)]
pub struct DiscoverQuery {
    #[param(max_length = 40)]
    pub kind: String,
    pub category: Option<BookCategory>,
    #[param(max_length = 40)]
    pub list: Option<String>,
    #[param(max_length = 200)]
    pub query: Option<String>,
    #[param(max_length = 200)]
    pub genre: Option<String>,
    #[param(max_length = 200)]
    pub keyword: Option<String>,
    pub year: Option<u16>,
    #[param(max_length = 40)]
    pub sort: Option<String>,
    #[param(max_length = 35)]
    pub language: Option<String>,
    #[param(max_length = 200)]
    pub locales: Option<String>,
    #[serde(default, deserialize_with = "page_cursor")]
    #[param(value_type = Option<String>, max_length = 100)]
    pub cursor: Option<u32>,
}

fn page_cursor<'de, D: Deserializer<'de>>(deserializer: D) -> Result<Option<u32>, D::Error> {
    let cursor = Option::<String>::deserialize(deserializer)?;
    decode_cursor(cursor.as_deref()).map_err(|_| serde::de::Error::custom("invalid cursor"))
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(crate) enum List {
    Trending,
    Popular,
    New,
    Upcoming,
    TopRated,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(crate) enum Sort {
    Popular,
    Rating,
    Newest,
}

fn phrase(value: Option<&str>) -> Result<Option<&str>, &'static str> {
    let Some(text) = value.map(str::trim).filter(|text| !text.is_empty()) else {
        return Ok(None);
    };
    if text.chars().count() > 200 || text.chars().any(char::is_control) {
        return Err("invalid_discover_query");
    }
    Ok(Some(text))
}

impl DiscoverQuery {
    pub(crate) fn search(&self) -> Result<Option<&str>, &'static str> {
        phrase(self.query.as_deref())
    }

    pub(crate) fn keyword(&self) -> Result<Option<&str>, &'static str> {
        phrase(self.keyword.as_deref())
    }

    pub(crate) fn list(&self) -> Result<List, &'static str> {
        match self.list.as_deref().unwrap_or("trending") {
            "trending" => Ok(List::Trending),
            "popular" => Ok(List::Popular),
            "new" => Ok(List::New),
            "upcoming" => Ok(List::Upcoming),
            "top_rated" => Ok(List::TopRated),
            _ => Err("invalid_discover_list"),
        }
    }

    pub(crate) fn sort(&self) -> Result<Option<Sort>, &'static str> {
        match self.sort.as_deref() {
            None => Ok(None),
            Some("popular") => Ok(Some(Sort::Popular)),
            Some("rating") => Ok(Some(Sort::Rating)),
            Some("newest") => Ok(Some(Sort::Newest)),
            Some(_) => Err("invalid_discover_sort"),
        }
    }

    pub(crate) fn language(&self) -> Result<Option<&str>, &'static str> {
        match self.language.as_deref() {
            None => Ok(None),
            Some(language)
                if language.len() == 2
                    && language.bytes().all(|byte| byte.is_ascii_lowercase()) =>
            {
                Ok(Some(language))
            }
            Some(_) => Err("invalid_discover_language"),
        }
    }

    pub(crate) fn search_locales(&self) -> Result<Vec<&str>, &'static str> {
        let mut languages = vec!["en".to_owned()];
        let mut locales = Vec::new();
        for locale in self
            .locales
            .as_deref()
            .unwrap_or_default()
            .split(',')
            .map(str::trim)
            .filter(|locale| !locale.is_empty())
        {
            if crate::metadata::providers::validate_locale(locale).is_err() {
                return Err("invalid_discover_locale");
            }
            let language = locale
                .split('-')
                .next()
                .unwrap_or_default()
                .to_ascii_lowercase();
            if !languages.contains(&language) && locales.len() < MAX_SEARCH_LOCALES {
                languages.push(language);
                locales.push(locale);
            }
        }
        Ok(locales)
    }

    pub(crate) fn page(&self) -> u32 {
        self.cursor.unwrap_or(1).max(1)
    }
}

#[derive(Clone, Serialize, Deserialize, utoipa::ToSchema)]
#[schema(rename_all = "camelCase")]
pub struct DiscoverRequest {
    pub id: Uuid,
    pub status: String,
    #[serde(default)]
    pub languages: Vec<String>,
}

#[derive(Clone, Serialize, Deserialize, utoipa::ToSchema)]
#[schema(rename_all = "camelCase")]
pub struct DiscoverVersion {
    pub resolution: u16,
    pub held: bool,
    #[serde(default)]
    pub request: Option<DiscoverRequest>,
}

#[derive(Serialize, Deserialize, utoipa::ToSchema)]
#[schema(rename_all = "camelCase")]
pub struct DiscoverItem {
    pub id: String,
    pub entity: String,
    pub kind: String,
    pub title: String,
    pub original_title: Option<String>,
    pub creators: Vec<String>,
    pub format: Option<String>,
    pub year: Option<u16>,
    pub release_date: Option<String>,
    #[schema(schema_with = crate::api::untrusted_optional_text)]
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
    pub library_id: Option<Uuid>,
    #[serde(default)]
    pub request: Option<DiscoverRequest>,
    #[serde(default)]
    pub library_languages: Vec<String>,
    #[serde(default)]
    pub versions: Vec<DiscoverVersion>,
}

impl DiscoverItem {
    pub(crate) fn new(id: String, entity: &str, kind: &str, title: String) -> Self {
        Self {
            id,
            entity: entity.to_owned(),
            kind: kind.to_owned(),
            title,
            original_title: None,
            creators: Vec::new(),
            format: None,
            year: None,
            release_date: None,
            overview: None,
            rating: None,
            votes: 0,
            poster: None,
            backdrop: None,
            genres: Vec::new(),
            original_language: None,
            in_library: false,
            library_id: None,
            request: None,
            library_languages: Vec::new(),
            versions: Vec::new(),
        }
    }
}

#[derive(Serialize, Deserialize, utoipa::ToSchema)]
#[schema(rename_all = "camelCase")]
pub struct DiscoverPage {
    pub integration_id: Uuid,
    pub items: Vec<DiscoverItem>,
    pub next_cursor: Option<String>,
}

impl DiscoverPage {
    pub(crate) fn new(
        integration_id: Uuid,
        items: Vec<DiscoverItem>,
        page: u32,
        total_pages: u32,
    ) -> Self {
        Self {
            integration_id,
            items,
            next_cursor: (page < total_pages).then(|| encode_cursor(&(page + 1))),
        }
    }
}

#[derive(Serialize, Deserialize, utoipa::ToSchema)]
#[schema(rename_all = "camelCase")]
pub struct DiscoverGenre {
    pub id: String,
    pub name: String,
}

#[derive(Serialize, Deserialize, utoipa::ToSchema)]
#[schema(rename_all = "camelCase")]
pub struct DiscoverSeason {
    pub number: u32,
    pub name: String,
    pub episodes: u32,
    pub air_date: Option<String>,
}

#[derive(Serialize, Deserialize, utoipa::ToSchema)]
#[schema(rename_all = "camelCase")]
pub struct DiscoverDetails {
    pub integration_id: Uuid,
    pub item: Option<DiscoverItem>,
    pub title: TitleDetails,
    pub pages: Option<u32>,
    pub volumes: Option<u32>,
    pub seasons: Vec<DiscoverSeason>,
    pub languages: Vec<String>,
    pub similar: Vec<DiscoverItem>,
}

#[derive(Debug, Deserialize, utoipa::IntoParams)]
#[into_params(rename_all = "camelCase", parameter_in = Query)]
pub struct DetailsQuery {
    #[param(max_length = 40)]
    pub kind: String,
    pub category: Option<BookCategory>,
    #[param(max_length = 100)]
    pub id: String,
}

#[derive(Debug, Deserialize, utoipa::IntoParams)]
#[into_params(rename_all = "camelCase", parameter_in = Query)]
pub struct GenreQuery {
    #[param(max_length = 40)]
    pub kind: String,
    pub category: Option<BookCategory>,
}

pub(crate) fn text(value: &Value) -> Option<String> {
    value
        .as_str()
        .map(str::trim)
        .filter(|text| !text.is_empty() && text.len() <= 300 && !text.chars().any(char::is_control))
        .map(str::to_owned)
}

pub(crate) fn bad_request(code: &'static str) -> ApiError {
    ApiError(StatusCode::BAD_REQUEST, code)
}

pub(crate) fn total_pages(page: u32, more: bool) -> u32 {
    if more { page + 1 } else { page }
}

pub(crate) fn patch_details(integration_id: Uuid, fields: &Value) -> DiscoverDetails {
    let count = |name: &str| {
        fields[name]
            .as_u64()
            .and_then(|count| u32::try_from(count).ok())
    };
    DiscoverDetails {
        integration_id,
        item: None,
        title: TitleDetails {
            overview: fields["overview"].as_str().map(str::to_owned),
            genres: fields["genres"]
                .as_array()
                .into_iter()
                .flatten()
                .filter_map(text)
                .take(8)
                .collect(),
            ..TitleDetails::default()
        },
        pages: count("pages"),
        volumes: count("volume_count"),
        seasons: Vec::new(),
        similar: Vec::new(),
        languages: fields["languages"]
            .as_array()
            .into_iter()
            .flatten()
            .filter_map(text)
            .collect(),
    }
}

pub(crate) async fn tmdb_integration(state: &AppState) -> ApiResult<Integration> {
    sqlx::query_as("SELECT id,kind,base_url,encrypted_secret,options FROM integrations WHERE kind='tmdb' AND enabled ORDER BY name,id LIMIT 1")
        .fetch_optional(&state.db)
        .await?
        .ok_or(ApiError(StatusCode::CONFLICT, "discover_unavailable"))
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

#[utoipa::path(
    get,
    path = "/featured-titles",
    operation_id = "discover_titles",
    tag = "discover",
    summary = "Browse titles to request",
    description = "Lists trending, popular, new, upcoming or top-rated movies, series, books and comics from the metadata providers, or titles matching a genre, keyword, year or text. Each title says whether it is already in the library or requested.",
    params(DiscoverQuery),
    responses((status = 200, description = "OK", body = DiscoverPage)),
    extensions(("x-pureportal" = json!({"mcp": "tool", "area": "requests", "synonyms": ["trending", "popular", "browse", "explore"], "openWorld": true})))
)]
pub async fn browse(
    State(state): State<AppState>,
    headers: HeaderMap,
    Query(input): Query<DiscoverQuery>,
) -> ApiResult<Json<DiscoverPage>> {
    let identity = auth::authenticate(&state, &headers).await?;
    identity.require_grown_up()?;
    let page = match input.kind.as_str() {
        "books" => crate::books::discover::browse(&state, &identity, &input).await?,
        "music" => crate::music::discover::browse(&state, &identity, &input).await?,
        _ => titles::browse(&state, &identity, &input).await?,
    };
    Ok(Json(page))
}

#[utoipa::path(
    get,
    path = "/title-details",
    operation_id = "get_title_details",
    tag = "discover",
    summary = "Get details of a title to request",
    description = "Returns the description, cast, crew, tags, ratings, trailer, seasons and similar titles of a title from `discover_titles`.",
    params(DetailsQuery),
    responses((status = 200, description = "OK", body = DiscoverDetails)),
    extensions(("x-pureportal" = json!({"mcp": "catalog", "area": "requests", "openWorld": true})))
)]
pub async fn details(
    State(state): State<AppState>,
    headers: HeaderMap,
    Query(input): Query<DetailsQuery>,
) -> ApiResult<Json<DiscoverDetails>> {
    let identity = auth::authenticate(&state, &headers).await?;
    identity.require_grown_up()?;
    let details = match input.kind.as_str() {
        "books" => crate::books::discover::details(&state, &input).await?,
        "music" => crate::music::discover::details(&state, &input).await?,
        _ => titles::details(&state, &identity, &input).await?,
    };
    Ok(Json(details))
}

#[utoipa::path(
    get,
    path = "/genres",
    operation_id = "list_genres",
    tag = "discover",
    summary = "List genres to browse",
    description = "Lists the genres `discover_titles` can filter by for a kind of title.",
    params(crate::metadata::discover::GenreQuery, crate::api::Pagination),
    responses((status = 200, description = "OK", body = Page<DiscoverGenre>)),
    extensions(("x-pureportal" = json!({"mcp": "catalog", "area": "requests", "openWorld": true})))
)]
pub async fn genres(
    State(state): State<AppState>,
    headers: HeaderMap,
    Query(input): Query<GenreQuery>,
    Query(page): Query<crate::api::Pagination>,
) -> ApiResult<Json<Page<DiscoverGenre>>> {
    let identity = auth::authenticate(&state, &headers).await?;
    identity.require_grown_up()?;
    let genres = match input.kind.as_str() {
        "books" => crate::books::discover::genres(input.category.unwrap_or(BookCategory::Book)),
        "music" => Vec::new(),
        _ => titles::genres(&state, &identity, &input.kind).await?,
    };
    Ok(Json(page.apply(genres, |genre| genre.id.clone())?))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn shared_query_parts_are_validated() {
        let mut input = DiscoverQuery {
            kind: "books".into(),
            query: Some("  Dune ".into()),
            ..Default::default()
        };
        assert_eq!(input.search(), Ok(Some("Dune")));
        assert_eq!(input.list(), Ok(List::Trending));
        input.query = Some("bad\nquery".into());
        assert!(input.search().is_err());
        input.list = Some("top_rated".into());
        assert_eq!(input.list(), Ok(List::TopRated));
        input.list = Some("secret".into());
        assert!(input.list().is_err());
        input.sort = Some("soonest".into());
        assert!(input.sort().is_err());
        input.language = Some("German".into());
        assert!(input.language().is_err());
        input.language = Some("de".into());
        assert_eq!(input.language(), Ok(Some("de")));
        assert_eq!(input.search_locales(), Ok(Vec::new()));
        input.locales = Some("de-DE, de,en-US,en,fr,es,it,pt".into());
        assert_eq!(input.search_locales(), Ok(vec!["de-DE", "fr", "es"]));
        input.locales = Some("de DE".into());
        assert!(input.search_locales().is_err());
        assert_eq!(total_pages(3, true), 4);
        assert_eq!(total_pages(3, false), 3);
    }
}
