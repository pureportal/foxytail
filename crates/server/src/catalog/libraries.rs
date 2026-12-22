use super::{ACCESS, folders, roots};
use crate::{
    AppState,
    auth::{self, Identity},
    error::{ApiError, ApiResult},
    jobs,
};
use axum::{
    Json,
    extract::{Path, Query, State},
    http::{HeaderMap, StatusCode},
};
use pureportal_api::cursor::Page;
use serde::Deserialize;
use serde_json::{Value, json};
use uuid::Uuid;

#[derive(sqlx::FromRow)]
struct Row {
    id: Uuid,
    name: String,
    protected: bool,
    balanced: bool,
    available: bool,
    scanned_at: Option<chrono::DateTime<chrono::Utc>>,
    count: i64,
    parent_id: Option<Uuid>,
}

#[utoipa::path(
    get,
    path = "/libraries",
    operation_id = "list_libraries",
    tag = "libraries",
    summary = "List libraries",
    description = "Lists the libraries the caller can see with their folders, kinds of media and item counts.",
    params(crate::api::Pagination),
    responses((status = 200, description = "OK", body = Page<crate::api::models::Library>)),
    extensions(("x-pureportal" = json!({"mcp": "catalog", "area": "library", "synonyms": ["collections of media", "folders", "sections"]})))
)]
pub async fn list(
    State(state): State<AppState>,
    headers: HeaderMap,
    Query(page): Query<crate::api::Pagination>,
) -> ApiResult<Json<Page<crate::api::models::Library>>> {
    let identity = auth::authenticate(&state, &headers).await?;
    let libraries = libraries(&state, &identity, None).await?;
    Ok(Json(page.apply(libraries, |library| library.id)?))
}

pub(crate) async fn library(
    state: &AppState,
    identity: &crate::auth::Identity,
    id: Uuid,
) -> ApiResult<Json<crate::api::models::Library>> {
    libraries(state, identity, Some(id))
        .await?
        .into_iter()
        .next()
        .map(Json)
        .ok_or(ApiError(StatusCode::NOT_FOUND, "unavailable"))
}

async fn libraries(
    state: &AppState,
    identity: &crate::auth::Identity,
    only: Option<Uuid>,
) -> ApiResult<Vec<crate::api::models::Library>> {
    let sql = format!(
        "SELECT l.id,l.name,l.protected,l.balanced,l.available,l.scanned_at,(SELECT count(*) FROM items i WHERE i.library_id=l.id) AS count,l.parent_id FROM libraries l WHERE {ACCESS} AND ($4::uuid IS NULL OR l.id=$4) ORDER BY l.name,l.id"
    );
    let rows: Vec<Row> = sqlx::query_as(sqlx::AssertSqlSafe(sql.as_str()))
        .bind(identity.age_limit)
        .bind(identity.profile_id)
        .bind(identity.unlocked)
        .bind(only)
        .fetch_all(&state.db)
        .await?;
    let ids: Vec<Uuid> = rows.iter().map(|row| row.id).collect();
    let all: Vec<folders::Folder> = sqlx::query_as("SELECT id,library_id,kind,path,available,section,root FROM library_folders WHERE library_id=ANY($1) ORDER BY root,array_position(ARRAY['movies/tv','movies/anime','movies/adult','movies/hentai','series/tv','series/anime','series/adult','series/hentai','books/books','books/children','books/comics','books/manga','music']::text[],section),created_at,id")
        .bind(&ids)
        .fetch_all(&state.db)
        .await?;
    let mut libraries = Vec::with_capacity(rows.len());
    for row in rows {
        let owned: Vec<&folders::Folder> = all
            .iter()
            .filter(|folder| folder.library_id == row.id)
            .collect();
        let mut kinds: Vec<&str> = Vec::new();
        for kind in owned
            .iter()
            .filter_map(|folder| folder.section())
            .map(|section| section.kind())
        {
            if !kinds.contains(&kind) {
                kinds.push(kind);
            }
        }
        let mut listed = Vec::new();
        if identity.admin {
            for folder in owned {
                let usage = if folder.available {
                    crate::media::disk::usage(std::path::Path::new(&folder.path))
                        .await
                        .ok()
                } else {
                    None
                };
                listed.push(json!({
                    "id": folder.id,
                    "kind": folder.kind,
                    "section": folder.section(),
                    "root": folder.root,
                    "path": folder.path,
                    "available": folder.available,
                    "free_bytes": usage.map(|usage| usage.available),
                    "total_bytes": usage.map(|usage| usage.total),
                }));
            }
        }
        libraries.push(json!({
            "id": row.id,
            "name": row.name,
            "kinds": kinds,
            "folders": listed,
            "protected": row.protected,
            "balanced": row.balanced,
            "available": row.available,
            "scanned_at": row.scanned_at,
            "count": row.count,
            "parent_id": row.parent_id,
        }));
    }
    crate::api::response(Value::Array(libraries)).map(|Json(libraries)| libraries)
}

pub(crate) fn valid_name(name: &str) -> bool {
    !name.trim().is_empty() && name.len() <= 120 && !name.chars().any(char::is_control)
}

#[derive(Deserialize, utoipa::ToSchema)]
#[schema(rename_all = "camelCase")]
#[serde(deny_unknown_fields)]
pub struct LibraryUpdate {
    #[schema(max_length = 120)]
    name: Option<String>,
    balanced: Option<bool>,
}

async fn editable(
    identity: &Identity,
    tx: &mut sqlx::Transaction<'_, sqlx::Postgres>,
    id: Uuid,
) -> ApiResult<()> {
    let protected: Option<bool> =
        sqlx::query_scalar("SELECT protected FROM libraries WHERE id=$1 FOR UPDATE")
            .bind(id)
            .fetch_optional(&mut **tx)
            .await?;
    match protected {
        Some(false) => Ok(()),
        Some(true) if identity.unlocked => Ok(()),
        _ => Err(ApiError(StatusCode::NOT_FOUND, "unavailable")),
    }
}

#[utoipa::path(
    patch,
    path = "/libraries/{id}",
    operation_id = "update_library",
    tag = "libraries",
    summary = "Change a library",
    description = "Renames a library or changes whether it is protected or balanced across disks. Administrators with approved settings access only.",
    params(("id" = Uuid, Path)),
    request_body = LibraryUpdate,
    responses((status = 200, description = "OK", body = crate::api::models::Library)),
    extensions(("x-pureportal" = json!({"mcp": "excluded", "area": "server", "reason": "Server settings take the administrator's PIN or password"})))
)]
pub async fn update(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(id): Path<Uuid>,
    Json(input): Json<LibraryUpdate>,
) -> ApiResult<Json<crate::api::models::Library>> {
    let identity = auth::authenticate(&state, &headers).await?;
    identity.require_settings()?;
    if input.name.as_deref().is_some_and(|name| !valid_name(name)) {
        return Err(ApiError(StatusCode::BAD_REQUEST, "invalid_library"));
    }
    let mut tx = state.db.begin().await?;
    editable(&identity, &mut tx, id).await?;
    let child: bool = sqlx::query_scalar("SELECT parent_id IS NOT NULL FROM libraries WHERE id=$1")
        .bind(id)
        .fetch_one(&mut *tx)
        .await?;
    if child {
        return Err(ApiError(StatusCode::BAD_REQUEST, "invalid_library"));
    }
    sqlx::query(
        "UPDATE libraries SET name=coalesce($2,name),balanced=coalesce($3,balanced) WHERE id=$1",
    )
    .bind(id)
    .bind(input.name.as_deref().map(str::trim))
    .bind(input.balanced)
    .execute(&mut *tx)
    .await?;
    sqlx::query("UPDATE libraries SET name=coalesce($2 || ' (Private)',name),balanced=coalesce($3,balanced) WHERE parent_id=$1")
        .bind(id)
        .bind(input.name.as_deref().map(str::trim))
        .bind(input.balanced)
        .execute(&mut *tx)
        .await?;
    tx.commit().await?;
    library(&state, &identity, id).await
}

#[utoipa::path(
    delete,
    path = "/libraries/{id}/folders/{folderId}",
    operation_id = "delete_library_folder",
    tag = "libraries",
    summary = "Remove a folder from a library",
    description = "Stops including a folder in a library. The files on disk stay. Administrators with approved settings access only.",
    params(("id" = Uuid, Path), ("folderId" = Uuid, Path)),
    responses((status = 204, description = "No Content")),
    extensions(("x-pureportal" = json!({"mcp": "excluded", "area": "server", "reason": "Server settings take the administrator's PIN or password"})))
)]
pub async fn remove_folder(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path((id, folder)): Path<(Uuid, Uuid)>,
) -> ApiResult<StatusCode> {
    let identity = auth::authenticate(&state, &headers).await?;
    identity.require_settings()?;
    let mut tx = state.db.begin().await?;
    roots::lock(&state, &mut tx).await?;
    editable(&identity, &mut tx, id).await?;
    let group: Vec<Uuid> = sqlx::query_scalar(
        "SELECT id FROM libraries WHERE id=$1 OR parent_id=$1 ORDER BY parent_id NULLS FIRST",
    )
    .bind(id)
    .fetch_all(&mut *tx)
    .await?;
    let mut current = Vec::new();
    for library in &group {
        current.extend(folders::of_library(&mut tx, *library).await?);
    }
    let Some(target) = current.iter().find(|entry| entry.id == folder).cloned() else {
        return Err(ApiError(StatusCode::NOT_FOUND, "unavailable"));
    };
    let (removed, remaining): (Vec<folders::Folder>, Vec<folders::Folder>) = current
        .into_iter()
        .partition(|entry| entry.root == target.root);
    if !remaining.iter().any(|entry| entry.library_id == id) {
        return Err(ApiError(StatusCode::CONFLICT, "last_library_folder"));
    }
    let files: Vec<(Uuid, String)> = sqlx::query_as("SELECT f.id,f.path FROM media_files f JOIN items i ON i.id=f.item_id WHERE i.library_id=ANY($1) AND f.available")
        .bind(&group)
        .fetch_all(&mut *tx)
        .await?;
    let detached: Vec<Uuid> = files
        .into_iter()
        .filter(|(_, path)| {
            let path = std::path::Path::new(path);
            folders::containing(&removed, path).is_some()
                && folders::containing(&remaining, path).is_none()
        })
        .map(|(file, _)| file)
        .collect();
    sqlx::query("UPDATE media_files SET available=false WHERE id=ANY($1)")
        .bind(&detached)
        .execute(&mut *tx)
        .await?;
    sqlx::query("DELETE FROM library_folders WHERE id=ANY($1)")
        .bind(removed.iter().map(|entry| entry.id).collect::<Vec<_>>())
        .execute(&mut *tx)
        .await?;
    sqlx::query("UPDATE libraries SET available=EXISTS(SELECT 1 FROM library_folders f WHERE f.library_id=libraries.id AND f.available) WHERE id=ANY($1)")
        .bind(&group)
        .execute(&mut *tx)
        .await?;
    tx.commit().await?;
    for library in group {
        jobs::enqueue(
            &state,
            "scan",
            json!({"library_id":library}),
            format!("scan:{library}"),
        )
        .await?;
    }
    Ok(StatusCode::NO_CONTENT)
}
