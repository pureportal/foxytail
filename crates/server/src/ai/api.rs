use super::{
    WebSource,
    history::{RunAttempt, RunResult, Task},
    settings::TASK,
    sign_in::{SignInEnding, ending},
};
use crate::{
    AppState, auth,
    error::{ApiError, ApiResult},
};
use axum::{
    Json, Router,
    extract::{Query, Request, State},
    http::{HeaderMap, Method, StatusCode},
    middleware::{self, Next},
    response::{IntoResponse, Response},
};
use chrono::{DateTime, Utc};
use pureportal_ai::{Provider, Status};
use serde::{Deserialize, Serialize};
use serde_json::Value;
use uuid::Uuid;

#[derive(Serialize, utoipa::ToSchema)]
pub struct AssistantOverview {
    pub autopilot: bool,
    pub ready: bool,
    pub signed_out: bool,
    pub sign_in_ending: Option<SignInEnding>,
    pub speech: crate::speech::SpeechStatus,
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
    #[schema(value_type = Option<String>)]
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
pub struct AutopilotSetting {
    pub enabled: bool,
}

fn contract_failure() -> ApiError {
    ApiError(
        StatusCode::INTERNAL_SERVER_ERROR,
        "response_contract_failure",
    )
}

async fn selected_provider(state: &AppState) -> ApiResult<Option<Provider>> {
    state
        .ai
        .selection(TASK)
        .await
        .map(|selection| selection.map(|selection| selection.provider))
        .map_err(|_| ApiError(StatusCode::INTERNAL_SERVER_ERROR, "database_failure"))
}

pub(crate) async fn ready(state: &AppState) -> ApiResult<bool> {
    Ok(selected_provider(state).await?.is_some())
}

async fn provider_status(state: &AppState, provider: Provider) -> Option<Status> {
    state
        .ai
        .status(provider, false)
        .await
        .inspect_err(|error| tracing::warn!(provider = provider.id(), error_code = "ai_status_unavailable", cause = %error, "AI provider status unavailable"))
        .ok()
}

#[utoipa::path(get, path = "/api/v1/ai", operation_id = "ai_overview", tag = "ai", responses((status = 200, body = AssistantOverview), (status = "default", body = crate::api::models::Error)), security(("bearer" = []), ("cookie" = [])))]
pub async fn overview(
    State(state): State<AppState>,
    headers: HeaderMap,
) -> ApiResult<Json<AssistantOverview>> {
    auth::authenticate(&state, &headers)
        .await?
        .require_admin()?;
    let provider = selected_provider(&state).await?;
    let status = match provider {
        Some(provider) => provider_status(&state, provider).await,
        None => None,
    };
    Ok(Json(AssistantOverview {
        autopilot: super::autopilot_enabled(&mut *state.db.acquire().await?).await?,
        ready: provider.is_some(),
        signed_out: status.as_ref().is_some_and(|status| !status.ready),
        sign_in_ending: provider
            .zip(status.filter(|status| status.ready))
            .and_then(|(provider, status)| ending(provider, &status, Utc::now())),
        speech: state.speech.status(&state),
    }))
}

async fn authorize(State(state): State<AppState>, request: Request, next: Next) -> Response {
    let allowed = match auth::authenticate(&state, request.headers()).await {
        Ok(identity) if request.method() == Method::GET => identity.require_admin(),
        Ok(identity) => identity.require_settings(),
        Err(error) => Err(error),
    };
    match allowed {
        Ok(()) => next.run(request).await,
        Err(error) => error.into_response(),
    }
}

pub fn settings(state: &AppState) -> Router {
    state
        .ai
        .router()
        .layer(middleware::from_fn_with_state(state.clone(), authorize))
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
            .map(|provider| Provider::from_id(&provider).ok_or_else(contract_failure))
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
