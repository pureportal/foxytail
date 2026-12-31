use crate::{
    AppState,
    auth::{self, Identity},
    error::{ApiError, ApiResult},
    jobs,
};
use axum::{
    Json,
    extract::{Path, State},
    http::{HeaderMap, StatusCode},
};
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};
use uuid::Uuid;
pub(crate) mod availability;
pub mod browse;
pub mod continue_watching;
pub mod deletion;
pub(crate) mod destinations;
pub mod disks;
pub mod filters;
pub mod folders;
pub mod import;
pub mod layout;
pub mod libraries;
pub mod ordering;
pub(crate) mod removal;
pub mod removed_titles;
pub(crate) mod roots;
pub mod schedule;
pub mod sections;
pub mod title_state;
pub mod watch;

pub const ACCESS: &str = "(NOT l.protected OR $3)";
pub const AGE_ALLOWED: &str =
    "($1::integer IS NULL OR item_minimum_age(i.id,i.kind,i.external_ids)<=$1)";
pub const MOVIE_AGE_ALLOWED: &str =
    "($1::integer IS NULL OR title_minimum_age('movie',w.external_ids)<=$1)";
pub const SERIES_AGE_ALLOWED: &str =
    "($1::integer IS NULL OR title_minimum_age('tv',s.external_ids)<=$1)";
pub const EPISODE_AGE_ALLOWED: &str = "($1::integer IS NULL OR title_minimum_age('tv',(SELECT x.external_ids FROM tv_series x WHERE x.id=e.series_id))<=$1)";
pub const TARGET_AGE_ALLOWED: &str = "($1::integer IS NULL OR t.minimum_age<=$1)";
pub const BOOK_AGE_ALLOWED: &str = "($1::integer IS NULL OR b.category='children')";
pub(crate) const ITEM_VALUE: &str = "jsonb_build_object(
    'id',i.id,
    'series_id',(SELECT e.series_id FROM tv_episode_items m JOIN tv_episodes e ON e.id=m.episode_id WHERE m.item_id=i.id ORDER BY e.id LIMIT 1),
    'episode_id',(SELECT m.episode_id FROM tv_episode_items m WHERE m.item_id=i.id ORDER BY m.episode_id LIMIT 1),
    'movie_id',(SELECT m.movie_id FROM movie_items m WHERE m.item_id=i.id),
    'release_id',(SELECT t.release_id FROM music_tracks t WHERE t.item_id=i.id),
    'title',i.title,'kind',i.kind,'library_id',l.id,'protected',l.protected,
    'category',item_category(i.id,i.kind),
    'metadata',i.metadata-'episode_details'-'episode_members','external_ids',i.external_ids,
    'available',l.available AND EXISTS(SELECT 1 FROM media_files f WHERE f.item_id=i.id AND f.available),
    'position',coalesce(p.position,0),'duration',coalesce(p.duration,0),
    'watched',coalesce(p.watched,false),'revision',coalesce(p.revision,0),
    'favorite',EXISTS(SELECT 1 FROM favorites f WHERE f.item_id=i.id AND f.profile_id=$2),
    'artwork',(SELECT jsonb_build_object('kind',a.target_kind,'id',a.target_id,
        'fingerprint',a.fingerprint,'backdrop_fingerprint',a.backdrop_fingerprint)
        FROM (
            SELECT 'item' AS target_kind,i.id AS target_id
            UNION SELECT 'series',e.series_id FROM tv_episode_items m
                JOIN tv_episodes e ON e.id=m.episode_id WHERE m.item_id=i.id
            UNION SELECT 'movie',m.movie_id FROM movie_items m WHERE m.item_id=i.id
            UNION SELECT 'release',t.release_id FROM music_tracks t WHERE t.item_id=i.id
            UNION SELECT CASE WHEN c.series_id IS NULL THEN 'movie' ELSE 'series' END,
                coalesce(c.series_id,m.movie_id) FROM catalog_imports c
                LEFT JOIN movie_items m ON m.item_id=c.item_id WHERE c.item_id=i.id
        ) targets
        JOIN artwork_links a ON a.target_kind=targets.target_kind AND a.target_id=targets.target_id
        JOIN artwork_blobs b ON b.library_id=a.library_id AND b.fingerprint=a.fingerprint
        WHERE a.library_id=l.id AND b.ready AND NOT EXISTS(SELECT 1 FROM artwork_selections s
            WHERE s.target_kind='item' AND s.target_id=i.id AND s.mode='none')
        ORDER BY (a.target_kind='item') DESC LIMIT 1))";
pub async fn authorize_item(state: &AppState, identity: &Identity, id: Uuid) -> ApiResult<Value> {
    let sql = format!(
        "SELECT {ITEM_VALUE} FROM items i JOIN libraries l ON l.id=i.library_id LEFT JOIN progress p ON p.item_id=i.id AND p.profile_id=$2 WHERE {ACCESS} AND {AGE_ALLOWED} AND i.id=$4"
    );
    sqlx::query_scalar(sqlx::AssertSqlSafe(sql.as_str()))
        .bind(identity.age_limit)
        .bind(identity.profile_id)
        .bind(identity.unlocked)
        .bind(id)
        .fetch_optional(&state.db)
        .await?
        .ok_or(ApiError(StatusCode::NOT_FOUND, "unavailable"))
}
#[utoipa::path(
    post,
    path = "/libraries/{id}/scan",
    operation_id = "scan_library",
    tag = "libraries",
    summary = "Scan a library",
    description = "Looks for new, changed and removed files in a library's folders.",
    params(("id" = Uuid, Path)),
    responses((status = 200, description = "OK", body = crate::api::models::JobId)),
    extensions(("x-pureportal" = json!({"mcp": "catalog", "area": "library", "synonyms": ["rescan", "refresh library", "find new files"]})))
)]
pub async fn scan(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(id): Path<Uuid>,
) -> ApiResult<Json<crate::api::models::JobId>> {
    auth::authenticate(&state, &headers)
        .await?
        .require_admin()?;
    let exists: bool = sqlx::query_scalar("SELECT EXISTS(SELECT 1 FROM libraries WHERE id=$1)")
        .bind(id)
        .fetch_one(&state.db)
        .await?;
    if !exists {
        return Err(ApiError(StatusCode::NOT_FOUND, "unavailable"));
    }
    let job = jobs::enqueue(
        &state,
        "scan",
        json!({"library_id":id}),
        format!("scan:{id}"),
    )
    .await?;
    crate::api::response(json!({"job_id":job}))
}
#[utoipa::path(
    get,
    path = "/items/{id}",
    operation_id = "get_item",
    tag = "items",
    summary = "Get a title",
    description = "Returns one library item, such as a movie, episode, track or book, with its metadata, artwork, watch progress and files.",
    params(("id" = Uuid, Path)),
    responses((status = 200, description = "OK", body = crate::api::models::Item)),
    extensions(("x-pureportal" = json!({"mcp": "tool", "area": "library", "synonyms": ["details", "movie", "episode", "track", "book"]})))
)]
pub async fn item(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(id): Path<Uuid>,
) -> ApiResult<Json<crate::api::models::Item>> {
    let identity = auth::authenticate(&state, &headers).await?;
    crate::api::response(authorize_item(&state, &identity, id).await?)
}
#[derive(Deserialize, utoipa::ToSchema)]
#[schema(rename_all = "camelCase")]
pub struct MetadataEdit {
    #[schema(max_length = 300)]
    title: String,
    metadata: Value,
    #[schema(schema_with = crate::api::labels)]
    locked_fields: Vec<String>,
}
#[utoipa::path(
    patch,
    path = "/items/{id}",
    operation_id = "update_item",
    tag = "items",
    summary = "Edit a title's metadata",
    description = "Changes metadata fields of a library item, such as title, year or overview. Edited fields keep their value until reset with `delete_metadata_override`.",
    params(("id" = Uuid, Path)),
    request_body = MetadataEdit,
    responses((status = 200, description = "OK", body = crate::api::models::Item)),
    extensions(("x-pureportal" = json!({"mcp": "catalog", "area": "library", "synonyms": ["rename", "correct", "fix metadata"]})))
)]
pub async fn edit_item(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(id): Path<Uuid>,
    Json(input): Json<MetadataEdit>,
) -> ApiResult<Json<crate::api::models::Item>> {
    let identity = auth::authenticate(&state, &headers).await?;
    identity.require_admin()?;
    let item = authorize_item(&state, &identity, id).await?;
    if item["kind"] == "music" {
        crate::music::metadata::validate(&input.metadata)
            .map_err(|_| ApiError(StatusCode::BAD_REQUEST, "invalid_music_metadata"))?;
    }
    if item["kind"] == "movie" {
        crate::movies::local::validate(&input.metadata)
            .map_err(|_| ApiError(StatusCode::BAD_REQUEST, "invalid_movie_metadata"))?;
    }
    if matches!(item["kind"].as_str(), Some("series" | "anime")) {
        crate::television::numbering::members(&input.metadata)
            .map_err(|_| ApiError(StatusCode::BAD_REQUEST, "invalid_television_metadata"))?;
        crate::television::validate_episode_metadata(&input.metadata)
            .map_err(|_| ApiError(StatusCode::BAD_REQUEST, "invalid_television_metadata"))?;
    }
    if input.title.trim().is_empty()
        || input.title.len() > 300
        || !input.metadata.is_object()
        || input.locked_fields.len() > 64
        || input.locked_fields.iter().any(|field| {
            field.is_empty()
                || field.len() > 64
                || !field
                    .bytes()
                    .all(|byte| byte.is_ascii_alphanumeric() || byte == b'_')
        })
        || input.metadata.as_object().is_some_and(|fields| {
            fields.len() > 64
                || fields.contains_key("title")
                || fields.keys().any(|field| {
                    field.is_empty()
                        || field.len() > 64
                        || !field
                            .bytes()
                            .all(|byte| byte.is_ascii_alphanumeric() || byte == b'_')
                })
        })
    {
        return Err(ApiError(StatusCode::BAD_REQUEST, "invalid_metadata"));
    }
    let mut tx = state.db.begin().await?;
    crate::metadata::edit(
        &mut tx,
        id,
        input.title,
        input.metadata,
        None,
        input.locked_fields,
    )
    .await
    .map_err(|_| ApiError(StatusCode::INTERNAL_SERVER_ERROR, "metadata_update_failed"))?;
    tx.commit().await?;
    crate::api::response(authorize_item(&state, &identity, id).await?)
}
#[utoipa::path(
    put,
    path = "/items/{id}/favorite",
    operation_id = "add_favorite",
    tag = "items",
    summary = "Mark a title as favorite",
    description = "Adds a library item to the caller's favorites.",
    params(("id" = Uuid, Path)),
    responses((status = 200, description = "OK", body = crate::catalog::Favorite)),
    extensions(("x-pureportal" = json!({"mcp": "catalog", "area": "library", "synonyms": ["like", "star", "heart"]})))
)]
pub async fn favorite(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(id): Path<Uuid>,
) -> ApiResult<Json<Favorite>> {
    let identity = auth::authenticate(&state, &headers).await?;
    authorize_item(&state, &identity, id).await?;
    sqlx::query("INSERT INTO favorites VALUES($1,$2) ON CONFLICT DO NOTHING")
        .bind(identity.profile_id)
        .bind(id)
        .execute(&state.db)
        .await?;
    Ok(Json(Favorite { item_id: id }))
}
#[utoipa::path(
    delete,
    path = "/items/{id}/favorite",
    operation_id = "remove_favorite",
    tag = "items",
    summary = "Remove a title from favorites",
    description = "Removes a library item from the caller's favorites.",
    params(("id" = Uuid, Path)),
    responses((status = 204, description = "No Content")),
    extensions(("x-pureportal" = json!({"mcp": "catalog", "area": "library", "synonyms": ["unlike", "unstar"]})))
)]
pub async fn unfavorite(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(id): Path<Uuid>,
) -> ApiResult<StatusCode> {
    let identity = auth::authenticate(&state, &headers).await?;
    sqlx::query("DELETE FROM favorites WHERE profile_id=$1 AND item_id=$2")
        .bind(identity.profile_id)
        .bind(id)
        .execute(&state.db)
        .await?;
    Ok(StatusCode::NO_CONTENT)
}
#[derive(Deserialize, Serialize, utoipa::ToSchema)]
#[schema(rename_all = "camelCase")]
pub struct Watched {
    watched: bool,
}

#[derive(Serialize, utoipa::ToSchema)]
#[schema(rename_all = "camelCase")]
pub struct Favorite {
    pub item_id: Uuid,
}
#[utoipa::path(
    put,
    path = "/items/{id}/watched",
    operation_id = "mark_watched",
    tag = "items",
    summary = "Mark a title watched or unwatched",
    description = "Sets whether the caller has watched, heard or read a library item, which also clears or completes its progress.",
    params(("id" = Uuid, Path)),
    request_body = Watched,
    responses((status = 200, description = "OK", body = crate::catalog::Watched)),
    extensions(("x-pureportal" = json!({"mcp": "catalog", "area": "library", "synonyms": ["seen", "unseen", "finished", "played"]})))
)]
pub async fn watched(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(id): Path<Uuid>,
    Json(input): Json<Watched>,
) -> ApiResult<Json<Watched>> {
    let identity = auth::authenticate(&state, &headers).await?;
    authorize_item(&state, &identity, id).await?;
    sqlx::query("INSERT INTO progress(profile_id,item_id,watched) VALUES($1,$2,$3) ON CONFLICT(profile_id,item_id) DO UPDATE SET watched=$3,revision=progress.revision+1,updated_at=now()").bind(identity.profile_id).bind(id).bind(input.watched).execute(&state.db).await?;
    Ok(Json(input))
}
