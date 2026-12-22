use super::client;
use crate::{
    AppState, auth,
    error::{ApiError, ApiResult},
    security,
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

const INTEGRATION: &str = "jsonb_build_object('id',id,'kind',kind,'name',name,'base_url',base_url,'enabled',enabled,'contact',options->>'contact','cache_ttl_seconds',options->'cache_ttl_seconds')";

#[utoipa::path(
    get,
    path = "/integrations",
    operation_id = "list_integrations",
    tag = "integrations",
    summary = "List integrations",
    description = "Lists the connected metadata providers, indexers and download clients with their state. Administrators only.",
    params(crate::api::Pagination),
    responses((status = 200, description = "OK", body = Page<crate::api::models::Integration>)),
    extensions(("x-pureportal" = json!({"mcp": "catalog", "area": "server", "synonyms": ["providers", "indexers", "connections", "services"]})))
)]
pub async fn list(
    State(state): State<AppState>,
    headers: HeaderMap,
    Query(page): Query<crate::api::Pagination>,
) -> ApiResult<Json<Page<crate::api::models::Integration>>> {
    auth::authenticate(&state, &headers)
        .await?
        .require_admin()?;
    let Json(items) = crate::api::response(json!(sqlx::query_scalar::<_, Value>(sqlx::AssertSqlSafe(format!("SELECT {INTEGRATION} FROM integrations ORDER BY CASE kind WHEN 'newznab' THEN 0 ELSE 1 END,priority,name"))).fetch_all(&state.db).await?))?;
    Ok(Json(page.apply(
        items,
        |integration: &crate::api::models::Integration| integration.id,
    )?))
}

#[derive(Deserialize, utoipa::ToSchema)]
#[schema(rename_all = "camelCase")]
pub struct IntegrationInput {
    #[schema(max_length = 40)]
    kind: String,
    #[schema(max_length = 80)]
    name: String,
    #[schema(max_length = 2048)]
    base_url: String,
    #[schema(max_length = 4096)]
    secret: String,
    #[serde(default)]
    options: Value,
}

#[utoipa::path(
    post,
    path = "/integrations",
    operation_id = "create_integration",
    tag = "integrations",
    summary = "Add an integration",
    description = "Connects a metadata provider, indexer or download client. Administrators with approved settings access only.",
    request_body = IntegrationInput,
    responses((status = 201, description = "Created", body = crate::api::models::Id)),
    extensions(("x-pureportal" = json!({"mcp": "excluded", "area": "server", "reason": "Integrations take service credentials"})))
)]
pub async fn create(
    State(state): State<AppState>,
    headers: HeaderMap,
    Json(input): Json<IntegrationInput>,
) -> ApiResult<axum::response::Response> {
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
    if matches!(input.kind.as_str(), "omdb" | "mdblist") && input.secret.trim().is_empty() {
        return Err(ApiError(
            StatusCode::BAD_REQUEST,
            "provider_credentials_required",
        ));
    }
    let secret = encrypt(&state, &input.secret)?;
    let id = Uuid::new_v4();
    let mut tx = state.db.begin().await?;
    sqlx::query("INSERT INTO integrations(id,kind,name,base_url,encrypted_secret,options,priority) SELECT $1,$2,$3,$4,$5,$6,CASE WHEN $2='newznab' THEN COALESCE(max(priority),0)+1 END FROM integrations WHERE kind='newznab'").bind(id).bind(&input.kind).bind(input.name.trim()).bind(input.base_url).bind(secret).bind(input.options).execute(&mut *tx).await?;
    if matches!(input.kind.as_str(), "tmdb" | "omdb" | "mdblist") {
        crate::metadata::ratings::enqueue_libraries(&mut tx).await?;
    }
    tx.commit().await?;
    Ok(crate::api::created(
        format!("/api/v1/integrations/{id}"),
        crate::api::models::Id { id },
    ))
}

#[derive(Deserialize, utoipa::ToSchema)]
#[schema(rename_all = "camelCase")]
#[serde(deny_unknown_fields)]
pub struct IntegrationUpdate {
    #[schema(max_length = 80)]
    name: String,
    #[schema(max_length = 2048)]
    base_url: String,
    #[serde(default)]
    #[schema(max_length = 4096)]
    secret: Option<String>,
    #[serde(default)]
    options: Value,
}

#[utoipa::path(
    patch,
    path = "/integrations/{id}",
    operation_id = "update_integration",
    tag = "integrations",
    summary = "Change an integration",
    description = "Changes an integration's name, address, credentials or options. Administrators with approved settings access only.",
    params(("id" = Uuid, Path)),
    request_body = IntegrationUpdate,
    responses((status = 200, description = "OK", body = crate::api::models::Integration)),
    extensions(("x-pureportal" = json!({"mcp": "excluded", "area": "server", "reason": "Integrations take service credentials"})))
)]
pub async fn update(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(id): Path<Uuid>,
    Json(input): Json<IntegrationUpdate>,
) -> ApiResult<Json<crate::api::models::Integration>> {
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
    let mut tx = state.db.begin().await?;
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
    if matches!(kind.as_str(), "tmdb" | "omdb" | "mdblist") {
        crate::metadata::ratings::enqueue_libraries(&mut tx).await?;
    }
    tx.commit().await?;
    let query = format!("SELECT {INTEGRATION} FROM integrations WHERE id=$1");
    crate::api::response(
        sqlx::query_scalar::<_, Value>(sqlx::AssertSqlSafe(query))
            .bind(id)
            .fetch_one(&state.db)
            .await?,
    )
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
            "tmdb" | "omdb" | "mdblist" | "musicbrainz" | "anilist" | "openlibrary" | "newznab"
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
    client(base_url, kind == "newznab")
        .await
        .map_err(|_| ApiError(StatusCode::BAD_REQUEST, "invalid_integration_url"))?;
    Ok(())
}

fn encrypt(state: &AppState, secret: &str) -> ApiResult<String> {
    security::encrypt(secret, &state.config.master_key)
        .map_err(|_| ApiError(StatusCode::INTERNAL_SERVER_ERROR, "encryption_failed"))
}

#[derive(Deserialize, utoipa::ToSchema, serde::Serialize)]
#[schema(rename_all = "camelCase")]
#[serde(deny_unknown_fields)]
pub struct IntegrationState {
    enabled: bool,
}

#[utoipa::path(
    put,
    path = "/integrations/{id}/enabled",
    operation_id = "set_integration_enabled",
    tag = "integrations",
    summary = "Turn an integration on or off",
    description = "Enables or disables an integration without removing its settings. Administrators with approved settings access only.",
    params(("id" = Uuid, Path)),
    request_body = IntegrationState,
    responses((status = 200, description = "OK", body = IntegrationState)),
    extensions(("x-pureportal" = json!({"mcp": "excluded", "area": "server", "reason": "Server settings take the administrator's PIN or password"})))
)]
pub async fn set_enabled(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(id): Path<Uuid>,
    Json(input): Json<IntegrationState>,
) -> ApiResult<Json<IntegrationState>> {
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
    if matches!(kind.as_str(), "tmdb" | "omdb" | "mdblist") {
        crate::metadata::ratings::enqueue_libraries(&mut tx).await?;
    }
    tx.commit().await?;
    Ok(Json(input))
}

#[utoipa::path(
    delete,
    path = "/integrations/{id}",
    operation_id = "delete_integration",
    tag = "integrations",
    summary = "Remove an integration",
    description = "Disconnects a metadata provider, indexer or download client and forgets its credentials. Administrators with approved settings access only.",
    params(("id" = Uuid, Path)),
    responses((status = 204, description = "No Content")),
    extensions(("x-pureportal" = json!({"mcp": "excluded", "area": "server", "reason": "Server settings take the administrator's PIN or password"})))
)]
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
