use super::{audio, model};
use crate::{
    AppState, auth,
    error::{ApiError, ApiResult},
};
use axum::{
    Json,
    body::Bytes,
    extract::State,
    http::{HeaderMap, StatusCode},
};
use serde::{Deserialize, Serialize};

#[derive(Deserialize, utoipa::ToSchema)]
#[serde(deny_unknown_fields)]
pub struct SpeechSetting {
    pub enabled: bool,
}

#[derive(Serialize, utoipa::ToSchema)]
pub struct Transcription {
    pub text: String,
}

fn unavailable() -> ApiError {
    ApiError(StatusCode::CONFLICT, "speech_unavailable")
}

#[utoipa::path(put, path = "/api/v1/speech", operation_id = "speech_update", tag = "speech", request_body = SpeechSetting, responses((status = 204), (status = "default", body = crate::api::models::Error)), security(("bearer" = []), ("cookie" = [], "csrf" = [])))]
pub async fn update(
    State(state): State<AppState>,
    headers: HeaderMap,
    Json(input): Json<SpeechSetting>,
) -> ApiResult<StatusCode> {
    auth::authenticate(&state, &headers)
        .await?
        .require_settings()?;
    if input.enabled {
        state.speech.enable(&state);
    } else if let Err(error) = state.speech.disable(&state).await {
        tracing::warn!(error_code = "speech_remove_failed", cause = %error, "Speech model removal failed");
        return Err(ApiError(
            StatusCode::INTERNAL_SERVER_ERROR,
            "speech_remove_failed",
        ));
    }
    Ok(StatusCode::NO_CONTENT)
}

#[utoipa::path(post, path = "/api/v1/speech/warmup", operation_id = "speech_warmup", tag = "speech", responses((status = 204), (status = "default", body = crate::api::models::Error)), security(("bearer" = []), ("cookie" = [], "csrf" = [])))]
pub async fn warmup(State(state): State<AppState>, headers: HeaderMap) -> ApiResult<StatusCode> {
    auth::authenticate(&state, &headers).await?;
    if !state.speech.available(&state) {
        return Err(unavailable());
    }
    let owner = state.clone();
    tokio::spawn(async move {
        if let Err(error) = owner
            .speech
            .recognizer
            .prepare(&model::directory(&owner))
            .await
        {
            tracing::warn!(error_code = "speech_load_failed", cause = %error, "Speech model could not be loaded");
        }
    });
    Ok(StatusCode::NO_CONTENT)
}

#[utoipa::path(post, path = "/api/v1/speech/transcriptions", operation_id = "speech_transcribe", tag = "speech", request_body(content = Vec<u8>, content_type = "application/octet-stream"), responses((status = 200, body = Transcription), (status = "default", body = crate::api::models::Error)), security(("bearer" = []), ("cookie" = [], "csrf" = [])))]
pub async fn transcribe(
    State(state): State<AppState>,
    headers: HeaderMap,
    body: Bytes,
) -> ApiResult<Json<Transcription>> {
    auth::authenticate(&state, &headers).await?;
    if !state.speech.available(&state) {
        return Err(unavailable());
    }
    let samples =
        audio::samples(&body).ok_or(ApiError(StatusCode::BAD_REQUEST, "speech_invalid"))?;
    let text = state
        .speech
        .recognizer
        .transcribe(&model::directory(&state), samples)
        .await
        .map_err(|error| {
            tracing::warn!(error_code = "speech_failed", cause = %error, "Speech transcription failed");
            ApiError(StatusCode::INTERNAL_SERVER_ERROR, "speech_failed")
        })?;
    if text.is_empty() {
        return Err(ApiError(StatusCode::UNPROCESSABLE_ENTITY, "speech_unclear"));
    }
    Ok(Json(Transcription { text }))
}
