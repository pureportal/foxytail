use super::authenticate;
use crate::{
    AppState,
    error::{ApiError, ApiResult},
};
use axum::{
    Json,
    body::Bytes,
    extract::State,
    http::{HeaderMap, StatusCode},
};
use serde::Serialize;

pub const UPLOAD_LIMIT: usize = 16 * 1024 * 1024;

#[derive(Serialize, utoipa::ToSchema)]
pub struct Avatar {
    pub data_url: Option<String>,
}

#[utoipa::path(get, path = "/api/v1/auth/me/avatar", operation_id = "auth_avatar", tag = "auth", responses((status = 200, body = Avatar), (status = "default", body = crate::api::models::Error)), security(("bearer" = []), ("cookie" = [])))]
pub async fn inspect(State(state): State<AppState>, headers: HeaderMap) -> ApiResult<Json<Avatar>> {
    let identity = authenticate(&state, &headers).await?;
    let data_url = sqlx::query_scalar("SELECT avatar_data_url(avatar) FROM profiles WHERE id=$1")
        .bind(identity.profile_id)
        .fetch_one(&state.db)
        .await?;
    Ok(Json(Avatar { data_url }))
}

#[utoipa::path(put, path = "/api/v1/auth/me/avatar", operation_id = "auth_update_avatar", tag = "auth", request_body(content = Vec<u8>, content_type = "application/octet-stream"), responses((status = 200, body = Avatar), (status = "default", body = crate::api::models::Error)), security(("bearer" = []), ("cookie" = [], "csrf" = [])))]
pub async fn update(
    State(state): State<AppState>,
    headers: HeaderMap,
    body: Bytes,
) -> ApiResult<Json<Avatar>> {
    let identity = authenticate(&state, &headers).await?;
    identity.require_personal()?;
    if body.is_empty() || body.len() > UPLOAD_LIMIT {
        return Err(ApiError(StatusCode::BAD_REQUEST, "invalid_avatar"));
    }
    let image = crate::artwork::render::avatar(&state, body.to_vec())
        .await
        .map_err(|_| ApiError(StatusCode::BAD_REQUEST, "invalid_avatar"))?;
    let data_url = sqlx::query_scalar(
        "UPDATE profiles SET avatar=$2 WHERE id=$1 RETURNING avatar_data_url(avatar)",
    )
    .bind(identity.profile_id)
    .bind(image)
    .fetch_one(&state.db)
    .await?;
    Ok(Json(Avatar { data_url }))
}

#[utoipa::path(delete, path = "/api/v1/auth/me/avatar", operation_id = "auth_remove_avatar", tag = "auth", responses((status = 200, body = Avatar), (status = "default", body = crate::api::models::Error)), security(("bearer" = []), ("cookie" = [], "csrf" = [])))]
pub async fn remove(State(state): State<AppState>, headers: HeaderMap) -> ApiResult<Json<Avatar>> {
    let identity = authenticate(&state, &headers).await?;
    identity.require_personal()?;
    sqlx::query("UPDATE profiles SET avatar=NULL WHERE id=$1")
        .bind(identity.profile_id)
        .execute(&state.db)
        .await?;
    Ok(Json(Avatar { data_url: None }))
}
