use super::{AccountInput, accounts, browser, login_response, session_identity, throttle};
use crate::{
    AppState,
    error::{ApiError, ApiResult},
};
use axum::{Json, extract::State, http::StatusCode, response::Response};
use serde::{Deserialize, Serialize};
use sqlx::PgConnection;
use uuid::Uuid;

#[derive(Serialize, utoipa::ToSchema)]
pub struct SetupStatus {
    pub required: bool,
    pub password_min_length: usize,
}

#[derive(Deserialize, utoipa::ToSchema)]
#[serde(deny_unknown_fields)]
pub struct SetupAccount {
    pub username: String,
    pub password: String,
}

#[utoipa::path(get, path = "/api/v1/setup", operation_id = "setup_status", tag = "auth", responses((status = 200, body = SetupStatus), (status = "default", body = crate::api::models::Error)), security(()))]
pub async fn status(State(state): State<AppState>) -> ApiResult<Json<SetupStatus>> {
    let exists: bool = sqlx::query_scalar("SELECT EXISTS(SELECT 1 FROM accounts)")
        .fetch_one(&state.db)
        .await?;
    Ok(Json(SetupStatus {
        required: !exists,
        password_min_length: state.config.password_min_length,
    }))
}

pub async fn bootstrap(state: &AppState, input: SetupAccount) -> ApiResult<Uuid> {
    let mut transaction = state.db.begin().await?;
    let account = first_account(&mut transaction, input, state.config.password_min_length).await?;
    transaction.commit().await?;
    Ok(account)
}

async fn first_account(
    connection: &mut PgConnection,
    input: SetupAccount,
    password_min_length: usize,
) -> ApiResult<Uuid> {
    sqlx::query("SELECT pg_advisory_xact_lock(hashtextextended(current_schema() || ':setup', 0))")
        .execute(&mut *connection)
        .await?;
    let exists: bool = sqlx::query_scalar("SELECT EXISTS(SELECT 1 FROM accounts)")
        .fetch_one(&mut *connection)
        .await?;
    if exists {
        return Err(ApiError(StatusCode::CONFLICT, "setup_complete"));
    }
    accounts::insert(
        connection,
        AccountInput {
            name: None,
            child: false,
            birth_year: None,
            rating_offset: 0,
            username: input.username,
            password: input.password,
            admin: true,
            adult: true,
        },
        password_min_length,
    )
    .await
}

#[utoipa::path(post, path = "/api/v1/setup", operation_id = "setup_create", tag = "auth", request_body = SetupAccount, responses((status = 200, body = crate::auth::Identity), (status = "default", body = crate::api::models::Error)), security(()))]
pub async fn create(
    State(state): State<AppState>,
    headers: axum::http::HeaderMap,
    Json(input): Json<SetupAccount>,
) -> ApiResult<Response> {
    throttle(&state, "setup_global", 10).await?;
    let mut transaction = state.db.begin().await?;
    let account = first_account(&mut transaction, input, state.config.password_min_length).await?;
    let profile = sqlx::query_scalar("SELECT id FROM profiles WHERE account_id=$1")
        .bind(account)
        .fetch_one(&mut *transaction)
        .await?;
    let browser_key = browser::browser_key(&headers);
    let credential = browser::insert_browser_session(
        &mut transaction,
        state.server_id,
        account,
        profile,
        &headers,
        &browser_key,
    )
    .await?;
    let identity = session_identity(&mut transaction, credential.session_id, profile).await?;
    transaction.commit().await?;
    Ok(login_response(
        &state,
        &headers,
        &credential,
        identity,
        browser_key,
    ))
}
