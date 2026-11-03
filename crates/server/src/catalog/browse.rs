use super::{ACCESS, ITEM_VALUE};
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
use chrono::{DateTime, Utc};
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};
use uuid::Uuid;

#[derive(Deserialize, Default, utoipa::ToSchema, utoipa::IntoParams)]
#[serde(deny_unknown_fields)]
#[into_params(parameter_in = Query)]
pub struct ItemQuery {
    #[serde(default)]
    query: String,
    library_id: Option<Uuid>,
    kind: Option<String>,
    cursor: Option<String>,
    limit: Option<u32>,
    #[serde(default)]
    favorites: bool,
    #[serde(default)]
    continue_watching: bool,
    #[serde(default)]
    group_series: bool,
}

#[derive(Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
struct Continuation {
    scope: String,
    created_at: DateTime<Utc>,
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
            "kind":input.kind,
            "favorites":input.favorites,
            "continue":input.continue_watching,
            "group_series":input.group_series,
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
        || input
            .kind
            .as_deref()
            .is_some_and(|kind| !matches!(kind, "movie" | "series" | "anime" | "music" | "adult"))
    {
        return Err(ApiError(StatusCode::BAD_REQUEST, "invalid_catalog_query"));
    }
    let scope = query_scope(&state, &identity, &input);
    let continuation = anchor(&input, &scope, &state.config.master_key)?;
    let sql = format!(
        "WITH filtered AS (SELECT i.created_at,i.id,{ITEM_VALUE} AS item FROM items i JOIN libraries l ON l.id=i.library_id LEFT JOIN progress p ON p.item_id=i.id AND p.profile_id=$2 WHERE {ACCESS} AND ($4='' OR i.search_document @@ websearch_to_tsquery('simple',$4) OR i.title ILIKE $5 OR i.metadata->>'series_title' ILIKE $5 OR i.search_aliases ILIKE $5 OR i.id IN (SELECT item_id FROM tv_episode_metadata WHERE to_tsvector('simple',search_text) @@ websearch_to_tsquery('simple',$4) OR search_text ILIKE $5)) AND ($6::uuid IS NULL OR i.library_id=$6) AND ($7::text IS NULL OR i.kind=$7) AND (NOT $8 OR EXISTS(SELECT 1 FROM favorites f WHERE f.item_id=i.id AND f.profile_id=$2)) AND (NOT $9 OR (p.position>0 AND NOT p.watched))), ranked AS (SELECT *,row_number() OVER(PARTITION BY coalesce(CASE WHEN $13 THEN item->>'series_id' END,id::text) ORDER BY created_at DESC,id DESC) AS rank FROM filtered) SELECT created_at,id,item FROM ranked WHERE rank=1 AND ($10::timestamptz IS NULL OR (created_at,id)<($10,$11)) ORDER BY created_at DESC,id DESC LIMIT $12"
    );
    let mut rows: Vec<(DateTime<Utc>, Uuid, Value)> =
        sqlx::query_as(sqlx::AssertSqlSafe(sql.as_str()))
            .bind(identity.admin)
            .bind(identity.profile_id)
            .bind(identity.unlocked)
            .bind(&input.query)
            .bind(literal_pattern(&input.query))
            .bind(input.library_id)
            .bind(&input.kind)
            .bind(input.favorites)
            .bind(input.continue_watching)
            .bind(continuation.as_ref().map(|value| value.created_at))
            .bind(continuation.as_ref().map(|value| value.id))
            .bind(i64::from(limit) + 1)
            .bind(input.group_series)
            .fetch_all(&state.db)
            .await?;
    let has_more = rows.len() > limit as usize;
    rows.truncate(limit as usize);
    let next_cursor = if let Some((created_at, id, _)) = rows.last().filter(|_| has_more) {
        Some(
            security::encrypt(
                &serde_json::to_string(&Continuation {
                    scope,
                    created_at: *created_at,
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
        "items":rows.into_iter().map(|(_,_,value)|value).collect::<Vec<_>>(),
        "next_cursor":next_cursor,
    }))
}
