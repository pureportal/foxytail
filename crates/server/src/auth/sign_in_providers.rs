use crate::{
    AppState, auth,
    error::{ApiError, ApiResult},
};
use axum::{
    Json,
    extract::{Path, State},
    http::{HeaderMap, StatusCode},
};
use pureportal_auth::{ClientAuthMethod, Connection, ConnectionInput, ConnectionTemplate, JitMode};
use serde::{Deserialize, Serialize};
use uuid::Uuid;

#[derive(Serialize, utoipa::ToSchema)]
pub struct SignInProvider {
    pub id: Uuid,
    pub issuer: String,
    pub client_id: String,
    pub status: String,
}

impl From<Connection> for SignInProvider {
    fn from(connection: Connection) -> Self {
        Self {
            id: connection.id,
            issuer: connection.issuer,
            client_id: connection.client_id,
            status: connection.status,
        }
    }
}

#[derive(Deserialize, utoipa::ToSchema)]
#[serde(deny_unknown_fields)]
pub struct SignInProviderInput {
    issuer: String,
    client_id: String,
    client_secret: String,
}

#[utoipa::path(get, path = "/api/v1/server/sign-in-providers", operation_id = "sign_in_providers", tag = "auth", responses((status = 200, body = Vec<SignInProvider>), (status = "default", body = crate::api::models::Error)), security(("cookie" = [])))]
pub async fn list(
    State(state): State<AppState>,
    headers: HeaderMap,
) -> ApiResult<Json<Vec<SignInProvider>>> {
    let identity = auth::authenticate(&state, &headers).await?;
    identity.require_admin()?;
    let connections = state.auth.instance_connections().await?;
    Ok(Json(connections.into_iter().map(Into::into).collect()))
}

#[utoipa::path(post, path = "/api/v1/server/sign-in-providers", operation_id = "sign_in_provider_save", tag = "auth", request_body = SignInProviderInput, responses((status = 200, body = SignInProvider), (status = "default", body = crate::api::models::Error)), security(("cookie" = [], "csrf" = [])))]
pub async fn save(
    State(state): State<AppState>,
    headers: HeaderMap,
    Json(input): Json<SignInProviderInput>,
) -> ApiResult<Json<SignInProvider>> {
    let identity = auth::authenticate(&state, &headers).await?;
    identity.require_admin()?;
    identity.require_step_up()?;
    let invalid = || ApiError(StatusCode::BAD_REQUEST, "invalid_sign_in_provider");
    let issuer = input.issuer.trim();
    let client_id = input.client_id.trim();
    if issuer.is_empty()
        || issuer.len() > 2048
        || client_id.is_empty()
        || client_id.len() > 512
        || input.client_secret.is_empty()
        || input.client_secret.len() > 4096
    {
        return Err(invalid());
    }
    let connection = state
        .auth
        .save_instance_connection(ConnectionInput {
            template: ConnectionTemplate::Generic,
            issuer: issuer.into(),
            client_id: client_id.into(),
            client_auth: ClientAuthMethod::ClientSecretPost,
            client_secret: Some(input.client_secret),
            jit_mode: JitMode::Off,
            default_role: "member".into(),
            enforced: false,
        })
        .await
        .map_err(|error| {
            tracing::info!(error = %error, "Sign-in provider was rejected");
            invalid()
        })?;
    Ok(Json(connection.into()))
}

#[utoipa::path(delete, path = "/api/v1/server/sign-in-providers/{id}", operation_id = "sign_in_provider_remove", tag = "auth", params(("id" = Uuid, Path)), responses((status = 204), (status = "default", body = crate::api::models::Error)), security(("cookie" = [], "csrf" = [])))]
pub async fn remove(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(id): Path<Uuid>,
) -> ApiResult<StatusCode> {
    let identity = auth::authenticate(&state, &headers).await?;
    identity.require_admin()?;
    identity.require_step_up()?;
    if state.auth.remove_instance_connection(id).await? {
        Ok(StatusCode::NO_CONTENT)
    } else {
        Err(ApiError(StatusCode::NOT_FOUND, "not_found"))
    }
}
