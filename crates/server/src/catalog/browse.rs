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
}

#[derive(Deserialize, Default, utoipa::ToSchema, utoipa::IntoParams)]
#[serde(deny_unknown_fields)]
#[into_params(parameter_in = Query)]
pub struct ItemQuery {
    #[serde(default)]
    query: String,
    library_id: Option<Uuid>,
    section: Option<CatalogSection>,
    #[serde(default)]
    sort: CatalogSort,
    cursor: Option<String>,
    limit: Option<u32>,
    #[serde(default)]
    favorites: bool,
    #[serde(default)]
    continue_watching: bool,
    #[serde(default)]
    unwatched: bool,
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

#[utoipa::path(get, path = "/api/v1/items", operation_id = "catalog_items", tag = "catalog", params(ItemQuery), responses((status = 200, body = crate::api::models::CatalogPage), (status = "default", body = crate::api::models::Error)), security(("bearer" = []), ("cookie" = [])))]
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
