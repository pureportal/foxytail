use crate::{
    AppState, auth,
    error::{ApiError, ApiResult},
};
use axum::{
    Json,
    extract::{Path, State},
    http::{HeaderMap, StatusCode},
};
use serde::{Deserialize, Serialize};
use uuid::Uuid;

async fn request(
    state: &AppState,
    integration: &super::Integration,
    parameters: Vec<(&str, String)>,
) -> ApiResult<serde_json::Value> {
    if !crate::integrations::is_downloader(&integration.kind) {
        return Err(ApiError(StatusCode::BAD_REQUEST, "downloader_required"));
    }
    let (client, mut url) = super::client(&integration.base_url, true)
        .await
        .map_err(|_| ApiError(StatusCode::BAD_GATEWAY, "integration_unavailable"))?;
    url.set_path(&format!("{}/api", url.path().trim_end_matches('/')));
    let key = crate::security::decrypt(&integration.encrypted_secret, &state.config.master_key)
        .map_err(|_| ApiError(StatusCode::INTERNAL_SERVER_ERROR, "encryption_failed"))?;
    let mut fields = vec![("apikey", key), ("output", "json".into())];
    fields.extend(parameters);
    let response = client
        .post(url)
        .form(&fields)
        .send()
        .await
        .map_err(|_| ApiError(StatusCode::BAD_GATEWAY, "integration_unavailable"))?;
    let status = response.status();
    let value = super::response_json(response)
        .await
        .map_err(|_| ApiError(StatusCode::BAD_GATEWAY, "invalid_provider_response"))?;
    if value["error"] == "API Key Incorrect" {
        return Err(ApiError(StatusCode::BAD_GATEWAY, "integration_unavailable"));
    }
    if value["status"] == false {
        return Err(ApiError(
            StatusCode::BAD_REQUEST,
            "invalid_downloader_configuration",
        ));
    }
    if !status.is_success() {
        return Err(ApiError(StatusCode::BAD_GATEWAY, "integration_unavailable"));
    }
    Ok(value)
}

#[derive(Deserialize, Serialize, utoipa::ToSchema)]
pub struct NativeDownloaderSettings {
    host: String,
    port: u16,
    username: String,
    has_password: bool,
    connections: usize,
    tls: bool,
    indexer_hosts: Vec<String>,
    editable: bool,
    vpn_required: bool,
    vpn_connected: bool,
}

#[derive(Deserialize, Serialize, utoipa::ToSchema)]
#[serde(deny_unknown_fields)]
pub struct NativeDownloaderUpdate {
    host: String,
    port: u16,
    username: String,
    password: Option<String>,
    connections: usize,
    tls: bool,
    indexer_hosts: Vec<String>,
}

#[derive(Serialize, utoipa::ToSchema)]
pub struct SubmissionKey {
    key: String,
}

#[utoipa::path(get,path="/api/v1/integrations/{id}/submission-key",operation_id="native_downloader_submission_key",tag="integrations",params(("id"=Uuid,Path)),responses((status=200,body=SubmissionKey),(status="default",body=crate::api::models::Error)),security(("bearer"=[]),("cookie"=[])))]
pub async fn submission_key(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(id): Path<Uuid>,
) -> ApiResult<Json<SubmissionKey>> {
    let identity = auth::authenticate(&state, &headers).await?;
    identity.require_settings()?;
    let integration = super::get(&state, id).await?;
    if integration.kind != "foxytail" {
        return Err(ApiError(
            StatusCode::BAD_REQUEST,
            "native_downloader_required",
        ));
    }
    let value = request(&state, &integration, vec![("mode", "foxytail_keys".into())]).await?;
    let key = value["submission_key"]
        .as_str()
        .filter(|key| key.len() >= 32 && key.len() <= 256 && !key.chars().any(char::is_control))
        .ok_or(ApiError(
            StatusCode::BAD_GATEWAY,
            "invalid_provider_response",
        ))?
        .to_owned();
    Ok(Json(SubmissionKey { key }))
}

#[utoipa::path(get,path="/api/v1/integrations/{id}/native-settings",operation_id="native_downloader_settings",tag="integrations",params(("id"=Uuid,Path)),responses((status=200,body=NativeDownloaderSettings),(status="default",body=crate::api::models::Error)),security(("bearer"=[]),("cookie"=[])))]
pub async fn settings(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(id): Path<Uuid>,
) -> ApiResult<Json<NativeDownloaderSettings>> {
    let identity = auth::authenticate(&state, &headers).await?;
    identity.require_admin()?;
    let integration = super::get(&state, id).await?;
    let value = request(
        &state,
        &integration,
        vec![("mode", "foxytail_settings".into())],
    )
    .await?;
    let settings = serde_json::from_value(value)
        .map_err(|_| ApiError(StatusCode::BAD_GATEWAY, "invalid_provider_response"))?;
    Ok(Json(settings))
}

#[utoipa::path(put,path="/api/v1/integrations/{id}/native-settings",operation_id="native_downloader_update",tag="integrations",params(("id"=Uuid,Path)),request_body=NativeDownloaderUpdate,responses((status=204),(status="default",body=crate::api::models::Error)),security(("bearer"=[]),("cookie"=[],"csrf"=[])))]
pub async fn update(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(id): Path<Uuid>,
    Json(input): Json<NativeDownloaderUpdate>,
) -> ApiResult<StatusCode> {
    let identity = auth::authenticate(&state, &headers).await?;
    identity.require_settings()?;
    if input.host.len() > 253
        || input.username.len() > 1024
        || input
            .password
            .as_ref()
            .is_some_and(|password| password.len() > 4096)
        || !(1..=32).contains(&input.connections)
        || input.indexer_hosts.len() > 100
    {
        return Err(ApiError(
            StatusCode::BAD_REQUEST,
            "invalid_downloader_configuration",
        ));
    }
    let integration = super::get(&state, id).await?;
    let value = request(
        &state,
        &integration,
        vec![
            ("mode", "foxytail_settings".into()),
            ("name", "save".into()),
            ("settings", serde_json::to_string(&input).unwrap()),
        ],
    )
    .await?;
    if value["status"] != true {
        return Err(ApiError(
            StatusCode::BAD_REQUEST,
            "invalid_downloader_configuration",
        ));
    }
    Ok(StatusCode::NO_CONTENT)
}
