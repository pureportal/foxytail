use super::{
    Prompt, SEARCH_INSTRUCTIONS, WebSource,
    history::{self, AttemptStatus, RunAttempt, Subject},
    searching_schema,
    settings::TASK,
    take_sources,
};
use crate::AppState;
use anyhow::{Result, anyhow};
use pureportal_ai::{Capability, ErrorCode, Provider};
use serde::de::DeserializeOwned;
use serde_json::Value;
use std::time::{Duration, Instant};
use uuid::Uuid;

const ANSWER_TIMEOUT: Duration = Duration::from_secs(240);
const MAX_OUTPUT_TOKENS: u32 = 12_000;
const LIMIT_PAUSE: Duration = Duration::from_secs(30 * 60);
const SHORTEST_WAIT: Duration = Duration::from_secs(60);

pub(crate) struct Decision<T> {
    pub run: Uuid,
    pub provider: Provider,
    pub model: Option<String>,
    pub value: T,
    pub sources: Vec<WebSource>,
}

pub(crate) enum Outcome<T> {
    Answered(Decision<T>),
    Wait(Duration),
    Unavailable,
}

impl<T> Outcome<T> {
    pub(crate) fn map<U>(self, convert: impl FnOnce(T) -> U) -> Outcome<U> {
        match self {
            Self::Answered(decision) => Outcome::Answered(Decision {
                run: decision.run,
                provider: decision.provider,
                model: decision.model,
                value: convert(decision.value),
                sources: decision.sources,
            }),
            Self::Wait(delay) => Outcome::Wait(delay),
            Self::Unavailable => Outcome::Unavailable,
        }
    }
}

pub(crate) async fn autopilot_enabled(
    connection: &mut sqlx::PgConnection,
) -> Result<bool, sqlx::Error> {
    sqlx::query_scalar("SELECT autopilot FROM ai_settings WHERE id")
        .fetch_one(connection)
        .await
}

pub(crate) async fn autopilot_active(
    connection: &mut sqlx::PgConnection,
) -> Result<bool, sqlx::Error> {
    sqlx::query_scalar("SELECT autopilot AND selections ? $1 FROM ai_settings WHERE id")
        .bind(TASK)
        .fetch_one(connection)
        .await
}

fn accept<T: DeserializeOwned>(
    structured: Option<Value>,
    searching: bool,
) -> Option<(T, Vec<WebSource>)> {
    let mut value = structured.filter(Value::is_object)?;
    let sources = if searching {
        take_sources(&mut value)
    } else {
        Vec::new()
    };
    serde_json::from_value(value)
        .ok()
        .map(|value| (value, sources))
}

pub(crate) async fn complete<T: DeserializeOwned>(
    state: &AppState,
    subject: &Subject<'_>,
    prompt: &Prompt<'_>,
) -> Result<Outcome<T>> {
    let mut request = match state.ai.request(TASK).await {
        Ok(request) => request,
        Err(error) if error.code == ErrorCode::NotConfigured => return Ok(Outcome::Unavailable),
        Err(error) => return Err(error.into()),
    };
    let provider = request.provider;
    let searching = prompt.web_search && provider.supports(Capability::WebSearch);
    request.instructions = if searching {
        format!("{}{SEARCH_INSTRUCTIONS}", prompt.instructions)
    } else {
        prompt.instructions.to_owned()
    };
    request.prompt = prompt.input.clone();
    request.output_schema = Some(if searching {
        searching_schema(&prompt.schema)
    } else {
        prompt.schema.clone()
    });
    request.web_search = searching;
    request.max_output_tokens = Some(MAX_OUTPUT_TOKENS);
    request.timeout = Some(ANSWER_TIMEOUT);
    let run = history::start(state, subject).await?;
    let started = Instant::now();
    let answer = pureportal_ai::run(&request, |_| {}).await;
    let mut attempt = RunAttempt {
        provider,
        model: request.model.clone(),
        status: AttemptStatus::Failed,
        duration_ms: started.elapsed().as_millis() as u64,
    };
    let outcome = match answer {
        Ok(answer) => {
            attempt.model = answer.model.or(attempt.model);
            match accept::<T>(answer.structured, searching) {
                Some((value, sources)) => {
                    attempt.status = AttemptStatus::Answered;
                    history::attempt(state, run, &attempt).await?;
                    history::answered(state, run, provider, attempt.model.as_deref(), &sources)
                        .await?;
                    return Ok(Outcome::Answered(Decision {
                        run,
                        provider,
                        model: attempt.model,
                        value,
                        sources,
                    }));
                }
                None => {
                    tracing::warn!(
                        provider = provider.id(),
                        error_code = "ai_answer_invalid",
                        "AI answer rejected"
                    );
                    attempt.status = AttemptStatus::InvalidAnswer;
                    Err(anyhow!("AI answer invalid"))
                }
            }
        }
        Err(error) => match error.code {
            ErrorCode::Disabled
            | ErrorCode::NotInstalled
            | ErrorCode::NotSignedIn
            | ErrorCode::MissingKey
            | ErrorCode::InvalidKey => {
                tracing::warn!(provider = provider.id(), error_code = "ai_not_connected", cause = %error, "AI provider not connected");
                attempt.status = AttemptStatus::SignedOut;
                Ok(Outcome::Unavailable)
            }
            ErrorCode::ModelUnavailable => {
                tracing::warn!(provider = provider.id(), error_code = "ai_model_unavailable", cause = %error, "AI model unavailable");
                Ok(Outcome::Unavailable)
            }
            ErrorCode::UsageLimit | ErrorCode::RateLimited | ErrorCode::QuotaExceeded => {
                attempt.status = AttemptStatus::Limited;
                Ok(Outcome::Wait(
                    error.retry_after.unwrap_or(LIMIT_PAUSE).max(SHORTEST_WAIT),
                ))
            }
            _ => {
                tracing::warn!(provider = provider.id(), error_code = "ai_unavailable", cause = %error, "AI provider unavailable");
                Err(error.into())
            }
        },
    };
    history::attempt(state, run, &attempt).await?;
    history::unanswered(state, run, matches!(outcome, Ok(Outcome::Wait(_)))).await?;
    outcome
}
