use super::{ACCESS, folders, roots};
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
use std::path::PathBuf;
use uuid::Uuid;

#[derive(sqlx::FromRow)]
struct Row {
    id: Uuid,
    name: String,
    managed: bool,
    protected: bool,
    balanced: bool,
    available: bool,
    scanned_at: Option<chrono::DateTime<chrono::Utc>>,
    count: i64,
    decision_profile_id: Option<Uuid>,
}

#[utoipa::path(get, path = "/api/v1/libraries", operation_id = "catalog_libraries", tag = "catalog", responses((status = 200, body = Vec<crate::api::models::Library>), (status = "default", body = crate::api::models::Error)), security(("bearer" = []), ("cookie" = [])))]
pub async fn list(
    State(state): State<AppState>,
    headers: HeaderMap,
) -> ApiResult<Json<Vec<crate::api::models::Library>>> {
    let identity = auth::authenticate(&state, &headers).await?;
    let sql = format!(
        "SELECT l.id,l.name,l.managed,l.protected,l.balanced,l.available,l.scanned_at,(SELECT count(*) FROM items i WHERE i.library_id=l.id) AS count,l.decision_profile_id FROM libraries l WHERE {ACCESS} ORDER BY l.name,l.id"
    );
    let rows: Vec<Row> = sqlx::query_as(sqlx::AssertSqlSafe(sql.as_str()))
        .bind(identity.admin)
        .bind(identity.profile_id)
        .bind(identity.unlocked)
        .fetch_all(&state.db)
        .await?;
    let ids: Vec<Uuid> = rows.iter().map(|row| row.id).collect();
    let all: Vec<folders::Folder> = sqlx::query_as("SELECT id,library_id,kind,path,available FROM library_folders WHERE library_id=ANY($1) ORDER BY created_at,id")
        .bind(&ids)
        .fetch_all(&state.db)
        .await?;
    let mut libraries = Vec::with_capacity(rows.len());
    for row in rows {
        let owned: Vec<&folders::Folder> = all
            .iter()
            .filter(|folder| folder.library_id == row.id)
            .collect();
        let kinds: Vec<&str> = folders::KINDS
            .into_iter()
            .filter(|kind| owned.iter().any(|folder| folder.kind == *kind))
            .collect();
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
            "managed": row.managed,
            "protected": row.protected,
            "balanced": row.balanced,
            "available": row.available,
            "scanned_at": row.scanned_at,
            "count": row.count,
            "decision_profile_id": row.decision_profile_id,
        }));
    }
    crate::api::response(Value::Array(libraries))
}

#[derive(Deserialize, utoipa::ToSchema)]
#[serde(deny_unknown_fields)]
pub struct FolderInput {
    path: String,
    kind: String,
}

#[derive(Deserialize, utoipa::ToSchema)]
#[serde(deny_unknown_fields)]
pub struct LibraryInput {
    name: String,
    folders: Vec<FolderInput>,
    #[serde(default)]
    managed: bool,
    #[serde(default)]
    protected: bool,
}

fn valid_name(name: &str) -> bool {
    !name.trim().is_empty() && name.len() <= 120 && !name.chars().any(char::is_control)
}

fn authorize_protected(identity: &Identity, protected: bool) -> ApiResult<()> {
    if protected && !identity.adult {
        return Err(ApiError(StatusCode::FORBIDDEN, "adult_account_required"));
    }
    Ok(())
}

async fn resolve_folder(
    state: &AppState,
    input: &FolderInput,
    protected: bool,
) -> ApiResult<PathBuf> {
    if !folders::KINDS.contains(&input.kind.as_str()) {
        return Err(ApiError(StatusCode::BAD_REQUEST, "invalid_library"));
    }
    if input.kind == "adult" && !protected {
        return Err(ApiError(
            StatusCode::BAD_REQUEST,
            "protected_library_required",
        ));
    }
    let path = roots::resolve_library(&state.config, std::path::Path::new(&input.path))
        .await
        .map_err(|_| ApiError(StatusCode::BAD_REQUEST, "invalid_library_path"))?;
    if !path.is_dir() {
        return Err(ApiError(
            StatusCode::BAD_REQUEST,
            "library_directory_required",
        ));
    }
    Ok(path)
}

async fn insert_folders(
    state: &AppState,
    tx: &mut sqlx::Transaction<'_, sqlx::Postgres>,
    library: Uuid,
    resolved: &[(PathBuf, String)],
) -> ApiResult<()> {
    for (index, (path, kind)) in resolved.iter().enumerate() {
        if resolved[..index]
            .iter()
            .any(|(other, _)| roots::overlaps(path, other))
        {
            return Err(ApiError(StatusCode::CONFLICT, "overlapping_storage_root"));
        }
        roots::validate_library(state, tx, path).await?;
        sqlx::query("INSERT INTO library_folders(id,library_id,kind,path) VALUES($1,$2,$3,$4)")
            .bind(Uuid::new_v4())
            .bind(library)
            .bind(kind)
            .bind(path.to_string_lossy().as_ref())
            .execute(&mut **tx)
            .await?;
    }
    Ok(())
}

#[utoipa::path(post, path = "/api/v1/libraries", operation_id = "catalog_create_library", tag = "catalog", request_body = LibraryInput, responses((status = 200, body = crate::api::models::Id), (status = "default", body = crate::api::models::Error)), security(("bearer" = []), ("cookie" = [], "csrf" = [])))]
pub async fn create(
    State(state): State<AppState>,
    headers: HeaderMap,
    Json(input): Json<LibraryInput>,
) -> ApiResult<Json<crate::api::models::Id>> {
    let identity = auth::authenticate(&state, &headers).await?;
    identity.require_settings()?;
    if !valid_name(&input.name) || input.folders.is_empty() || input.folders.len() > 32 {
        return Err(ApiError(StatusCode::BAD_REQUEST, "invalid_library"));
    }
    authorize_protected(&identity, input.protected)?;
    let mut resolved = Vec::with_capacity(input.folders.len());
    for folder in &input.folders {
        resolved.push((
            resolve_folder(&state, folder, input.protected).await?,
            folder.kind.clone(),
        ));
    }
    let id = Uuid::new_v4();
    let mut tx = state.db.begin().await?;
    roots::lock(&state, &mut tx).await?;
    sqlx::query("INSERT INTO libraries(id,name,managed,protected) VALUES($1,$2,$3,$4)")
        .bind(id)
        .bind(input.name.trim())
        .bind(input.managed)
        .bind(input.protected)
        .execute(&mut *tx)
        .await?;
    insert_folders(&state, &mut tx, id, &resolved).await?;
    sqlx::query("INSERT INTO library_grants(library_id,profile_id) VALUES($1,$2)")
        .bind(id)
        .bind(identity.profile_id)
        .execute(&mut *tx)
        .await?;
    tx.commit().await?;
    jobs::enqueue(
        &state,
        "scan",
        json!({"library_id":id}),
        format!("scan:{id}"),
    )
    .await?;
    crate::api::response(json!({"id":id}))
}

#[derive(Deserialize, utoipa::ToSchema)]
#[serde(deny_unknown_fields)]
pub struct LibraryUpdate {
    name: Option<String>,
    managed: Option<bool>,
    protected: Option<bool>,
    balanced: Option<bool>,
}

async fn editable(
    identity: &Identity,
    tx: &mut sqlx::Transaction<'_, sqlx::Postgres>,
    id: Uuid,
) -> ApiResult<bool> {
    let protected: Option<bool> =
        sqlx::query_scalar("SELECT protected FROM libraries WHERE id=$1 FOR UPDATE")
            .bind(id)
            .fetch_optional(&mut **tx)
            .await?;
    match protected {
        Some(true) if !identity.unlocked => Err(ApiError(StatusCode::NOT_FOUND, "unavailable")),
        Some(protected) => Ok(protected),
        None => Err(ApiError(StatusCode::NOT_FOUND, "unavailable")),
    }
}

#[utoipa::path(patch, path = "/api/v1/libraries/{id}", operation_id = "catalog_update_library", tag = "catalog", request_body = LibraryUpdate, params(("id" = Uuid, Path)), responses((status = 204), (status = "default", body = crate::api::models::Error)), security(("bearer" = []), ("cookie" = [], "csrf" = [])))]
pub async fn update(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(id): Path<Uuid>,
    Json(input): Json<LibraryUpdate>,
) -> ApiResult<StatusCode> {
    let identity = auth::authenticate(&state, &headers).await?;
    identity.require_settings()?;
    if input.name.as_deref().is_some_and(|name| !valid_name(name)) {
        return Err(ApiError(StatusCode::BAD_REQUEST, "invalid_library"));
    }
    let mut tx = state.db.begin().await?;
    editable(&identity, &mut tx, id).await?;
    if let Some(next) = input.protected {
        authorize_protected(&identity, next)?;
        if !next {
            let adult: bool = sqlx::query_scalar(
                "SELECT EXISTS(SELECT 1 FROM library_folders WHERE library_id=$1 AND kind='adult')",
            )
            .bind(id)
            .fetch_one(&mut *tx)
            .await?;
            if adult {
                return Err(ApiError(
                    StatusCode::BAD_REQUEST,
                    "protected_library_required",
                ));
            }
        }
    }
    sqlx::query("UPDATE libraries SET name=coalesce($2,name),managed=coalesce($3,managed),protected=coalesce($4,protected),balanced=coalesce($5,balanced) WHERE id=$1")
        .bind(id)
        .bind(input.name.as_deref().map(str::trim))
        .bind(input.managed)
        .bind(input.protected)
        .bind(input.balanced)
        .execute(&mut *tx)
        .await?;
    tx.commit().await?;
    Ok(StatusCode::NO_CONTENT)
}

#[utoipa::path(post, path = "/api/v1/libraries/{id}/folders", operation_id = "catalog_add_library_folder", tag = "catalog", request_body = FolderInput, params(("id" = Uuid, Path)), responses((status = 200, body = crate::api::models::Id), (status = "default", body = crate::api::models::Error)), security(("bearer" = []), ("cookie" = [], "csrf" = [])))]
pub async fn add_folder(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(id): Path<Uuid>,
    Json(input): Json<FolderInput>,
) -> ApiResult<Json<crate::api::models::Id>> {
    let identity = auth::authenticate(&state, &headers).await?;
    identity.require_settings()?;
    let mut tx = state.db.begin().await?;
    roots::lock(&state, &mut tx).await?;
    let protected = editable(&identity, &mut tx, id).await?;
    let path = resolve_folder(&state, &input, protected).await?;
    insert_folders(&state, &mut tx, id, &[(path.clone(), input.kind.clone())]).await?;
    let folder: Uuid = sqlx::query_scalar("SELECT id FROM library_folders WHERE path=$1")
        .bind(path.to_string_lossy().as_ref())
        .fetch_one(&mut *tx)
        .await?;
    tx.commit().await?;
    jobs::enqueue(
        &state,
        "scan",
        json!({"library_id":id}),
        format!("scan:{id}"),
    )
    .await?;
    crate::api::response(json!({"id":folder}))
}

#[utoipa::path(delete, path = "/api/v1/libraries/{id}/folders/{folder_id}", operation_id = "catalog_remove_library_folder", tag = "catalog", params(("id" = Uuid, Path), ("folder_id" = Uuid, Path)), responses((status = 204), (status = "default", body = crate::api::models::Error)), security(("bearer" = []), ("cookie" = [], "csrf" = [])))]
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
    let current = folders::of_library(&mut tx, id).await?;
    let Some(removed) = current.iter().find(|entry| entry.id == folder) else {
        return Err(ApiError(StatusCode::NOT_FOUND, "unavailable"));
    };
    if current.len() == 1 {
        return Err(ApiError(StatusCode::CONFLICT, "library_folder_required"));
    }
    let remaining: Vec<folders::Folder> = current
        .iter()
        .filter(|entry| entry.id != folder)
        .cloned()
        .collect();
    let files: Vec<(Uuid, String)> = sqlx::query_as("SELECT f.id,f.path FROM media_files f JOIN items i ON i.id=f.item_id WHERE i.library_id=$1 AND f.available")
        .bind(id)
        .fetch_all(&mut *tx)
        .await?;
    let detached: Vec<Uuid> = files
        .into_iter()
        .filter(|(_, path)| {
            folders::contains(
                std::path::Path::new(&removed.path),
                std::path::Path::new(path),
            ) && folders::containing(&remaining, std::path::Path::new(path)).is_none()
        })
        .map(|(file, _)| file)
        .collect();
    sqlx::query("UPDATE media_files SET available=false WHERE id=ANY($1)")
        .bind(&detached)
        .execute(&mut *tx)
        .await?;
    sqlx::query("DELETE FROM library_folders WHERE id=$1")
        .bind(folder)
        .execute(&mut *tx)
        .await?;
    sqlx::query("UPDATE libraries SET available=EXISTS(SELECT 1 FROM library_folders WHERE library_id=$1 AND available) WHERE id=$1")
        .bind(id)
        .execute(&mut *tx)
        .await?;
    tx.commit().await?;
    jobs::enqueue(
        &state,
        "scan",
        json!({"library_id":id}),
        format!("scan:{id}"),
    )
    .await?;
    Ok(StatusCode::NO_CONTENT)
}
