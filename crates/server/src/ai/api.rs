use super::{Access, Failure, Provider};
use crate::{
    AppState, auth,
    error::{ApiError, ApiResult},
    security,
};
use axum::{
    Json,
    extract::{Path, State},
    http::{HeaderMap, StatusCode},
};
use chrono::{DateTime, Utc};
use serde::{Deserialize, Serialize};
use serde_json::Value;
use uuid::Uuid;

#[derive(Serialize, utoipa::ToSchema)]
pub struct AssistantOverview {
    pub autopilot: bool,
    pub active: Option<Uuid>,
    pub providers: Vec<ProviderOption>,
    pub connections: Vec<AssistantConnection>,
    pub activity: Vec<AssistantActivity>,
}

#[derive(Serialize, utoipa::ToSchema)]
pub struct ProviderOption {
    pub provider: Provider,
    pub vendor: String,
    pub account: String,
    pub access: Access,
    pub key_page: Option<String>,
    pub available: bool,
}

#[derive(Serialize, utoipa::ToSchema)]
#[serde(rename_all = "snake_case")]
pub enum ConnectionState {
    SigningIn,
    Ready,
    Failed,
}

#[derive(Deserialize, Serialize, utoipa::ToSchema)]
pub struct SignInStep {
    pub url: String,
    pub code: Option<String>,
    #[serde(default)]
    pub code_rejected: bool,
}

#[derive(Serialize, utoipa::ToSchema)]
pub struct AssistantConnection {
    pub id: Uuid,
    pub provider: Provider,
    pub state: ConnectionState,
    pub sign_in: Option<SignInStep>,
    pub error: Option<String>,
    pub paused_until: Option<DateTime<Utc>>,
    pub model: Option<String>,
    pub models: Vec<String>,
    pub recommended_model: Option<String>,
}

#[derive(Serialize, utoipa::ToSchema)]
#[serde(rename_all = "snake_case")]
pub enum ActivityOutcome {
    Imported,
    Rejected,
    Review,
}

#[derive(Serialize, utoipa::ToSchema)]
pub struct AssistantActivity {
    pub id: Uuid,
    pub title: String,
    pub outcome: ActivityOutcome,
    pub provider: Provider,
    pub reason: String,
    pub created_at: DateTime<Utc>,
}

#[derive(Deserialize, utoipa::ToSchema)]
#[serde(deny_unknown_fields)]
pub struct ConnectionRequest {
    pub provider: Provider,
    pub api_key: Option<String>,
}

#[derive(Deserialize, utoipa::ToSchema)]
#[serde(deny_unknown_fields)]
pub struct SignInCode {
    pub code: String,
}

#[derive(Deserialize, utoipa::ToSchema)]
#[serde(deny_unknown_fields)]
pub struct ActiveSelection {
    pub connection: Uuid,
    pub model: Option<String>,
}

#[derive(Deserialize, utoipa::ToSchema)]
#[serde(deny_unknown_fields)]
pub struct AutopilotSetting {
    pub enabled: bool,
}

type ConnectionRow = (
    Uuid,
    String,
    String,
    Option<Value>,
    Option<String>,
    Option<DateTime<Utc>>,
    Option<String>,
    Vec<String>,
);

fn connection(row: ConnectionRow) -> ApiResult<AssistantConnection> {
    let (id, provider, state, sign_in, error, paused_until, model, models) = row;
    let invalid = || {
        ApiError(
            StatusCode::INTERNAL_SERVER_ERROR,
            "response_contract_failure",
        )
    };
    let provider = Provider::from_key(&provider).ok_or_else(invalid)?;
    Ok(AssistantConnection {
        id,
        provider,
        state: match state.as_str() {
            "signing_in" => ConnectionState::SigningIn,
            "ready" => ConnectionState::Ready,
            "failed" => ConnectionState::Failed,
            _ => return Err(invalid()),
        },
        sign_in: sign_in
            .map(serde_json::from_value)
            .transpose()
            .map_err(|_| invalid())?,
        error,
        paused_until: paused_until.filter(|until| *until > Utc::now()),
        recommended_model: provider.recommended_model(&models),
        model,
        models,
    })
}

async fn connections(state: &AppState) -> ApiResult<Vec<AssistantConnection>> {
    sqlx::query_as::<_, ConnectionRow>(
        "SELECT id,provider,state,sign_in,error_code,paused_until,model,models FROM ai_connections ORDER BY priority,created_at",
    )
    .fetch_all(&state.db)
    .await?
    .into_iter()
    .map(connection)
    .collect()
}

async fn activity(state: &AppState) -> ApiResult<Vec<AssistantActivity>> {
    let rows: Vec<(Uuid, String, String, String, String, DateTime<Utc>)> = sqlx::query_as("SELECT a.id,a.title,a.outcome,a.provider,a.reason,a.created_at FROM ai_activity a JOIN requests r ON r.id=a.request_id WHERE NOT r.protected ORDER BY a.created_at DESC,a.id DESC LIMIT 30")
        .fetch_all(&state.db)
        .await?;
    rows.into_iter()
        .map(|(id, title, outcome, provider, reason, created_at)| {
            let invalid = || {
                ApiError(
                    StatusCode::INTERNAL_SERVER_ERROR,
                    "response_contract_failure",
                )
            };
            Ok(AssistantActivity {
                id,
                title,
                outcome: match outcome.as_str() {
                    "imported" => ActivityOutcome::Imported,
                    "rejected" => ActivityOutcome::Rejected,
                    "review" => ActivityOutcome::Review,
                    _ => return Err(invalid()),
                },
                provider: Provider::from_key(&provider).ok_or_else(invalid)?,
                reason,
                created_at,
            })
        })
        .collect()
}

#[utoipa::path(get, path = "/api/v1/ai", operation_id = "ai_overview", tag = "ai", responses((status = 200, body = AssistantOverview), (status = "default", body = crate::api::models::Error)), security(("bearer" = []), ("cookie" = [])))]
pub async fn overview(
    State(state): State<AppState>,
    headers: HeaderMap,
) -> ApiResult<Json<AssistantOverview>> {
    auth::authenticate(&state, &headers)
        .await?
        .require_admin()?;
    let autopilot: bool = sqlx::query_scalar("SELECT autopilot FROM ai_settings WHERE id")
        .fetch_one(&state.db)
        .await?;
    let connections = connections(&state).await?;
    Ok(Json(AssistantOverview {
        autopilot,
        active: connections
            .iter()
            .find(|connection| matches!(connection.state, ConnectionState::Ready))
            .map(|connection| connection.id),
        providers: Provider::ALL
            .into_iter()
            .map(|provider| ProviderOption {
                provider,
                vendor: provider.vendor().into(),
                account: provider.account().into(),
                access: provider.access(),
                key_page: provider.key_page().map(str::to_owned),
                available: provider.available(),
            })
            .collect(),
        connections,
        activity: activity(&state).await?,
    }))
}

fn api_key(value: &str) -> ApiResult<&str> {
    let key = value.trim();
    if !(16..=512).contains(&key.len()) || !key.bytes().all(|byte| byte.is_ascii_graphic()) {
        return Err(ApiError(StatusCode::BAD_REQUEST, "ai_key_invalid"));
    }
    Ok(key)
}

#[utoipa::path(post, path = "/api/v1/ai/connections", operation_id = "ai_connect", tag = "ai", request_body = ConnectionRequest, responses((status = 200, body = AssistantConnection), (status = "default", body = crate::api::models::Error)), security(("bearer" = []), ("cookie" = [], "csrf" = [])))]
pub async fn connect(
    State(state): State<AppState>,
    headers: HeaderMap,
    Json(input): Json<ConnectionRequest>,
) -> ApiResult<Json<AssistantConnection>> {
    auth::authenticate(&state, &headers)
        .await?
        .require_settings()?;
    let provider = input.provider;
    let (secret, models) = match (provider.access(), input.api_key.as_deref()) {
        (Access::ApiKey, Some(value)) => {
            let key = api_key(value)?;
            let models = match provider.models(key).await {
                Ok(models) => models,
                Err(Failure::Limited) => Vec::new(),
                Err(Failure::SignedOut) => {
                    return Err(ApiError(StatusCode::BAD_REQUEST, "ai_key_rejected"));
                }
                Err(Failure::Unavailable(_)) => {
                    return Err(ApiError(StatusCode::BAD_GATEWAY, "ai_unreachable"));
                }
            };
            let sealed = security::encrypt(key, &state.config.master_key)
                .map_err(|_| ApiError(StatusCode::INTERNAL_SERVER_ERROR, "encryption_failed"))?;
            (Some(sealed), models)
        }
        (Access::SignIn, None) if provider.available() => (None, Vec::new()),
        (Access::SignIn, None) => {
            return Err(ApiError(StatusCode::BAD_REQUEST, "ai_provider_unavailable"));
        }
        _ => return Err(ApiError(StatusCode::BAD_REQUEST, "invalid_request")),
    };
    let row: ConnectionRow = sqlx::query_as("INSERT INTO ai_connections(id,provider,priority,state,encrypted_secret,models) SELECT $1,$2,coalesce(max(priority),0)+1,$3,$4,$5 FROM ai_connections ON CONFLICT(provider) DO UPDATE SET state=EXCLUDED.state,encrypted_secret=EXCLUDED.encrypted_secret,models=CASE WHEN EXCLUDED.encrypted_secret IS NULL THEN ai_connections.models ELSE EXCLUDED.models END,model=CASE WHEN EXCLUDED.encrypted_secret IS NULL OR ai_connections.model=ANY(EXCLUDED.models) THEN ai_connections.model END,sign_in=NULL,encrypted_sign_in_code=NULL,sign_in_owner=NULL,sign_in_lease_until=NULL,error_code=NULL,paused_until=NULL,updated_at=now() RETURNING id,provider,state,sign_in,error_code,paused_until,model,models")
        .bind(Uuid::new_v4())
        .bind(provider.key())
        .bind(if secret.is_some() { "ready" } else { "signing_in" })
        .bind(secret)
        .bind(models)
        .fetch_one(&state.db)
        .await?;
    Ok(Json(connection(row)?))
}

#[utoipa::path(post, path = "/api/v1/ai/connections/{id}/code", operation_id = "ai_sign_in_code", tag = "ai", params(("id" = Uuid, Path)), request_body = SignInCode, responses((status = 204), (status = "default", body = crate::api::models::Error)), security(("bearer" = []), ("cookie" = [], "csrf" = [])))]
pub async fn code(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(id): Path<Uuid>,
    Json(input): Json<SignInCode>,
) -> ApiResult<StatusCode> {
    auth::authenticate(&state, &headers)
        .await?
        .require_settings()?;
    let code = input.code.trim();
    if code.is_empty() || code.len() > 2048 || code.chars().any(char::is_control) {
        return Err(ApiError(StatusCode::BAD_REQUEST, "ai_code_invalid"));
    }
    let sealed = security::encrypt(code, &state.config.master_key)
        .map_err(|_| ApiError(StatusCode::INTERNAL_SERVER_ERROR, "encryption_failed"))?;
    let updated = sqlx::query("UPDATE ai_connections SET encrypted_sign_in_code=$2,sign_in=sign_in-'code_rejected',updated_at=now() WHERE id=$1 AND state='signing_in' AND sign_in IS NOT NULL AND sign_in->>'code' IS NULL")
        .bind(id)
        .bind(sealed)
        .execute(&state.db)
        .await?;
    if updated.rows_affected() == 0 {
        return Err(ApiError(StatusCode::CONFLICT, "ai_code_not_expected"));
    }
    Ok(StatusCode::NO_CONTENT)
}

#[utoipa::path(delete, path = "/api/v1/ai/connections/{id}", operation_id = "ai_disconnect", tag = "ai", params(("id" = Uuid, Path)), responses((status = 204), (status = "default", body = crate::api::models::Error)), security(("bearer" = []), ("cookie" = [], "csrf" = [])))]
pub async fn disconnect(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(id): Path<Uuid>,
) -> ApiResult<StatusCode> {
    auth::authenticate(&state, &headers)
        .await?
        .require_settings()?;
    let deleted = sqlx::query("DELETE FROM ai_connections WHERE id=$1")
        .bind(id)
        .execute(&state.db)
        .await?;
    if deleted.rows_affected() == 0 {
        return Err(ApiError(StatusCode::NOT_FOUND, "unavailable"));
    }
    Ok(StatusCode::NO_CONTENT)
}

#[utoipa::path(put, path = "/api/v1/ai/active", operation_id = "ai_activate", tag = "ai", request_body = ActiveSelection, responses((status = 204), (status = "default", body = crate::api::models::Error)), security(("bearer" = []), ("cookie" = [], "csrf" = [])))]
pub async fn activate(
    State(state): State<AppState>,
    headers: HeaderMap,
    Json(input): Json<ActiveSelection>,
) -> ApiResult<StatusCode> {
    auth::authenticate(&state, &headers)
        .await?
        .require_settings()?;
    let model = input
        .model
        .as_deref()
        .map(str::trim)
        .filter(|model| !model.is_empty());
    let updated = sqlx::query("UPDATE ai_connections SET priority=(SELECT min(priority)-1 FROM ai_connections),model=$2,updated_at=now() WHERE id=$1 AND state='ready' AND ($2::text IS NULL OR $2=ANY(models))")
        .bind(input.connection)
        .bind(model)
        .execute(&state.db)
        .await?;
    if updated.rows_affected() == 0 {
        return Err(ApiError(StatusCode::CONFLICT, "ai_selection_unavailable"));
    }
    Ok(StatusCode::NO_CONTENT)
}

#[utoipa::path(put, path = "/api/v1/ai/autopilot", operation_id = "ai_autopilot", tag = "ai", request_body = AutopilotSetting, responses((status = 204), (status = "default", body = crate::api::models::Error)), security(("bearer" = []), ("cookie" = [], "csrf" = [])))]
pub async fn autopilot(
    State(state): State<AppState>,
    headers: HeaderMap,
    Json(input): Json<AutopilotSetting>,
) -> ApiResult<StatusCode> {
    auth::authenticate(&state, &headers)
        .await?
        .require_settings()?;
    sqlx::query("UPDATE ai_settings SET autopilot=$1 WHERE id")
        .bind(input.enabled)
        .execute(&state.db)
        .await?;
    Ok(StatusCode::NO_CONTENT)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn api_keys_are_trimmed_and_rejected_when_malformed() {
        assert_eq!(
            api_key("  sk-0123456789abcdef  ").unwrap(),
            "sk-0123456789abcdef"
        );
        for key in ["short", "sk-0123456789 abcdef", &"x".repeat(513)] {
            assert_eq!(api_key(key).unwrap_err().1, "ai_key_invalid");
        }
    }
}
