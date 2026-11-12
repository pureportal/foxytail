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
use serde::Deserialize;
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
pub(crate) mod roots;
pub mod schedule;
pub mod sections;
pub mod title_state;
pub mod watch;

pub const ACCESS: &str = "((NOT l.protected AND ($1 OR EXISTS(SELECT 1 FROM library_grants g WHERE g.library_id=l.id AND g.profile_id=$2))) OR (l.protected AND $3 AND EXISTS(SELECT 1 FROM library_grants g WHERE g.library_id=l.id AND g.profile_id=$2)))";
pub(crate) const ITEM_VALUE: &str = "jsonb_build_object(
    'id',i.id,
    'series_id',(SELECT e.series_id FROM tv_episode_items m JOIN tv_episodes e ON e.id=m.episode_id WHERE m.item_id=i.id ORDER BY e.id LIMIT 1),
    'title',i.title,'kind',i.kind,'library_id',l.id,'protected',l.protected,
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
            UNION SELECT CASE WHEN c.series_id IS NULL THEN 'movie' ELSE 'series' END,
                coalesce(c.series_id,m.movie_id) FROM catalog_imports c
                LEFT JOIN movie_items m ON m.item_id=c.item_id WHERE c.item_id=i.id
        ) targets
        JOIN artwork_links a ON a.target_kind=targets.target_kind AND a.target_id=targets.target_id
        JOIN artwork_blobs b ON b.library_id=a.library_id AND b.fingerprint=a.fingerprint
        WHERE a.library_id=l.id AND b.ready AND (a.credit IS NULL OR NOT l.protected)
        ORDER BY (a.target_kind='item') DESC LIMIT 1))";
pub async fn authorize_item(state: &AppState, identity: &Identity, id: Uuid) -> ApiResult<Value> {
    let sql = format!(
        "SELECT {ITEM_VALUE} FROM items i JOIN libraries l ON l.id=i.library_id LEFT JOIN progress p ON p.item_id=i.id AND p.profile_id=$2 WHERE {ACCESS} AND i.id=$4"
    );
    sqlx::query_scalar(sqlx::AssertSqlSafe(sql.as_str()))
        .bind(identity.admin)
        .bind(identity.profile_id)
        .bind(identity.unlocked)
        .bind(id)
        .fetch_optional(&state.db)
        .await?
        .ok_or(ApiError(StatusCode::NOT_FOUND, "unavailable"))
}
#[derive(Deserialize, utoipa::ToSchema)]
pub struct GrantInput {
    account_id: Uuid,
    allow: bool,
}
#[utoipa::path(put, path = "/api/v1/libraries/{id}/grants", operation_id = "catalog_grant", tag = "catalog", request_body = GrantInput, params(("id" = Uuid, Path)), responses((status = 204), (status = "default", body = crate::api::models::Error)), security(("bearer" = []), ("cookie" = [], "csrf" = [])))]
pub async fn grant(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(id): Path<Uuid>,
    Json(input): Json<GrantInput>,
) -> ApiResult<StatusCode> {
    auth::authenticate(&state, &headers)
        .await?
        .require_settings()?;
    if input.allow {
        let eligible:bool=sqlx::query_scalar("SELECT EXISTS(SELECT 1 FROM libraries l,accounts a WHERE l.id=$1 AND a.id=$2 AND (NOT l.protected OR a.adult))").bind(id).bind(input.account_id).fetch_one(&state.db).await?;
        if !eligible {
            return Err(ApiError(StatusCode::BAD_REQUEST, "invalid_grant"));
        }
        sqlx::query("INSERT INTO library_grants(library_id,profile_id) SELECT $1,id FROM profiles WHERE account_id=$2 ON CONFLICT DO NOTHING")
            .bind(id)
            .bind(input.account_id)
            .execute(&state.db)
            .await?;
    } else {
        sqlx::query("DELETE FROM library_grants WHERE library_id=$1 AND profile_id=(SELECT id FROM profiles WHERE account_id=$2)")
            .bind(id)
            .bind(input.account_id)
            .execute(&state.db)
            .await?;
    }
    Ok(StatusCode::NO_CONTENT)
}
#[utoipa::path(post, path = "/api/v1/libraries/{id}/scan", operation_id = "catalog_scan", tag = "catalog", params(("id" = Uuid, Path)), responses((status = 200, body = crate::api::models::JobId), (status = "default", body = crate::api::models::Error)), security(("bearer" = []), ("cookie" = [], "csrf" = [])))]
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
#[utoipa::path(get, path = "/api/v1/items/{id}", operation_id = "catalog_item", tag = "catalog", params(("id" = Uuid, Path)), responses((status = 200, body = crate::api::models::Item), (status = "default", body = crate::api::models::Error)), security(("bearer" = []), ("cookie" = [])))]
pub async fn item(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(id): Path<Uuid>,
) -> ApiResult<Json<crate::api::models::Item>> {
    let identity = auth::authenticate(&state, &headers).await?;
    crate::api::response(authorize_item(&state, &identity, id).await?)
}
#[derive(Deserialize, utoipa::ToSchema)]
pub struct MetadataEdit {
    title: String,
    metadata: Value,
    locked_fields: Vec<String>,
}
#[utoipa::path(patch, path = "/api/v1/items/{id}", operation_id = "catalog_edit_item", tag = "catalog", request_body = MetadataEdit, params(("id" = Uuid, Path)), responses((status = 204), (status = "default", body = crate::api::models::Error)), security(("bearer" = []), ("cookie" = [], "csrf" = [])))]
pub async fn edit_item(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(id): Path<Uuid>,
    Json(input): Json<MetadataEdit>,
) -> ApiResult<StatusCode> {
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
    Ok(StatusCode::NO_CONTENT)
}
#[utoipa::path(put, path = "/api/v1/items/{id}/favorite", operation_id = "catalog_favorite", tag = "catalog", params(("id" = Uuid, Path)), responses((status = 204), (status = "default", body = crate::api::models::Error)), security(("bearer" = []), ("cookie" = [], "csrf" = [])))]
pub async fn favorite(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(id): Path<Uuid>,
) -> ApiResult<StatusCode> {
    let identity = auth::authenticate(&state, &headers).await?;
    authorize_item(&state, &identity, id).await?;
    sqlx::query("INSERT INTO favorites VALUES($1,$2) ON CONFLICT DO NOTHING")
        .bind(identity.profile_id)
        .bind(id)
        .execute(&state.db)
        .await?;
    Ok(StatusCode::NO_CONTENT)
}
#[utoipa::path(delete, path = "/api/v1/items/{id}/favorite", operation_id = "catalog_unfavorite", tag = "catalog", params(("id" = Uuid, Path)), responses((status = 204), (status = "default", body = crate::api::models::Error)), security(("bearer" = []), ("cookie" = [], "csrf" = [])))]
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
#[derive(Deserialize, utoipa::ToSchema)]
pub struct Watched {
    watched: bool,
}
#[utoipa::path(put, path = "/api/v1/items/{id}/watched", operation_id = "catalog_watched", tag = "catalog", request_body = Watched, params(("id" = Uuid, Path)), responses((status = 204), (status = "default", body = crate::api::models::Error)), security(("bearer" = []), ("cookie" = [], "csrf" = [])))]
pub async fn watched(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(id): Path<Uuid>,
    Json(input): Json<Watched>,
) -> ApiResult<StatusCode> {
    let identity = auth::authenticate(&state, &headers).await?;
    authorize_item(&state, &identity, id).await?;
    sqlx::query("INSERT INTO progress(profile_id,item_id,watched) VALUES($1,$2,$3) ON CONFLICT(profile_id,item_id) DO UPDATE SET watched=$3,revision=progress.revision+1,updated_at=now()").bind(identity.profile_id).bind(id).bind(input.watched).execute(&state.db).await?;
    Ok(StatusCode::NO_CONTENT)
}
