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

#[derive(Deserialize, utoipa::ToSchema, serde::Serialize)]
#[schema(rename_all = "camelCase")]
#[serde(deny_unknown_fields)]
pub struct SpeechSetting {
    pub enabled: bool,
}

#[derive(Serialize, utoipa::ToSchema)]
#[schema(rename_all = "camelCase")]
pub struct Transcription {
    pub text: String,
}

fn unavailable() -> ApiError {
    ApiError(StatusCode::CONFLICT, "speech_unavailable")
}

#[utoipa::path(
    put,
    path = "/settings/speech",
    operation_id = "update_speech_settings",
    tag = "speech",
    summary = "Turn voice search on or off",
    description = "Sets whether the server transcribes voice searches. Administrators with approved settings access only.",
    request_body = SpeechSetting,
    responses((status = 200, description = "OK", body = SpeechSetting)),
    extensions(("x-pureportal" = json!({"mcp": "excluded", "area": "server", "reason": "Server settings take the administrator's PIN or password"})))
)]
pub async fn update(
    State(state): State<AppState>,
    headers: HeaderMap,
    Json(input): Json<SpeechSetting>,
) -> ApiResult<Json<SpeechSetting>> {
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
    Ok(Json(input))
}

#[utoipa::path(
    post,
    path = "/speech-models/warm-up",
    operation_id = "warm_up_speech",
    tag = "speech",
    summary = "Load the voice search model",
    description = "Loads the speech model so the next voice search answers quickly.",
    responses((status = 200, description = "OK", body = SpeechSetting)),
    extensions(("x-pureportal" = json!({"mcp": "excluded", "area": "server", "reason": "Prepares the voice search model for the app"})))
)]
pub async fn warmup(
    State(state): State<AppState>,
    headers: HeaderMap,
) -> ApiResult<Json<SpeechSetting>> {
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
    Ok(Json(SpeechSetting { enabled: true }))
}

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
