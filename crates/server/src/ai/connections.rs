use super::{
    Failure, Prompt, Provider, Query, SEARCH_INSTRUCTIONS, WebSource,
    history::{self, AttemptStatus, RunAttempt, Subject},
    searching_schema, take_sources,
};
use crate::{AppState, security};
use anyhow::{Result, anyhow};
use chrono::{DateTime, Utc};
use serde::de::DeserializeOwned;
use std::time::{Duration, Instant};
use uuid::Uuid;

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

pub(crate) async fn autopilot_active(
    connection: &mut sqlx::PgConnection,
) -> Result<bool, sqlx::Error> {
    sqlx::query_scalar("SELECT EXISTS(SELECT 1 FROM ai_settings WHERE autopilot) AND EXISTS(SELECT 1 FROM ai_connections WHERE state='ready')")
        .fetch_one(connection)
        .await
}

pub(crate) async fn complete<T: DeserializeOwned>(
    state: &AppState,
    subject: &Subject<'_>,
    prompt: &Prompt<'_>,
) -> Result<Outcome<T>> {
    let connections: Vec<(Uuid, String, Option<String>, Option<String>)> = sqlx::query_as("SELECT id,provider,encrypted_secret,model FROM ai_connections WHERE state='ready' AND (paused_until IS NULL OR paused_until<=now()) ORDER BY priority,created_at")
        .fetch_all(&state.db)
        .await?;
    if connections.is_empty() {
        return paused(state).await;
    }
    let run = history::start(state, subject).await?;
    let search_instructions = format!("{}{SEARCH_INSTRUCTIONS}", prompt.instructions);
    let search_schema = searching_schema(&prompt.schema);
    let mut failure = None;
    for (id, key, secret, model) in connections {
        let provider = Provider::from_key(&key).ok_or_else(|| anyhow!("Unknown AI provider"))?;
        if !provider.available() {
            continue;
        }
        let credential = secret
            .map(|secret| security::decrypt(&secret, &state.config.master_key))
            .transpose()?;
        let searching = prompt.web_search && provider.searches_web();
        let query = Query {
            instructions: if searching {
                &search_instructions
            } else {
                prompt.instructions
            },
            input: &prompt.input,
            schema: if searching {
                &search_schema
            } else {
                &prompt.schema
            },
            web_search: searching,
        };
        let started = Instant::now();
        let outcome = provider
            .complete(state, credential.as_deref(), model.as_deref(), &query)
            .await;
        let mut attempt = RunAttempt {
            provider,
            model: model.clone(),
            status: AttemptStatus::Failed,
            duration_ms: started.elapsed().as_millis() as u64,
        };
        match outcome {
            Ok(mut answer) => {
                let sources = if searching {
                    take_sources(&mut answer.value)
                } else {
                    Vec::new()
                };
                attempt.model = answer.model.clone().or(attempt.model);
                match serde_json::from_value::<T>(answer.value) {
                    Ok(value) => {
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
                    Err(_) => {
                        tracing::warn!(
                            provider = key,
                            error_code = "ai_answer_invalid",
                            "AI answer rejected"
                        );
                        attempt.status = AttemptStatus::InvalidAnswer;
                        failure = Some(anyhow!("AI answer invalid"));
                    }
                }
            }
            Err(Failure::SignedOut) => {
                attempt.status = AttemptStatus::SignedOut;
                sqlx::query("UPDATE ai_connections SET state='failed',error_code='ai_signed_out',updated_at=now() WHERE id=$1")
                    .bind(id)
                    .execute(&state.db)
                    .await?;
            }
            Err(Failure::Limited) => {
                attempt.status = AttemptStatus::Limited;
                sqlx::query("UPDATE ai_connections SET paused_until=now()+interval '30 minutes',updated_at=now() WHERE id=$1")
                    .bind(id)
                    .execute(&state.db)
                    .await?;
            }
            Err(Failure::Unavailable(error)) => {
                tracing::warn!(provider = key, error_code = "ai_unavailable", cause = %error, "AI provider unavailable");
                failure = Some(error);
            }
        }
        history::attempt(state, run, &attempt).await?;
    }
    let outcome = paused(state).await?;
    history::unanswered(
        state,
        run,
        failure.is_none() && matches!(outcome, Outcome::Wait(_)),
    )
    .await?;
    match failure {
        Some(error) => Err(error),
        None => Ok(outcome),
    }
}

async fn paused<T>(state: &AppState) -> Result<Outcome<T>> {
    let resumes: Option<DateTime<Utc>> = sqlx::query_scalar(
        "SELECT min(paused_until) FROM ai_connections WHERE state='ready' AND paused_until>now()",
    )
    .fetch_one(&state.db)
    .await?;
    Ok(match resumes {
        Some(resumes) => Outcome::Wait(
            (resumes - Utc::now())
                .to_std()
                .unwrap_or_default()
                .max(Duration::from_secs(60)),
        ),
        None => Outcome::Unavailable,
    })
}
