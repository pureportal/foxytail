use super::authenticate;
use crate::{
    AppState,
    error::{ApiError, ApiResult},
};
use axum::{
    Json,
    body::Bytes,
    extract::{Path, State},
    http::{HeaderMap, StatusCode},
};
use serde::Serialize;
use uuid::Uuid;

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

async fn render(state: &AppState, body: Bytes) -> ApiResult<Vec<u8>> {
    if body.is_empty() || body.len() > UPLOAD_LIMIT {
        return Err(ApiError(StatusCode::BAD_REQUEST, "invalid_avatar"));
    }
    crate::artwork::render::avatar(state, body.to_vec())
        .await
        .map_err(|_| ApiError(StatusCode::BAD_REQUEST, "invalid_avatar"))
}

#[utoipa::path(put, path = "/api/v1/auth/me/avatar", operation_id = "auth_update_avatar", tag = "auth", request_body(content = Vec<u8>, content_type = "application/octet-stream"), responses((status = 200, body = Avatar), (status = "default", body = crate::api::models::Error)), security(("bearer" = []), ("cookie" = [], "csrf" = [])))]
pub async fn update(
    State(state): State<AppState>,
    headers: HeaderMap,
    body: Bytes,
) -> ApiResult<Json<Avatar>> {
    let identity = authenticate(&state, &headers).await?;
    identity.require_personal()?;
    let image = render(&state, body).await?;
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

#[utoipa::path(put, path = "/api/v1/accounts/{id}/avatar", operation_id = "auth_update_account_avatar", tag = "auth", params(("id" = Uuid, Path)), request_body(content = Vec<u8>, content_type = "application/octet-stream"), responses((status = 200, body = Avatar), (status = "default", body = crate::api::models::Error)), security(("bearer" = []), ("cookie" = [], "csrf" = [])))]
pub async fn update_account(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(id): Path<Uuid>,
    body: Bytes,
) -> ApiResult<Json<Avatar>> {
    authenticate(&state, &headers).await?.require_settings()?;
    let image = render(&state, body).await?;
    let data_url = sqlx::query_scalar(
        "UPDATE profiles SET avatar=$2 WHERE account_id=$1 RETURNING avatar_data_url(avatar)",
    )
    .bind(id)
    .bind(image)
    .fetch_optional(&state.db)
    .await?
    .ok_or(ApiError(StatusCode::NOT_FOUND, "account_not_found"))?;
    Ok(Json(Avatar { data_url }))
}

#[utoipa::path(delete, path = "/api/v1/accounts/{id}/avatar", operation_id = "auth_remove_account_avatar", tag = "auth", params(("id" = Uuid, Path)), responses((status = 200, body = Avatar), (status = "default", body = crate::api::models::Error)), security(("bearer" = []), ("cookie" = [], "csrf" = [])))]
pub async fn remove_account(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(id): Path<Uuid>,
) -> ApiResult<Json<Avatar>> {
    authenticate(&state, &headers).await?.require_settings()?;
    let changed = sqlx::query("UPDATE profiles SET avatar=NULL WHERE account_id=$1")
        .bind(id)
        .execute(&state.db)
        .await?
        .rows_affected();
    if changed == 0 {
        return Err(ApiError(StatusCode::NOT_FOUND, "account_not_found"));
    }
    Ok(Json(Avatar { data_url: None }))
}
