use super::{
    Access, Failure, Provider, WebSource,
    history::{RunAttempt, RunResult, Task},
    openrouter,
};
use crate::{
    AppState, auth,
    error::{ApiError, ApiResult},
    security,
};
use axum::{
    Json,
    extract::{Path, Query, State},
    http::{HeaderMap, StatusCode, header},
    response::{Html, IntoResponse, Response},
};
use chrono::{DateTime, Utc};
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};
use uuid::Uuid;

#[derive(Serialize, utoipa::ToSchema)]
pub struct AssistantOverview {
    pub autopilot: bool,
    pub active: Option<Uuid>,
    pub providers: Vec<ProviderOption>,
    pub connections: Vec<AssistantConnection>,
    pub speech: crate::speech::SpeechStatus,
}

#[derive(Serialize, utoipa::ToSchema)]
pub struct ProviderOption {
    pub provider: Provider,
    pub vendor: String,
    pub account: String,
    pub access: Access,
    pub key_page: Option<String>,
    pub available: bool,
    pub web_search: bool,
}

#[derive(Serialize, utoipa::ToSchema)]
#[serde(rename_all = "snake_case")]
pub enum ConnectionState {
    SigningIn,
    Ready,
    Failed,
}

#[derive(Clone, Copy, Deserialize, Serialize, utoipa::ToSchema)]
#[serde(rename_all = "snake_case")]
pub enum SignInPhase {
    Preparing,
    Installing,
    Waiting,
    Testing,
}

#[derive(Deserialize, Serialize, utoipa::ToSchema)]
pub struct SignInStep {
    pub phase: SignInPhase,
    #[serde(default)]
    pub progress: Option<f64>,
    #[serde(default)]
    pub url: Option<String>,
    #[serde(default)]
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
pub enum RunState {
    Running,
    Answered,
    Failed,
    Waiting,
}

#[derive(Serialize, utoipa::ToSchema)]
pub struct AssistantRun {
    pub id: Uuid,
    pub task: Task,
    pub title: String,
    pub state: RunState,
    pub result: Option<RunResult>,
    pub summary: Option<String>,
    pub provider: Option<Provider>,
    pub model: Option<String>,
    pub attempts: Vec<RunAttempt>,
    pub sources: Vec<WebSource>,
    pub request_id: Option<Uuid>,
    pub created_at: DateTime<Utc>,
    pub finished_at: Option<DateTime<Utc>>,
}

#[derive(Serialize, utoipa::ToSchema)]
pub struct AssistantHistory {
    pub runs: Vec<AssistantRun>,
    pub next: Option<DateTime<Utc>>,
}

#[derive(Deserialize, utoipa::IntoParams)]
#[into_params(parameter_in = Query)]
pub struct HistoryQuery {
    pub before: Option<DateTime<Utc>>,
    pub task: Option<Task>,
    pub request: Option<Uuid>,
    #[serde(default)]
    pub failed: bool,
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

#[derive(Deserialize)]
pub struct Callback {
    pub code: Option<String>,
    pub state: Option<String>,
}

fn contract_failure() -> ApiError {
    ApiError(
        StatusCode::INTERNAL_SERVER_ERROR,
        "response_contract_failure",
    )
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

const CONNECTION_COLUMNS: &str = "id,provider,state,sign_in,error_code,paused_until,model,models";

fn connection(row: ConnectionRow) -> ApiResult<AssistantConnection> {
    let (id, provider, state, sign_in, error, paused_until, model, models) = row;
    let provider = Provider::from_key(&provider).ok_or_else(contract_failure)?;
    Ok(AssistantConnection {
        id,
        provider,
        state: match state.as_str() {
            "signing_in" => ConnectionState::SigningIn,
            "ready" => ConnectionState::Ready,
            "failed" => ConnectionState::Failed,
            _ => return Err(contract_failure()),
        },
        sign_in: sign_in
            .map(serde_json::from_value)
            .transpose()
            .map_err(|_| contract_failure())?,
        error,
        paused_until: paused_until.filter(|until| *until > Utc::now()),
        recommended_model: provider.recommended_model(&models),
        model,
        models,
    })
}

async fn connections(state: &AppState) -> ApiResult<Vec<AssistantConnection>> {
    sqlx::query_as::<_, ConnectionRow>(sqlx::AssertSqlSafe(format!(
        "SELECT {CONNECTION_COLUMNS} FROM ai_connections ORDER BY priority,created_at"
    )))
    .fetch_all(&state.db)
    .await?
    .into_iter()
    .map(connection)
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
                web_search: provider.searches_web(),
            })
            .collect(),
        connections,
        speech: state.speech.status(&state),
    }))
}

type RunRow = (
    Uuid,
    String,
    String,
    String,
    Option<String>,
    Option<String>,
    Option<String>,
    Option<String>,
    Value,
    Value,
    Option<Uuid>,
    DateTime<Utc>,
    Option<DateTime<Utc>>,
);

fn assistant_run(row: RunRow) -> ApiResult<AssistantRun> {
    let (
        id,
        task,
        title,
        state,
        result,
        summary,
        provider,
        model,
        attempts,
        sources,
        request_id,
        created_at,
        finished_at,
    ) = row;
    Ok(AssistantRun {
        id,
        task: Task::from_key(&task).ok_or_else(contract_failure)?,
        title,
        state: match state.as_str() {
            "running" => RunState::Running,
            "answered" => RunState::Answered,
            "failed" => RunState::Failed,
            "waiting" => RunState::Waiting,
            _ => return Err(contract_failure()),
        },
        result: result
            .map(|result| RunResult::from_key(&result).ok_or_else(contract_failure))
            .transpose()?,
        summary,
        provider: provider
            .map(|provider| Provider::from_key(&provider).ok_or_else(contract_failure))
            .transpose()?,
        model,
        attempts: serde_json::from_value(attempts).map_err(|_| contract_failure())?,
        sources: serde_json::from_value(sources).map_err(|_| contract_failure())?,
        request_id,
        created_at,
        finished_at,
    })
}

const HISTORY_PAGE: i64 = 40;

#[utoipa::path(get, path = "/api/v1/ai/history", operation_id = "ai_history", tag = "ai", params(HistoryQuery), responses((status = 200, body = AssistantHistory), (status = "default", body = crate::api::models::Error)), security(("bearer" = []), ("cookie" = [])))]
pub async fn history(
    State(state): State<AppState>,
    headers: HeaderMap,
    Query(query): Query<HistoryQuery>,
) -> ApiResult<Json<AssistantHistory>> {
    let identity = auth::authenticate(&state, &headers).await?;
    identity.require_admin()?;
    let rows: Vec<RunRow> = sqlx::query_as("SELECT a.id,a.task,a.title,a.state,a.result,a.summary,a.provider,a.model,a.attempts,a.sources,a.request_id,a.created_at,a.finished_at FROM ai_runs a LEFT JOIN requests r ON r.id=a.request_id WHERE (r.id IS NULL OR NOT r.protected OR (r.profile_id=$5 AND $6)) AND ($1::timestamptz IS NULL OR a.created_at<$1) AND ($2::text IS NULL OR a.task=$2) AND ($3::uuid IS NULL OR a.request_id=$3) AND (NOT $4 OR a.state='failed') ORDER BY a.created_at DESC,a.id DESC LIMIT $7")
        .bind(query.before)
        .bind(query.task.map(Task::key))
        .bind(query.request)
        .bind(query.failed)
        .bind(identity.profile_id)
        .bind(identity.unlocked)
        .bind(HISTORY_PAGE + 1)
        .fetch_all(&state.db)
        .await?;
    let mut runs = rows
        .into_iter()
        .map(assistant_run)
        .collect::<ApiResult<Vec<_>>>()?;
    let next = (runs.len() as i64 > HISTORY_PAGE).then(|| {
        runs.truncate(HISTORY_PAGE as usize);
        runs.last().map(|run| run.created_at)
    });
    Ok(Json(AssistantHistory {
        runs,
        next: next.flatten(),
    }))
}

fn api_key(value: &str) -> ApiResult<&str> {
    let key = value.trim();
    if !(16..=512).contains(&key.len()) || !key.bytes().all(|byte| byte.is_ascii_graphic()) {
        return Err(ApiError(StatusCode::BAD_REQUEST, "ai_key_invalid"));
    }
    Ok(key)
}

fn callback_url(state: &AppState, headers: &HeaderMap) -> ApiResult<url::Url> {
    state
        .config
        .public_origin(headers)
        .and_then(|origin| origin.join("/api/v1/ai/callback").ok())
        .ok_or(ApiError(StatusCode::BAD_REQUEST, "invalid_host"))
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
    let mut secret = None;
    let mut models = Vec::new();
    let mut sign_in = None;
    let mut verifier = None;
    let mut sign_in_state = None;
    match (provider.access(), input.api_key.as_deref()) {
        (Access::ApiKey, Some(value)) => {
            let key = api_key(value)?;
            models = match provider.models(key).await {
                Ok(models) => models,
                Err(Failure::Limited) => Vec::new(),
                Err(Failure::SignedOut) => {
                    return Err(ApiError(StatusCode::BAD_REQUEST, "ai_key_rejected"));
                }
                Err(Failure::Unavailable(_)) => {
                    return Err(ApiError(StatusCode::BAD_GATEWAY, "ai_unreachable"));
                }
            };
            secret = Some(seal(&state, key)?);
        }
        (Access::Redirect, None) => {
            let token = security::token();
            let authorization = openrouter::authorize(&callback_url(&state, &headers)?, &token);
            verifier = Some(seal(&state, &authorization.verifier)?);
            sign_in_state = Some(security::digest(&token));
            sign_in = Some(json!({"phase": "waiting", "url": authorization.url}));
        }
        (Access::SignIn, None) if provider.available() => {}
        (Access::SignIn, None) => {
            return Err(ApiError(StatusCode::BAD_REQUEST, "ai_provider_unavailable"));
        }
        _ => return Err(ApiError(StatusCode::BAD_REQUEST, "invalid_request")),
    }
    let row: ConnectionRow = sqlx::query_as(sqlx::AssertSqlSafe(format!("INSERT INTO ai_connections(id,provider,priority,state,encrypted_secret,models,sign_in,encrypted_verifier,sign_in_state) SELECT $1,$2,coalesce(max(priority),0)+1,$3,$4,$5,$6,$7,$8 FROM ai_connections ON CONFLICT(provider) DO UPDATE SET state=EXCLUDED.state,encrypted_secret=EXCLUDED.encrypted_secret,models=CASE WHEN EXCLUDED.encrypted_secret IS NULL THEN ai_connections.models ELSE EXCLUDED.models END,model=CASE WHEN EXCLUDED.encrypted_secret IS NULL OR ai_connections.model=ANY(EXCLUDED.models) THEN ai_connections.model END,sign_in=EXCLUDED.sign_in,encrypted_verifier=EXCLUDED.encrypted_verifier,sign_in_state=EXCLUDED.sign_in_state,encrypted_sign_in_code=NULL,sign_in_owner=NULL,sign_in_lease_until=NULL,error_code=NULL,paused_until=NULL,updated_at=now() RETURNING {CONNECTION_COLUMNS}")))
        .bind(Uuid::new_v4())
        .bind(provider.key())
        .bind(if secret.is_some() { "ready" } else { "signing_in" })
        .bind(secret)
        .bind(models)
        .bind(sign_in)
        .bind(verifier)
        .bind(sign_in_state)
        .fetch_one(&state.db)
        .await?;
    Ok(Json(connection(row)?))
}

fn seal(state: &AppState, value: &str) -> ApiResult<String> {
    security::encrypt(value, &state.config.master_key)
        .map_err(|_| ApiError(StatusCode::INTERNAL_SERVER_ERROR, "encryption_failed"))
}

fn callback_page(connected: bool) -> Response {
    let message = if connected {
        "Connected. You can close this window."
    } else {
        "Sign-in did not finish. Close this window and try again."
    };
    (
        [(header::CACHE_CONTROL, "no-store")],
        Html(format!(
            "<!doctype html><html lang=\"en\"><head><meta charset=\"utf-8\"><meta name=\"viewport\" content=\"width=device-width,initial-scale=1\"><title>Foxytail</title><style>body{{margin:0;min-height:100vh;display:grid;place-items:center;font:16px system-ui,sans-serif;background:#0f1115;color:#f4f4f5}}</style></head><body><p>{message}</p></body></html>"
        )),
    )
        .into_response()
}

pub async fn callback(State(state): State<AppState>, Query(input): Query<Callback>) -> Response {
    let Some(token) = input.state.filter(|token| token.len() <= 200) else {
        return callback_page(false);
    };
    let pending: Option<(Uuid, String)> = match sqlx::query_as("UPDATE ai_connections SET sign_in_state=NULL,sign_in=jsonb_build_object('phase','testing'),updated_at=now() WHERE sign_in_state=$1 AND state='signing_in' AND provider='openrouter' AND encrypted_verifier IS NOT NULL AND updated_at>now()-interval '15 minutes' RETURNING id,encrypted_verifier")
        .bind(security::digest(&token))
        .fetch_optional(&state.db)
        .await
    {
        Ok(pending) => pending,
        Err(error) => {
            tracing::warn!(error_code = "ai_sign_in_unavailable", cause = %error, "AI sign-in callback failed");
            return callback_page(false);
        }
    };
    let Some((id, verifier)) = pending else {
        return callback_page(false);
    };
    let finished = finish_redirect(&state, input.code.as_deref(), &verifier).await;
    let saved = match &finished {
        Ok((secret, models)) => sqlx::query("UPDATE ai_connections SET state='ready',encrypted_secret=$2,models=$3,model=CASE WHEN model=ANY($3) THEN model END,sign_in=NULL,encrypted_verifier=NULL,error_code=NULL,paused_until=NULL,updated_at=now() WHERE id=$1 AND state='signing_in'")
            .bind(id).bind(secret).bind(models).execute(&state.db).await,
        Err(code) => sqlx::query("UPDATE ai_connections SET state='failed',error_code=$2,sign_in=NULL,encrypted_verifier=NULL,updated_at=now() WHERE id=$1 AND state='signing_in'")
            .bind(id).bind(*code).execute(&state.db).await,
    };
    match saved {
        Ok(result) => callback_page(finished.is_ok() && result.rows_affected() == 1),
        Err(error) => {
            tracing::warn!(error_code = "ai_sign_in_unrecorded", cause = %error, "AI sign-in result not saved");
            callback_page(false)
        }
    }
}

async fn finish_redirect(
    state: &AppState,
    code: Option<&str>,
    verifier: &str,
) -> Result<(String, Vec<String>), &'static str> {
    let code = code
        .filter(|code| !code.is_empty() && code.len() <= 2048)
        .ok_or("ai_sign_in_failed")?;
    let verifier =
        security::decrypt(verifier, &state.config.master_key).map_err(|_| "ai_sign_in_failed")?;
    let key = openrouter::exchange(code, &verifier).await.map_err(|error| {
        tracing::warn!(error_code = "ai_sign_in_failed", cause = ?error, "OpenRouter key exchange failed");
        "ai_sign_in_failed"
    })?;
    openrouter::verify(&key)
        .await
        .map_err(|error| match error {
            Failure::SignedOut => "ai_signed_out",
            _ => "ai_test_failed",
        })?;
    let models = Provider::Openrouter.models(&key).await.unwrap_or_default();
    let secret =
        security::encrypt(&key, &state.config.master_key).map_err(|_| "ai_sign_in_failed")?;
    Ok((secret, models))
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
    let code =
        pasted_code(&input.code).ok_or(ApiError(StatusCode::BAD_REQUEST, "ai_code_invalid"))?;
    let sealed = seal(&state, &code)?;
    let updated = sqlx::query("UPDATE ai_connections SET encrypted_sign_in_code=$2,sign_in=sign_in-'code_rejected',updated_at=now() WHERE id=$1 AND state='signing_in' AND sign_in->>'phase'='waiting' AND sign_in->>'code' IS NULL AND sign_in_state IS NULL")
        .bind(id)
        .bind(sealed)
        .execute(&state.db)
        .await?;
    if updated.rows_affected() == 0 {
        return Err(ApiError(StatusCode::CONFLICT, "ai_code_not_expected"));
    }
    Ok(StatusCode::NO_CONTENT)
}

fn pasted_code(value: &str) -> Option<String> {
    let value = value.trim();
    if value.is_empty() || value.len() > 2048 || value.chars().any(char::is_control) {
        return None;
    }
    let code = url::Url::parse(value)
        .ok()
        .and_then(|url| {
            let pairs: std::collections::HashMap<_, _> = url.query_pairs().into_owned().collect();
            let code = pairs.get("code")?.clone();
            Some(match pairs.get("state") {
                Some(state) if !code.contains('#') => format!("{code}#{state}"),
                _ => code,
            })
        })
        .unwrap_or_else(|| value.to_owned());
    (!code.is_empty()).then_some(code)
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

    #[test]
    fn pasted_codes_accept_the_code_or_the_whole_return_address() {
        assert_eq!(pasted_code("  abc#xyz ").as_deref(), Some("abc#xyz"));
        assert_eq!(
            pasted_code("https://platform.claude.com/oauth/code/callback?code=abc&state=xyz")
                .as_deref(),
            Some("abc#xyz")
        );
        assert_eq!(
            pasted_code("https://platform.claude.com/oauth/code/callback?code=abc").as_deref(),
            Some("abc")
        );
        assert_eq!(pasted_code(""), None);
        assert_eq!(pasted_code("bad\ncode"), None);
    }

    #[test]
    fn sign_in_steps_follow_their_phase() {
        let step: SignInStep =
            serde_json::from_value(json!({"phase":"installing","progress":0.42})).unwrap();
        assert!(matches!(step.phase, SignInPhase::Installing));
        assert_eq!(step.progress, Some(0.42));
        assert!(serde_json::from_value::<SignInStep>(json!({"url":"https://x"})).is_err());
    }
}
