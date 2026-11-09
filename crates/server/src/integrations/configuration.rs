use super::client;
use crate::{
    AppState, auth,
    error::{ApiError, ApiResult},
    jobs, security,
};
use axum::{
    Json,
    extract::{Path, State},
    http::{HeaderMap, StatusCode},
};
use serde::Deserialize;
use serde_json::{Value, json};
use uuid::Uuid;

#[utoipa::path(get, path = "/api/v1/integrations", operation_id = "integrations_list", tag = "integrations", responses((status = 200, body = Vec<crate::api::models::Integration>), (status = "default", body = crate::api::models::Error)), security(("bearer" = []), ("cookie" = [])))]
pub async fn list(
    State(state): State<AppState>,
    headers: HeaderMap,
) -> ApiResult<Json<Vec<crate::api::models::Integration>>> {
    auth::authenticate(&state, &headers)
        .await?
        .require_admin()?;
    crate::api::response(json!(sqlx::query_scalar::<_, Value>("SELECT jsonb_build_object('id',id,'kind',kind,'name',name,'base_url',base_url,'enabled',enabled,'can_import',kind IN ('foxytail','sabnzbd') AND options ? 'download_path','download_path',options->'download_path','category',options->>'category','contact',options->>'contact','cache_ttl_seconds',options->'cache_ttl_seconds') FROM integrations ORDER BY CASE kind WHEN 'foxytail' THEN 0 WHEN 'sabnzbd' THEN 1 WHEN 'newznab' THEN 2 ELSE 3 END,priority,name").fetch_all(&state.db).await?))
}

#[derive(Deserialize, utoipa::ToSchema)]
pub struct IntegrationInput {
    kind: String,
    name: String,
    base_url: String,
    secret: String,
    #[serde(default)]
    options: Value,
}

#[utoipa::path(post, path = "/api/v1/integrations", operation_id = "integrations_create", tag = "integrations", request_body = IntegrationInput, responses((status = 200, body = crate::api::models::Id), (status = "default", body = crate::api::models::Error)), security(("bearer" = []), ("cookie" = [], "csrf" = [])))]
pub async fn create(
    State(state): State<AppState>,
    headers: HeaderMap,
    Json(mut input): Json<IntegrationInput>,
) -> ApiResult<Json<crate::api::models::Id>> {
    auth::authenticate(&state, &headers)
        .await?
        .require_settings()?;
    validate(
        &input.kind,
        &input.name,
        &input.base_url,
        &input.secret,
        &input.options,
    )
    .await?;
    if input.kind == "omdb" && input.secret.trim().is_empty() {
        return Err(ApiError(
            StatusCode::BAD_REQUEST,
            "provider_credentials_required",
        ));
    }
    let secret = encrypt(&state, &input.secret)?;
    let id = Uuid::new_v4();
    let download_root = download_options(
        &state,
        id,
        &input.kind,
        &input.base_url,
        &secret,
        &mut input.options,
    )
    .await?;
    let mut tx = state.db.begin().await?;
    if let Some(root) = download_root {
        crate::catalog::roots::lock(&state, &mut tx).await?;
        crate::catalog::roots::validate_downloads(&state, &mut tx, &root).await?;
    }
    sqlx::query("INSERT INTO integrations(id,kind,name,base_url,encrypted_secret,options,priority) SELECT $1,$2,$3,$4,$5,$6,CASE WHEN $2='newznab' THEN COALESCE(max(priority),0)+1 END FROM integrations WHERE kind='newznab'").bind(id).bind(&input.kind).bind(input.name.trim()).bind(input.base_url).bind(secret).bind(input.options).execute(&mut *tx).await?;
    if crate::integrations::is_downloader(&input.kind) {
        reconcile(&mut tx, id).await?;
    }
    if matches!(input.kind.as_str(), "tmdb" | "omdb") {
        crate::metadata::ratings::enqueue_libraries(&mut tx).await?;
    }
    tx.commit().await?;
    crate::api::response(json!({"id":id}))
}

#[derive(Deserialize, utoipa::ToSchema)]
#[serde(deny_unknown_fields)]
pub struct IntegrationUpdate {
    name: String,
    base_url: String,
    #[serde(default)]
    secret: Option<String>,
    #[serde(default)]
    options: Value,
}

#[utoipa::path(put, path = "/api/v1/integrations/{id}", operation_id = "integrations_update", tag = "integrations", params(("id" = Uuid, Path)), request_body = IntegrationUpdate, responses((status = 204), (status = "default", body = crate::api::models::Error)), security(("bearer" = []), ("cookie" = [], "csrf" = [])))]
pub async fn update(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(id): Path<Uuid>,
    Json(input): Json<IntegrationUpdate>,
) -> ApiResult<StatusCode> {
    auth::authenticate(&state, &headers)
        .await?
        .require_settings()?;
    let (kind, stored_secret, mut options): (String, String, Value) =
        sqlx::query_as("SELECT kind,encrypted_secret,options FROM integrations WHERE id=$1")
            .bind(id)
            .fetch_optional(&state.db)
            .await?
            .ok_or(ApiError(StatusCode::NOT_FOUND, "unavailable"))?;
    if let (Some(current), Some(changes)) = (options.as_object_mut(), input.options.as_object()) {
        for (key, value) in changes {
            if value.is_null() {
                current.remove(key);
            } else {
                current.insert(key.clone(), value.clone());
            }
        }
    }
    let secret = input.secret.as_deref().filter(|secret| !secret.is_empty());
    validate(
        &kind,
        &input.name,
        &input.base_url,
        secret.unwrap_or_default(),
        &options,
    )
    .await?;
    let secret = match secret {
        Some(secret) => encrypt(&state, secret)?,
        None => stored_secret,
    };
    let download_root =
        download_options(&state, id, &kind, &input.base_url, &secret, &mut options).await?;
    let mut tx = state.db.begin().await?;
    if let Some(root) = download_root {
        crate::catalog::roots::lock(&state, &mut tx).await?;
        crate::catalog::roots::validate_downloads(&state, &mut tx, &root).await?;
    }
    sqlx::query(
        "UPDATE integrations SET name=$2,base_url=$3,encrypted_secret=$4,options=$5 WHERE id=$1",
    )
    .bind(id)
    .bind(input.name.trim())
    .bind(&input.base_url)
    .bind(secret)
    .bind(options)
    .execute(&mut *tx)
    .await?;
    if crate::integrations::is_downloader(&kind) {
        reconcile(&mut tx, id).await?;
    }
    if matches!(kind.as_str(), "tmdb" | "omdb") {
        crate::metadata::ratings::enqueue_libraries(&mut tx).await?;
    }
    tx.commit().await?;
    Ok(StatusCode::NO_CONTENT)
}

async fn validate(
    kind: &str,
    name: &str,
    base_url: &str,
    secret: &str,
    options: &Value,
) -> ApiResult<()> {
    if name.trim().is_empty()
        || name.len() > 80
        || secret.len() > 4096
        || base_url.len() > 2048
        || !matches!(
            kind,
            "foxytail"
                | "sabnzbd"
                | "tmdb"
                | "omdb"
                | "musicbrainz"
                | "anilist"
                | "openlibrary"
                | "newznab"
        )
    {
        return Err(ApiError(StatusCode::BAD_REQUEST, "invalid_integration"));
    }
    if kind == "musicbrainz" && crate::metadata::providers::user_agent(options).is_err() {
        return Err(ApiError(
            StatusCode::BAD_REQUEST,
            "provider_contact_required",
        ));
    }
    if options
        .get("cache_ttl_seconds")
        .is_some_and(|v| !v.as_u64().is_some_and(|n| n <= 86400))
    {
        return Err(ApiError(StatusCode::BAD_REQUEST, "invalid_cache_duration"));
    }
    if let Some(category) = options.get("category") {
        let category = category
            .as_str()
            .filter(|_| crate::integrations::is_downloader(kind))
            .ok_or(ApiError(
                StatusCode::BAD_REQUEST,
                "invalid_download_category",
            ))?;
        super::submissions::validate_category(category)?;
    }
    client(base_url, matches!(kind, "foxytail" | "sabnzbd" | "newznab"))
        .await
        .map_err(|_| ApiError(StatusCode::BAD_REQUEST, "invalid_integration_url"))?;
    Ok(())
}

fn encrypt(state: &AppState, secret: &str) -> ApiResult<String> {
    security::encrypt(secret, &state.config.master_key)
        .map_err(|_| ApiError(StatusCode::INTERNAL_SERVER_ERROR, "encryption_failed"))
}

async fn download_options(
    state: &AppState,
    id: Uuid,
    kind: &str,
    base_url: &str,
    encrypted_secret: &str,
    options: &mut Value,
) -> ApiResult<Option<std::path::PathBuf>> {
    if !crate::integrations::is_downloader(kind) {
        return Ok(None);
    }
    if options.get("download_path").is_none() {
        let candidate = super::Integration {
            id,
            kind: kind.to_owned(),
            base_url: base_url.to_owned(),
            encrypted_secret: encrypted_secret.to_owned(),
            options: options.clone(),
        };
        if let Ok(detected) = super::download_paths::DownloadPath::detect(state, &candidate).await {
            let mut detected_options = options.clone();
            detected_options["download_path"] = json!(detected);
            if super::download_paths::DownloadPath::normalize(state, &mut detected_options)
                .await
                .is_ok()
            {
                *options = detected_options;
            }
        }
    }
    super::download_paths::DownloadPath::normalize(state, options)
        .await
        .map_err(|_| ApiError(StatusCode::BAD_REQUEST, "invalid_download_path"))
}

async fn reconcile(
    tx: &mut sqlx::Transaction<'_, sqlx::Postgres>,
    integration: Uuid,
) -> ApiResult<()> {
    jobs::enqueue_in(
        tx,
        "reconcile",
        json!({"integration_id":integration}),
        format!("reconcile:{integration}"),
    )
    .await?;
    Ok(())
}

#[derive(Deserialize, utoipa::ToSchema)]
#[serde(deny_unknown_fields)]
pub struct IntegrationState {
    enabled: bool,
}

#[utoipa::path(patch, path = "/api/v1/integrations/{id}", operation_id = "integrations_set_enabled", tag = "integrations", params(("id" = Uuid, Path)), request_body = IntegrationState, responses((status = 204), (status = "default", body = crate::api::models::Error)), security(("bearer" = []), ("cookie" = [], "csrf" = [])))]
pub async fn set_enabled(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(id): Path<Uuid>,
    Json(input): Json<IntegrationState>,
) -> ApiResult<StatusCode> {
    auth::authenticate(&state, &headers)
        .await?
        .require_settings()?;
    let mut tx = state.db.begin().await?;
    let kind: String =
        sqlx::query_scalar("UPDATE integrations SET enabled=$2 WHERE id=$1 RETURNING kind")
            .bind(id)
            .bind(input.enabled)
            .fetch_one(&mut *tx)
            .await?;
    if crate::integrations::is_downloader(&kind) {
        reconcile(&mut tx, id).await?;
    }
    if matches!(kind.as_str(), "tmdb" | "omdb") {
        crate::metadata::ratings::enqueue_libraries(&mut tx).await?;
    }
    tx.commit().await?;
    Ok(StatusCode::NO_CONTENT)
}

#[utoipa::path(delete, path = "/api/v1/integrations/{id}", operation_id = "integrations_delete", tag = "integrations", params(("id" = Uuid, Path)), responses((status = 204), (status = "default", body = crate::api::models::Error)), security(("bearer" = []), ("cookie" = [], "csrf" = [])))]
pub async fn delete(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(id): Path<Uuid>,
) -> ApiResult<StatusCode> {
    auth::authenticate(&state, &headers)
        .await?
        .require_settings()?;
    let in_use = |error: sqlx::Error| match &error {
        sqlx::Error::Database(database) if database.is_foreign_key_violation() => {
            ApiError(StatusCode::CONFLICT, "integration_in_use")
        }
        _ => ApiError::from(error),
    };
    let mut tx = state.db.begin().await?;
    let removable: Option<Uuid> =
        sqlx::query_scalar("SELECT id FROM integrations WHERE id=$1 AND kind<>'tmdb' FOR UPDATE")
            .bind(id)
            .fetch_optional(&mut *tx)
            .await?;
    removable.ok_or(ApiError(StatusCode::NOT_FOUND, "unavailable"))?;
    sqlx::query("DELETE FROM provider_operations WHERE integration_id=$1")
        .bind(id)
        .execute(&mut *tx)
        .await?;
    sqlx::query("UPDATE request_search_monitors SET indexer_id=NULL,season_cursor=NULL,active_search_id=NULL WHERE indexer_id=$1")
        .bind(id)
        .execute(&mut *tx)
        .await?;
    sqlx::query("DELETE FROM release_searches WHERE indexer_id=$1")
        .bind(id)
        .execute(&mut *tx)
        .await
        .map_err(in_use)?;
    sqlx::query("DELETE FROM integrations WHERE id=$1")
        .bind(id)
        .execute(&mut *tx)
        .await
        .map_err(in_use)?;
    tx.commit().await?;
    Ok(StatusCode::NO_CONTENT)
}
