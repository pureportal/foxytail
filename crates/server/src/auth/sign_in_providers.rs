use crate::{
    AppState, auth,
    error::{ApiError, ApiResult},
};
use axum::{
    Json,
    extract::{Path, Query, State},
    http::{HeaderMap, StatusCode},
};
use pureportal_api::cursor::Page;
use pureportal_auth::{ClientAuthMethod, Connection, ConnectionInput, ConnectionTemplate, JitMode};
use serde::{Deserialize, Serialize};
use uuid::Uuid;

#[derive(Serialize, utoipa::ToSchema)]
#[schema(rename_all = "camelCase")]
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
#[schema(rename_all = "camelCase")]
#[serde(deny_unknown_fields)]
pub struct SignInProviderInput {
    #[schema(max_length = 2048)]
    issuer: String,
    #[schema(max_length = 512)]
    client_id: String,
    #[schema(max_length = 4096)]
    client_secret: String,
}

#[utoipa::path(
    get,
    path = "/sign-in-providers",
    operation_id = "list_sign_in_providers",
    tag = "sign-in-providers",
    summary = "List sign-in providers",
    description = "Lists the identity providers people can sign in with.",
    params(crate::api::Pagination),
    responses((status = 200, description = "OK", body = Page<SignInProvider>)),
    extensions(("x-pureportal" = json!({"mcp": "excluded", "area": "household", "reason": "Sign-in settings are changed by a person in the app"})))
)]
pub async fn list(
    State(state): State<AppState>,
    headers: HeaderMap,
    Query(page): Query<crate::api::Pagination>,
) -> ApiResult<Json<Page<SignInProvider>>> {
    let identity = auth::authenticate(&state, &headers).await?;
    identity.require_admin()?;
    let connections = state.auth.instance_connections().await?;
    Ok(Json(page.apply(
        connections.into_iter().map(Into::into).collect(),
        |provider: &SignInProvider| provider.id,
    )?))
}

#[utoipa::path(
    post,
    path = "/sign-in-providers",
    operation_id = "save_sign_in_provider",
    tag = "sign-in-providers",
    summary = "Add or change a sign-in provider",
    description = "Adds an identity provider people can sign in with, or changes one.",
    request_body = SignInProviderInput,
    responses((status = 200, description = "OK", body = SignInProvider)),
    extensions(("x-pureportal" = json!({"mcp": "excluded", "area": "household", "reason": "Sign-in settings are changed by a person in the app"})))
)]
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

#[utoipa::path(
    delete,
    path = "/sign-in-providers/{id}",
    operation_id = "delete_sign_in_provider",
    tag = "sign-in-providers",
    summary = "Remove a sign-in provider",
    description = "Stops offering an identity provider for sign-in.",
    params(("id" = Uuid, Path)),
    responses((status = 204, description = "No Content")),
    extensions(("x-pureportal" = json!({"mcp": "excluded", "area": "household", "reason": "Sign-in settings are changed by a person in the app"})))
)]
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
