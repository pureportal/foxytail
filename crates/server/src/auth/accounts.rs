use crate::{
    AppState,
    error::{ApiError, ApiResult},
    security,
};
use axum::{
    Json,
    extract::{Path, State},
    http::{HeaderMap, StatusCode},
};
use serde::Deserialize;
use sqlx::PgConnection;
use uuid::Uuid;

#[derive(Deserialize, utoipa::ToSchema)]
pub struct AccountInput {
    pub username: String,
    pub password: String,
    pub adult: bool,
    #[serde(default)]
    pub admin: bool,
}

pub async fn insert_account(state: &AppState, input: AccountInput) -> ApiResult<Uuid> {
    let mut transaction = state.db.begin().await?;
    let account = insert(&mut transaction, input, state.config.password_min_length).await?;
    transaction.commit().await?;
    Ok(account)
}

pub(crate) async fn insert(
    connection: &mut PgConnection,
    input: AccountInput,
    password_min_length: usize,
) -> ApiResult<Uuid> {
    if input.username.trim().is_empty()
        || input.username.len() > 64
        || input.password.len() > 1024
        || input.admin && !input.adult
    {
        return Err(ApiError(StatusCode::BAD_REQUEST, "invalid_account"));
    }
    if input.password.chars().count() < password_min_length {
        return Err(ApiError(StatusCode::BAD_REQUEST, "password_too_short"));
    }
    let password_hash =
        tokio::task::spawn_blocking(move || security::hash_password(&input.password))
            .await
            .map_err(|_| ApiError(StatusCode::INTERNAL_SERVER_ERROR, "password_hash_failed"))?
            .map_err(|_| ApiError(StatusCode::INTERNAL_SERVER_ERROR, "password_hash_failed"))?;
    let account = Uuid::new_v4();
    sqlx::query(
        "INSERT INTO accounts(id,username,password_hash,admin,adult) VALUES($1,$2,$3,$4,$5)",
    )
    .bind(account)
    .bind(&input.username)
    .bind(password_hash)
    .bind(input.admin)
    .bind(input.adult)
    .execute(&mut *connection)
    .await?;
    sqlx::query("INSERT INTO profiles(id,account_id,name,adult) VALUES($1,$2,$3,$4)")
        .bind(Uuid::new_v4())
        .bind(account)
        .bind(input.username)
        .bind(input.adult)
        .execute(connection)
        .await?;
    Ok(account)
}

#[derive(Deserialize, utoipa::ToSchema)]
#[serde(deny_unknown_fields)]
pub struct PasswordInput {
    password: String,
}

#[utoipa::path(put, path = "/api/v1/accounts/{id}/password", operation_id = "auth_reset_account_password", tag = "auth", params(("id" = Uuid, Path)), request_body = PasswordInput, responses((status = 204), (status = "default", body = crate::api::models::Error)), security(("bearer" = []), ("cookie" = [], "csrf" = [])))]
pub async fn reset_account_password(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(id): Path<Uuid>,
    Json(input): Json<PasswordInput>,
) -> ApiResult<StatusCode> {
    super::authenticate(&state, &headers)
        .await?
        .require_admin()?;
    let username: String = sqlx::query_scalar("SELECT username FROM accounts WHERE id=$1")
        .bind(id)
        .fetch_optional(&state.db)
        .await?
        .ok_or(ApiError(StatusCode::NOT_FOUND, "account_not_found"))?;
    super::recovery::reset_password(&state, &username, input.password).await?;
    Ok(StatusCode::NO_CONTENT)
}
