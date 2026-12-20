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
#[schema(rename_all = "camelCase")]
pub struct Avatar {
    pub data_url: Option<String>,
}

#[utoipa::path(
    get,
    path = "/avatars/me",
    operation_id = "get_my_avatar",
    tag = "avatars",
    summary = "Get the caller's avatar",
    description = "Returns the address of the caller's profile picture.",
    responses((status = 200, description = "OK", body = Avatar)),
    extensions(("x-pureportal" = json!({"mcp": "catalog", "area": "household"})))
)]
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

#[utoipa::path(
    put,
    path = "/avatars/me",
    operation_id = "update_my_avatar",
    tag = "avatars",
    summary = "Upload the caller's avatar",
    description = "Replaces the caller's profile picture with an uploaded image.",
    request_body(content = crate::api::Binary, content_type = "application/octet-stream"),
    responses((status = 200, description = "OK", body = Avatar)),
    extensions(("x-pureportal" = json!({"mcp": "excluded", "area": "household", "reason": "Pictures are uploaded from the user's device", "maxBodyBytes": 16777216})))
)]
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

#[utoipa::path(
    delete,
    path = "/avatars/me",
    operation_id = "delete_my_avatar",
    tag = "avatars",
    summary = "Remove the caller's avatar",
    description = "Removes the caller's profile picture.",
    responses((status = 204, description = "No Content")),
    extensions(("x-pureportal" = json!({"mcp": "catalog", "area": "household"})))
)]
pub async fn remove(State(state): State<AppState>, headers: HeaderMap) -> ApiResult<StatusCode> {
    let identity = authenticate(&state, &headers).await?;
    identity.require_personal()?;
    sqlx::query("UPDATE profiles SET avatar=NULL WHERE id=$1")
        .bind(identity.profile_id)
        .execute(&state.db)
        .await?;
    Ok(StatusCode::NO_CONTENT)
}

#[utoipa::path(
    put,
    path = "/accounts/{id}/avatar",
    operation_id = "update_account_avatar",
    tag = "accounts",
    summary = "Upload an account's avatar",
    description = "Replaces an account's profile picture with an uploaded image.",
    params(("id" = Uuid, Path)),
    request_body(content = crate::api::Binary, content_type = "application/octet-stream"),
    responses((status = 200, description = "OK", body = Avatar)),
    extensions(("x-pureportal" = json!({"mcp": "excluded", "area": "household", "reason": "Pictures are uploaded from the user's device", "maxBodyBytes": 16777216})))
)]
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

#[utoipa::path(
    delete,
    path = "/accounts/{id}/avatar",
    operation_id = "delete_account_avatar",
    tag = "accounts",
    summary = "Remove an account's avatar",
    description = "Removes an account's profile picture.",
    params(("id" = Uuid, Path)),
    responses((status = 204, description = "No Content")),
    extensions(("x-pureportal" = json!({"mcp": "excluded", "area": "household", "reason": "Account pictures are managed by a person in the app"})))
)]
pub async fn remove_account(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(id): Path<Uuid>,
) -> ApiResult<StatusCode> {
    authenticate(&state, &headers).await?.require_settings()?;
    let changed = sqlx::query("UPDATE profiles SET avatar=NULL WHERE account_id=$1")
        .bind(id)
        .execute(&state.db)
        .await?
        .rows_affected();
    if changed == 0 {
        return Err(ApiError(StatusCode::NOT_FOUND, "account_not_found"));
    }
    Ok(StatusCode::NO_CONTENT)
}
