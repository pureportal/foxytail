use crate::{
    AppState, auth,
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

#[derive(Deserialize, utoipa::IntoParams)]
#[serde(deny_unknown_fields)]
#[into_params(rename_all = "camelCase", parameter_in = Query)]
pub struct PlaylistQuery {
    #[serde(default)]
    #[param(max_length = 200)]
    query: String,
    #[param(max_length = 500)]
    cursor: Option<String>,
    limit: Option<u32>,
}

#[derive(Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
struct Continuation {
    scope: String,
    name: String,
    id: Uuid,
}

fn continuation(
    input: &PlaylistQuery,
    scope: &str,
    key: &[u8; 32],
) -> ApiResult<Option<Continuation>> {
    let Some(cursor) = &input.cursor else {
        return Ok(None);
    };
    let invalid = || ApiError(StatusCode::BAD_REQUEST, "invalid_cursor");
    if cursor.len() > 2048 {
        return Err(invalid());
    }
    let clear = security::decrypt(cursor, key).map_err(|_| invalid())?;
    let value: Continuation = serde_json::from_str(&clear).map_err(|_| invalid())?;
    if value.scope != scope {
        return Err(invalid());
    }
    Ok(Some(value))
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
    path = "/playlists",
    operation_id = "list_playlists",
    tag = "playlists",
    summary = "List playlists",
    description = "Lists the caller's music playlists.",
    params(PlaylistQuery),
    responses((status = 200, description = "OK", body = crate::api::models::PlaylistPage)),
    extensions(("x-pureportal" = json!({"mcp": "catalog", "area": "library", "synonyms": ["mixes", "lists"]})))
)]
pub async fn list(
    State(state): State<AppState>,
    headers: HeaderMap,
    Query(input): Query<PlaylistQuery>,
) -> ApiResult<Json<crate::api::models::PlaylistPage>> {
    let identity = auth::authenticate(&state, &headers).await?;
    let limit = input.limit.unwrap_or(50);
    if input.query.chars().count() > 200
        || input.query.chars().any(char::is_control)
        || !(1..=200).contains(&limit)
    {
        return Err(ApiError(StatusCode::BAD_REQUEST, "invalid_playlist_query"));
    }
    let scope = security::digest(
        &json!({
            "operation":"music_playlists",
            "server":state.server_id,
            "session":identity.session_id,
            "profile":identity.profile_id,
            "query":input.query,
        })
        .to_string(),
    );
    let anchor = continuation(&input, &scope, &state.config.master_key)?;
    let mut rows: Vec<(String, Uuid, Value)> = sqlx::query_as("SELECT lower(name),id,jsonb_build_object('id',id,'name',name,'revision',revision,'kind',CASE WHEN smart_rule IS NULL THEN 'manual' ELSE 'smart' END) FROM playlists WHERE profile_id=$1 AND ($2='' OR name ILIKE $3) AND ($5::uuid IS NULL OR (lower(name),id)>($4,$5)) ORDER BY lower(name),id LIMIT $6")
        .bind(identity.profile_id)
        .bind(&input.query)
        .bind(literal_pattern(&input.query))
        .bind(anchor.as_ref().map(|value| &value.name))
        .bind(anchor.as_ref().map(|value| value.id))
        .bind(i64::from(limit) + 1)
        .fetch_all(&state.db).await?;
    let has_more = rows.len() > limit as usize;
    rows.truncate(limit as usize);
    let next_cursor = rows
        .last()
        .filter(|_| has_more)
        .map(|(name, id, _)| {
            let value = serde_json::to_string(&Continuation {
                scope,
                name: name.clone(),
                id: *id,
            })
            .map_err(|_| ApiError(StatusCode::INTERNAL_SERVER_ERROR, "playlist_page_failed"))?;
            security::encrypt(&value, &state.config.master_key)
                .map_err(|_| ApiError(StatusCode::INTERNAL_SERVER_ERROR, "playlist_page_failed"))
        })
        .transpose()?;
    crate::api::response(json!({
        "items":rows.into_iter().map(|(_,_,value)| value).collect::<Vec<_>>(),
        "next_cursor":next_cursor,
    }))
}
