mod query;
use crate::{
    AppState,
    auth::{self, Identity},
    error::{ApiError, ApiResult},
    security,
};
use axum::{
    Json,
    extract::{Query, State},
    http::{HeaderMap, StatusCode},
};
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};
use uuid::Uuid;

#[derive(Clone, Copy, Deserialize, Serialize, utoipa::ToSchema)]
pub enum CatalogSection {
    #[serde(rename = "movies")]
    Movies,
    #[serde(rename = "movies/tv")]
    MoviesTv,
    #[serde(rename = "movies/anime")]
    MoviesAnime,
    #[serde(rename = "series")]
    Series,
    #[serde(rename = "series/tv")]
    SeriesTv,
    #[serde(rename = "series/anime")]
    SeriesAnime,
    #[serde(rename = "books")]
    Books,
    #[serde(rename = "music")]
    Music,
    #[serde(rename = "adult")]
    Adult,
}

#[derive(Clone, Copy, Default, Deserialize, Serialize, utoipa::ToSchema)]
#[serde(rename_all = "snake_case")]
pub enum CatalogSort {
    #[default]
    Added,
    Title,
    Year,
    /// The order of the watchlist or collection that the titles are filtered by.
    Listed,
}

#[derive(Deserialize, Default, utoipa::ToSchema, utoipa::IntoParams)]
#[schema(rename_all = "camelCase")]
#[serde(deny_unknown_fields)]
#[into_params(rename_all = "camelCase", parameter_in = Query)]
pub struct ItemQuery {
    #[serde(default)]
    #[param(max_length = 200)]
    query: String,
    library_id: Option<Uuid>,
    #[param(inline)]
    section: Option<CatalogSection>,
    #[serde(default)]
    #[param(inline)]
    sort: CatalogSort,
    #[param(max_length = 500)]
    cursor: Option<String>,
    limit: Option<u32>,
    #[serde(default)]
    favorites: bool,
    #[serde(default)]
    continue_watching: bool,
    #[serde(default)]
    unwatched: bool,
    #[serde(default)]
    watchlist: bool,
    collection_id: Option<Uuid>,
    /// One entry per series, movie or album instead of one entry per item: titled with its own name, represented by its newest episode, file or track, with `groupSize` counting the matching items it stands for.
    #[serde(default)]
    group_titles: bool,
}

#[derive(Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
struct Continuation {
    scope: String,
    number: f64,
    text: String,
    id: Uuid,
}

fn query_scope(state: &AppState, identity: &Identity, input: &ItemQuery) -> String {
    security::digest(
        &json!({
            "operation":"catalog_items",
            "server":state.server_id,
            "session":identity.session_id,
            "profile":identity.profile_id,
            "admin":identity.admin,
            "protected_access":identity.unlocked,
            "unlocked":identity.unlocked_until,
            "query":input.query,
            "library":input.library_id,
            "section":input.section,
            "sort":input.sort,
            "favorites":input.favorites,
            "continue":input.continue_watching,
            "unwatched":input.unwatched,
            "watchlist":input.watchlist,
            "collection":input.collection_id,
            "group_titles":input.group_titles,
        })
        .to_string(),
    )
}

fn anchor(input: &ItemQuery, scope: &str, key: &[u8; 32]) -> ApiResult<Option<Continuation>> {
    let Some(cursor) = &input.cursor else {
        return Ok(None);
    };
    let invalid = || ApiError(StatusCode::BAD_REQUEST, "invalid_cursor");
    if cursor.len() > 1024 {
        return Err(invalid());
    }
    let clear = security::decrypt(cursor, key).map_err(|_| invalid())?;
    let continuation: Continuation = serde_json::from_str(&clear).map_err(|_| invalid())?;
    if continuation.scope != scope {
        return Err(invalid());
    }
    Ok(Some(continuation))
}

fn literal_pattern(query: &str) -> String {
    let mut pattern = String::from("%");
    for character in query.chars() {
        if matches!(character, '%' | '_' | '\\') {
            pattern.push('\\');
        }
        pattern.push(character);
    }
    pattern.push('%');
    pattern
}

#[utoipa::path(
    get,
    path = "/items",
    operation_id = "search_library",
    tag = "items",
    summary = "Search the library",
    description = "Searches and browses the household library: movies, series, episodes, music, books and comics. `query` matches every known title and tolerates typos; filter by library or section, show only favorites or titles in progress, and sort by title, date added or release. Use `get_item` for one title and `find_titles` for titles the library does not have.",
    params(ItemQuery),
    responses((status = 200, description = "OK", body = crate::api::models::CatalogPage)),
    extensions(("x-pureportal" = json!({"mcp": "tool", "area": "library", "synonyms": ["find", "browse", "catalogue", "what do we have", "movies", "shows"]})))
)]
pub async fn items(
    State(state): State<AppState>,
    headers: HeaderMap,
    Query(input): Query<ItemQuery>,
) -> ApiResult<Json<crate::api::models::CatalogPage>> {
    let identity = auth::authenticate(&state, &headers).await?;
    let limit = input.limit.unwrap_or(50);
    if input.query.chars().count() > 200
        || input.query.chars().any(char::is_control)
        || !(1..=200).contains(&limit)
    {
        return Err(ApiError(StatusCode::BAD_REQUEST, "invalid_catalog_query"));
    }
    let scope = query_scope(&state, &identity, &input);
    let continuation = anchor(&input, &scope, &state.config.master_key)?;
    let sql = query::page(input.group_titles, input.section, input.sort);
    let mut rows: Vec<(f64, String, Uuid, Value)> =
        sqlx::query_as(sqlx::AssertSqlSafe(sql.as_str()))
            .bind(identity.age_limit)
            .bind(identity.profile_id)
            .bind(identity.unlocked)
            .bind(&input.query)
            .bind(literal_pattern(&input.query))
            .bind(input.library_id)
            .bind(input.favorites)
            .bind(input.continue_watching)
            .bind(input.unwatched)
            .bind(continuation.as_ref().map(|value| value.number))
            .bind(continuation.as_ref().map(|value| value.text.as_str()))
            .bind(continuation.as_ref().map(|value| value.id))
            .bind(i64::from(limit) + 1)
            .bind(input.watchlist)
            .bind(input.collection_id)
            .fetch_all(&state.db)
            .await?;
    let has_more = rows.len() > limit as usize;
    rows.truncate(limit as usize);
    let next_cursor = if let Some((number, text, id, _)) = rows.last().filter(|_| has_more) {
        Some(
            security::encrypt(
                &serde_json::to_string(&Continuation {
                    scope,
                    number: *number,
                    text: text.clone(),
                    id: *id,
                })
                .map_err(|_| ApiError(StatusCode::INTERNAL_SERVER_ERROR, "catalog_page_failed"))?,
                &state.config.master_key,
            )
            .map_err(|_| ApiError(StatusCode::INTERNAL_SERVER_ERROR, "catalog_page_failed"))?,
        )
    } else {
        None
    };
    crate::api::response(json!({
        "items":rows.into_iter().map(|(_,_,_,value)|value).collect::<Vec<_>>(),
        "next_cursor":next_cursor,
    }))
}
