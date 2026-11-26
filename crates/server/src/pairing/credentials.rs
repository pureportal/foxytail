use crate::{
    AppState,
    auth::refresh::{DeviceCredential, Holder, rotate, valid_token},
    error::{ApiError, ApiResult},
};
use axum::{Json, extract::State, http::StatusCode};
use serde::Deserialize;
use uuid::Uuid;

#[derive(Deserialize, utoipa::ToSchema)]
#[serde(deny_unknown_fields)]
pub struct DeviceRefresh {
    pub server_id: Uuid,
    pub refresh_token: String,
    pub request_id: Uuid,
}

#[utoipa::path(post, path = "/api/v1/auth/device/refresh", operation_id = "pairing_refresh", tag = "pairing", request_body = DeviceRefresh, responses((status = 200, body = DeviceCredential), (status = "default", body = crate::api::models::Error)), security(()))]
pub async fn refresh(
    State(state): State<AppState>,
    Json(input): Json<DeviceRefresh>,
) -> ApiResult<Json<DeviceCredential>> {
    if !valid_token(&input.refresh_token) {
        return Err(ApiError(
            StatusCode::BAD_REQUEST,
            "invalid_refresh_credential",
        ));
    }
    if input.server_id != state.server_id {
        return Err(ApiError(StatusCode::BAD_REQUEST, "server_mismatch"));
    }
    let mut tx = state.db.begin().await?;
    super::policy::lock(&mut tx).await?;
    Ok(Json(
        rotate(
            &state,
            tx,
            &input.refresh_token,
            Holder::Device(input.request_id),
        )
        .await?,
    ))
}
