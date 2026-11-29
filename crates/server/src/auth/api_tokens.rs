use crate::{
    AppState, auth,
    error::{ApiError, ApiResult},
    security,
};
use axum::{Json, extract::State, http::HeaderMap, http::StatusCode};
use serde::{Deserialize, Serialize};
use uuid::Uuid;

const NAME_LIMIT: usize = 64;

#[derive(Deserialize, utoipa::ToSchema)]
pub struct ApiTokenInput {
    name: String,
}

#[derive(Serialize, utoipa::ToSchema)]
pub struct CreatedApiToken {
    id: Uuid,
    name: String,
    token: String,
}

#[utoipa::path(post, path = "/api/v1/auth/api-tokens", operation_id = "auth_create_api_token", tag = "auth", request_body = ApiTokenInput, responses((status = 201, body = CreatedApiToken), (status = "default", body = crate::api::models::Error)), security(("bearer" = []), ("cookie" = [], "csrf" = [])))]
pub async fn create(
    State(state): State<AppState>,
    headers: HeaderMap,
    Json(input): Json<ApiTokenInput>,
) -> ApiResult<(StatusCode, Json<CreatedApiToken>)> {
    let identity = auth::authenticate(&state, &headers).await?;
    identity.require_personal()?;
    identity.require_grown_up()?;
    if identity.admin {
        identity.require_settings()?;
    }
    let name = input.name.trim();
    if name.is_empty() || name.chars().count() > NAME_LIMIT {
        return Err(ApiError(StatusCode::BAD_REQUEST, "invalid_name"));
    }
    let token = security::token();
    let id = Uuid::new_v4();
    sqlx::query("INSERT INTO sessions(id,account_id,profile_id,token_hash,csrf,device_name,device,administration,api_token,expires_at,access_expires_at) VALUES($1,$2,$3,$4,$5,$6,false,$7,true,'9999-12-31T00:00:00Z','9999-12-31T00:00:00Z')")
        .bind(id)
        .bind(identity.account_id)
        .bind(identity.profile_id)
        .bind(security::digest(&token))
        .bind(security::token())
        .bind(name)
        .bind(identity.admin)
        .execute(&state.db)
        .await?;
    Ok((
        StatusCode::CREATED,
        Json(CreatedApiToken {
            id,
            name: name.to_owned(),
            token,
        }),
    ))
}
