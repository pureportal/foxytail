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
    crate::api::response(json!(sqlx::query_scalar::<_, Value>("SELECT jsonb_build_object('id',id,'kind',kind,'name',name,'base_url',base_url,'enabled',enabled,'can_import',kind='sabnzbd' AND options ? 'download_path') FROM integrations ORDER BY name").fetch_all(&state.db).await?))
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
        .require_admin()?;
    if input.name.trim().is_empty()
        || input.name.len() > 80
        || input.secret.len() > 4096
        || input.base_url.len() > 2048
        || !matches!(
            input.kind.as_str(),
            "sabnzbd" | "tmdb" | "musicbrainz" | "anilist" | "newznab"
        )
    {
        return Err(ApiError(StatusCode::BAD_REQUEST, "invalid_integration"));
    }
    if input.kind == "musicbrainz"
        && crate::metadata::providers::user_agent(&input.options).is_err()
    {
        return Err(ApiError(
            StatusCode::BAD_REQUEST,
            "provider_contact_required",
        ));
    }
    if input
        .options
        .get("cache_ttl_seconds")
        .is_some_and(|v| !v.as_u64().is_some_and(|n| n <= 86400))
    {
        return Err(ApiError(StatusCode::BAD_REQUEST, "invalid_cache_duration"));
    }
    client(
        &input.base_url,
        matches!(input.kind.as_str(), "sabnzbd" | "newznab"),
    )
    .await
    .map_err(|_| ApiError(StatusCode::BAD_REQUEST, "invalid_integration_url"))?;
    let secret = security::encrypt(&input.secret, &state.config.master_key)
        .map_err(|_| ApiError(StatusCode::INTERNAL_SERVER_ERROR, "encryption_failed"))?;
    let id = Uuid::new_v4();
    if input.kind == "sabnzbd" && input.options.get("download_path").is_none() {
        let candidate = super::Integration {
            id,
            kind: input.kind.clone(),
            base_url: input.base_url.clone(),
            encrypted_secret: secret.clone(),
            options: input.options.clone(),
        };
        if let Ok(detected) = super::download_paths::DownloadPath::detect(&state, &candidate).await
        {
            let mut options = input.options.clone();
            options["download_path"] = json!(detected);
            if super::download_paths::DownloadPath::normalize(&state, &mut options)
                .await
                .is_ok()
            {
                input.options = options;
            }
        }
    }
    let download_root = if input.kind == "sabnzbd" {
        super::download_paths::DownloadPath::normalize(&state, &mut input.options)
            .await
            .map_err(|_| ApiError(StatusCode::BAD_REQUEST, "invalid_download_path"))?
    } else {
        None
    };
    let mut tx = state.db.begin().await?;
    if let Some(root) = download_root {
        crate::catalog::roots::lock(&state, &mut tx).await?;
        crate::catalog::roots::validate_downloads(&state, &mut tx, &root).await?;
    }
    sqlx::query("INSERT INTO integrations(id,kind,name,base_url,encrypted_secret,options) VALUES($1,$2,$3,$4,$5,$6)").bind(id).bind(&input.kind).bind(input.name).bind(input.base_url).bind(secret).bind(input.options).execute(&mut *tx).await?;
    if input.kind == "sabnzbd" {
        jobs::enqueue_in(
            &mut tx,
            "reconcile",
            json!({"integration_id":id}),
            format!("reconcile:{id}"),
        )
        .await?;
    }
    tx.commit().await?;
    crate::api::response(json!({"id":id}))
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
        .require_admin()?;
    let mut tx = state.db.begin().await?;
    let kind: String =
        sqlx::query_scalar("UPDATE integrations SET enabled=$2 WHERE id=$1 RETURNING kind")
            .bind(id)
            .bind(input.enabled)
            .fetch_one(&mut *tx)
            .await?;
    if kind == "sabnzbd" {
        jobs::enqueue_in(
            &mut tx,
            "reconcile",
            json!({"integration_id":id}),
            format!("reconcile:{id}"),
        )
        .await?;
    }
    tx.commit().await?;
    Ok(StatusCode::NO_CONTENT)
}
