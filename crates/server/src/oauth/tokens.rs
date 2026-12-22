use crate::{
    AppState, auth,
    error::{ApiError, ApiResult},
};
use axum::{
    Json,
    extract::State,
    http::{HeaderMap, StatusCode},
    response::Response,
};
use chrono::{DateTime, Utc};
use pureportal_api::scope::Scope;
use serde::{Deserialize, Serialize};
use time::OffsetDateTime;
use utoipa::ToSchema;

#[derive(Clone, Copy, Deserialize, Serialize, ToSchema)]
pub enum AccessScope {
    #[serde(rename = "mcp:read")]
    Read,
    #[serde(rename = "mcp:write")]
    Write,
    #[serde(rename = "mcp:execute")]
    Execute,
}

impl From<Scope> for AccessScope {
    fn from(scope: Scope) -> Self {
        match scope {
            Scope::Read => AccessScope::Read,
            Scope::Write => AccessScope::Write,
            Scope::Execute => AccessScope::Execute,
        }
    }
}

impl From<AccessScope> for Scope {
    fn from(scope: AccessScope) -> Self {
        match scope {
            AccessScope::Read => Scope::Read,
            AccessScope::Write => Scope::Write,
            AccessScope::Execute => Scope::Execute,
        }
    }
}

#[derive(Deserialize, ToSchema)]
#[schema(rename_all = "camelCase")]
#[serde(deny_unknown_fields)]
pub struct AccessTokenInput {
    #[schema(min_length = 1, max_length = 100)]
    pub name: String,
    #[schema(min_items = 1, max_items = 3)]
    pub scopes: Vec<AccessScope>,
    pub expires_at: DateTime<Utc>,
}

#[derive(Serialize, ToSchema)]
#[schema(rename_all = "camelCase")]
pub struct CreatedAccessToken {
    pub id: String,
    pub name: String,
    pub scopes: Vec<AccessScope>,
    pub expires_at: DateTime<Utc>,
    pub token: String,
}

#[utoipa::path(
    post,
    path = "/access-tokens",
    operation_id = "create_access_token",
    tag = "access-tokens",
    summary = "Create an access token",
    description = "Creates a personal access token for scripts and agents that cannot sign in through a browser. Needs a recent sign-in in the browser or approved settings on a personal device. The token is shown once.",
    request_body = AccessTokenInput,
    responses((status = 201, description = "Created", body = CreatedAccessToken)),
    extensions(("x-pureportal" = json!({"mcp": "excluded", "area": "household", "reason": "Only the account owner creates tokens, in settings"})))
)]
pub async fn create_access_token(
    State(state): State<AppState>,
    headers: HeaderMap,
    Json(input): Json<AccessTokenInput>,
) -> ApiResult<Response> {
    let identity = auth::authenticate(&state, &headers).await?;
    identity.require_grown_up()?;
    identity.require_approval()?;
    let expires_at = OffsetDateTime::from_unix_timestamp(input.expires_at.timestamp())
        .map_err(|_| ApiError(StatusCode::BAD_REQUEST, "invalid_expiry"))?;
    let scopes: Vec<Scope> = input.scopes.iter().copied().map(Scope::from).collect();
    let created = state
        .oauth
        .create_personal_access_token(
            &identity.account_id.to_string(),
            &input.name,
            &scopes,
            expires_at,
        )
        .await
        .map_err(|error| ApiError(error.status, error.code))?;
    Ok(crate::api::created(
        format!("/auth/connected-apps/personal_access_token/{}", created.id),
        CreatedAccessToken {
            id: created.id,
            name: input.name.trim().to_owned(),
            scopes: input.scopes,
            expires_at: input.expires_at,
            token: created.token,
        },
    ))
}
