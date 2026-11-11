use super::{Failure, Prompt, Provider};
use crate::{AppState, security};
use anyhow::{Result, anyhow};
use chrono::{DateTime, Utc};
use serde::de::DeserializeOwned;
use std::time::Duration;
use uuid::Uuid;

pub(crate) struct Decision<T> {
    pub provider: Provider,
    pub model: Option<String>,
    pub value: T,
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
    prompt: &Prompt<'_>,
) -> Result<Outcome<T>> {
    let connections: Vec<(Uuid, String, Option<String>, Option<String>)> = sqlx::query_as("SELECT id,provider,encrypted_secret,model FROM ai_connections WHERE state='ready' AND (paused_until IS NULL OR paused_until<=now()) ORDER BY priority,created_at")
        .fetch_all(&state.db)
        .await?;
    let mut failure = None;
    for (id, key, secret, model) in connections {
        let provider = Provider::from_key(&key).ok_or_else(|| anyhow!("Unknown AI provider"))?;
        let credential = secret
            .map(|secret| security::decrypt(&secret, &state.config.master_key))
            .transpose()?;
        match provider
            .complete(state, credential.as_deref(), model.as_deref(), prompt)
            .await
        {
            Ok(answer) => match serde_json::from_value::<T>(answer.value) {
                Ok(value) => {
                    return Ok(Outcome::Answered(Decision {
                        provider,
                        model: answer.model,
                        value,
                    }));
                }
                Err(_) => {
                    tracing::warn!(
                        provider = key,
                        error_code = "ai_answer_invalid",
                        "AI answer rejected"
                    );
                    failure = Some(anyhow!("AI answer invalid"));
                }
            },
            Err(Failure::SignedOut) => {
                sqlx::query("UPDATE ai_connections SET state='failed',error_code='ai_signed_out',updated_at=now() WHERE id=$1")
                    .bind(id)
                    .execute(&state.db)
                    .await?;
            }
            Err(Failure::Limited) => {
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
    }
    if let Some(error) = failure {
        return Err(error);
    }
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
