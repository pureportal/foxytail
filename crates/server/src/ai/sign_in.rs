use super::{
    Failure, Provider, Query, cli,
    history::{self, AttemptStatus, RunAttempt, RunResult, Subject, Task},
};
use crate::{AppState, security};
use anyhow::{Result, anyhow};
use pureportal_ai::{ErrorCode, Settings};
use serde_json::json;
use std::{
    collections::HashSet,
    time::{Duration, Instant},
};
use tokio::sync::watch;
use uuid::Uuid;

enum Signed {
    Ready(Vec<String>),
    Limited(Vec<String>),
}

const SIGN_IN_TIMEOUT: Duration = Duration::from_secs(15 * 60);

pub async fn run(state: &AppState) -> Result<()> {
    loop {
        if let Err(error) = tick(state).await {
            tracing::warn!(error_code = "ai_sign_in_unavailable", cause = %error, "AI sign-in check failed");
        }
        tokio::time::sleep(Duration::from_secs(2)).await;
    }
}

async fn tick(state: &AppState) -> Result<()> {
    remove_unused(state).await?;
    sqlx::query("UPDATE ai_connections SET state='failed',error_code='ai_sign_in_expired',sign_in=NULL,encrypted_verifier=NULL,sign_in_state=NULL,updated_at=now() WHERE state='signing_in' AND sign_in_state IS NOT NULL AND updated_at<now()-interval '15 minutes'")
        .execute(&state.db)
        .await?;
    let owner = Uuid::new_v4();
    let tools: Vec<&str> = Provider::ALL
        .into_iter()
        .filter(|provider| provider.cli().is_some() && provider.available())
        .map(Provider::key)
        .collect();
    let claimed: Option<(Uuid, String)> = sqlx::query_as("UPDATE ai_connections SET sign_in_owner=$1,sign_in_lease_until=now()+interval '60 seconds',sign_in=coalesce(sign_in,jsonb_build_object('phase','preparing')) WHERE id=(SELECT id FROM ai_connections WHERE state='signing_in' AND provider=ANY($2) AND (sign_in_lease_until IS NULL OR sign_in_lease_until<now()) ORDER BY updated_at,id LIMIT 1 FOR UPDATE SKIP LOCKED) RETURNING id,provider")
        .bind(owner)
        .bind(&tools)
        .fetch_optional(&state.db)
        .await?;
    let Some((id, key)) = claimed else {
        return Ok(());
    };
    let provider = Provider::from_key(&key).ok_or_else(|| anyhow!("Unknown AI provider"))?;
    let state = state.clone();
    tokio::spawn(async move {
        let outcome = supervise(&state, id, provider, owner).await;
        if let Err(error) = finish(&state, id, owner, outcome).await {
            tracing::warn!(error_code = "ai_sign_in_unrecorded", cause = %error, "AI sign-in result not saved");
        }
    });
    Ok(())
}

async fn supervise(
    state: &AppState,
    id: Uuid,
    provider: Provider,
    owner: Uuid,
) -> Result<Signed, &'static str> {
    let work = sign_in(state, id, provider, owner);
    tokio::pin!(work);
    let mut heartbeat = tokio::time::interval(Duration::from_secs(15));
    heartbeat.tick().await;
    loop {
        tokio::select! {
            result = &mut work => return result,
            _ = heartbeat.tick() => {
                let renewed = sqlx::query("UPDATE ai_connections SET sign_in_lease_until=now()+interval '60 seconds' WHERE id=$1 AND sign_in_owner=$2 AND state='signing_in'")
                    .bind(id).bind(owner).execute(&state.db).await;
                if !renewed.is_ok_and(|result| result.rows_affected() == 1) {
                    return Err("ai_sign_in_cancelled");
                }
            }
        }
    }
}

async fn finish(
    state: &AppState,
    id: Uuid,
    owner: Uuid,
    outcome: Result<Signed, &'static str>,
) -> Result<()> {
    match outcome {
        Err("ai_sign_in_cancelled") => {}
        Err(code) => {
            sqlx::query("UPDATE ai_connections SET state='failed',error_code=$3,sign_in=NULL,encrypted_sign_in_code=NULL,sign_in_owner=NULL,sign_in_lease_until=NULL,updated_at=now() WHERE id=$1 AND sign_in_owner=$2")
                .bind(id).bind(owner).bind(code).execute(&state.db).await?;
        }
        Ok(signed) => {
            let (models, limited) = match signed {
                Signed::Ready(models) => (models, false),
                Signed::Limited(models) => (models, true),
            };
            sqlx::query("UPDATE ai_connections SET state='ready',models=$3,model=CASE WHEN model=ANY($3) THEN model END,error_code=NULL,sign_in=NULL,encrypted_sign_in_code=NULL,paused_until=CASE WHEN $4 THEN now()+interval '30 minutes' END,sign_in_owner=NULL,sign_in_lease_until=NULL,updated_at=now() WHERE id=$1 AND sign_in_owner=$2")
                .bind(id).bind(owner).bind(models).bind(limited).execute(&state.db).await?;
        }
    }
    Ok(())
}

async fn sign_in(
    state: &AppState,
    id: Uuid,
    provider: Provider,
    owner: Uuid,
) -> Result<Signed, &'static str> {
    let settings = provider
        .cli()
        .and_then(|tool| cli::settings(state, tool).ok())
        .ok_or("ai_sign_in_failed")?;
    if settings.find().is_none() {
        install_reporting(state, id, owner, &settings).await.map_err(|error| {
            tracing::warn!(provider = provider.key(), error_code = "ai_install_failed", cause = %error, "AI tool installation failed");
            "ai_install_failed"
        })?;
    }
    let outcome = tokio::time::timeout(SIGN_IN_TIMEOUT, converse(state, id, owner, &settings))
        .await
        .map_err(|_| "ai_sign_in_expired")?;
    if let Err(error) = outcome {
        tracing::warn!(provider = provider.key(), error_code = "ai_sign_in_failed", cause = %error, "AI sign-in failed");
        return Err("ai_sign_in_failed");
    }
    let models = match cli::models(&settings).await {
        Ok(models) => models,
        Err(error) => {
            tracing::warn!(provider = provider.key(), error_code = "ai_models_unavailable", cause = %error, "AI model list unavailable");
            Vec::new()
        }
    };
    sqlx::query("UPDATE ai_connections SET sign_in=jsonb_build_object('phase','testing'),updated_at=now() WHERE id=$1 AND sign_in_owner=$2")
        .bind(id)
        .bind(owner)
        .execute(&state.db)
        .await
        .map_err(|_| "ai_sign_in_failed")?;
    match test(state, provider).await {
        Ok(true) => Ok(Signed::Ready(models)),
        Ok(false) => Ok(Signed::Limited(models)),
        Err(code) => Err(code),
    }
}

async fn converse(state: &AppState, id: Uuid, owner: Uuid, settings: &Settings) -> Result<()> {
    if let Some(home) = &settings.home {
        match tokio::fs::remove_dir_all(home).await {
            Err(error) if error.kind() != std::io::ErrorKind::NotFound => return Err(error.into()),
            _ => {}
        }
    }
    let mut rejected = false;
    loop {
        let sign_in = pureportal_ai::start_sign_in(settings).await?;
        let prompt = &sign_in.prompt;
        let mut step = json!({"phase": "waiting", "url": prompt.url, "code": prompt.code});
        if rejected {
            step["code_rejected"] = json!(true);
        }
        sqlx::query("UPDATE ai_connections SET sign_in=$3,updated_at=now() WHERE id=$1 AND sign_in_owner=$2")
            .bind(id).bind(owner).bind(step).execute(&state.db).await?;
        let mut submitted = false;
        let mut poll = tokio::time::interval(Duration::from_secs(2));
        let outcome = loop {
            tokio::select! {
                outcome = sign_in.completed() => break outcome,
                _ = poll.tick(), if prompt.needs_code => {
                    let Some(code) = pasted_code(state, id, owner).await? else {
                        continue;
                    };
                    if sign_in.submit_code(&code).await.is_ok() {
                        submitted = true;
                    } else {
                        sqlx::query("UPDATE ai_connections SET sign_in=sign_in||'{\"code_rejected\":true}',updated_at=now() WHERE id=$1 AND sign_in_owner=$2")
                            .bind(id).bind(owner).execute(&state.db).await?;
                    }
                }
            }
        };
        match outcome {
            Ok(()) => return Ok(()),
            Err(error) if submitted && error.code == ErrorCode::Failed => rejected = true,
            Err(error) => return Err(error.into()),
        }
    }
}

async fn pasted_code(state: &AppState, id: Uuid, owner: Uuid) -> Result<Option<String>> {
    let code: Option<String> = sqlx::query_scalar("WITH pending AS (SELECT id,encrypted_sign_in_code FROM ai_connections WHERE id=$1 AND sign_in_owner=$2 AND encrypted_sign_in_code IS NOT NULL FOR UPDATE) UPDATE ai_connections c SET encrypted_sign_in_code=NULL,sign_in=c.sign_in-'code_rejected' FROM pending WHERE c.id=pending.id RETURNING pending.encrypted_sign_in_code")
        .bind(id)
        .bind(owner)
        .fetch_optional(&state.db)
        .await?;
    code.map(|code| security::decrypt(&code, &state.config.master_key))
        .transpose()
}

async fn install_reporting(
    state: &AppState,
    id: Uuid,
    owner: Uuid,
    settings: &Settings,
) -> Result<()> {
    let (sender, mut progress) = watch::channel(0.0);
    let work = pureportal_ai::install(settings, None, move |value| {
        sender.send_replace(value);
    });
    tokio::pin!(work);
    let mut reported = -1.0;
    loop {
        tokio::select! {
            result = &mut work => return result.map(|_| ()).map_err(Into::into),
            changed = progress.changed() => {
                if changed.is_err() {
                    continue;
                }
                let value = (*progress.borrow_and_update() * 100.0).floor() / 100.0;
                if value - reported >= 0.02 {
                    reported = value;
                    sqlx::query("UPDATE ai_connections SET sign_in=jsonb_build_object('phase','installing','progress',$3::float8) WHERE id=$1 AND sign_in_owner=$2")
                        .bind(id).bind(owner).bind(value).execute(&state.db).await?;
                }
            }
        }
    }
}

async fn test(state: &AppState, provider: Provider) -> Result<bool, &'static str> {
    let schema = json!({
        "type": "object",
        "additionalProperties": false,
        "required": ["status"],
        "properties": {"status": {"type": "string", "enum": ["ready"]}},
    });
    let query = Query {
        instructions: "This is a connection check for a home media server. Reply with status ready.",
        input: "Are you ready?",
        schema: &schema,
        web_search: false,
    };
    let subject = Subject::new(Task::ConnectionTest, provider.account());
    let run = history::start(state, &subject)
        .await
        .map_err(|_| "ai_sign_in_failed")?;
    let started = Instant::now();
    let outcome = provider.complete(state, None, None, &query).await;
    let (status, result) = match outcome {
        Ok(answer) if answer.value["status"] == "ready" => (AttemptStatus::Answered, Ok(true)),
        Ok(_) => (AttemptStatus::InvalidAnswer, Err("ai_test_failed")),
        Err(Failure::SignedOut) => (AttemptStatus::SignedOut, Err("ai_signed_out")),
        Err(Failure::Limited) => (AttemptStatus::Limited, Ok(false)),
        Err(Failure::Unavailable(error)) => {
            tracing::warn!(provider = provider.key(), error_code = "ai_test_failed", cause = %error, "AI connection test failed");
            (AttemptStatus::Failed, Err("ai_test_failed"))
        }
    };
    let attempt = RunAttempt {
        provider,
        model: None,
        status,
        duration_ms: started.elapsed().as_millis() as u64,
    };
    let recorded = async {
        history::attempt(state, run, &attempt).await?;
        if status == AttemptStatus::Answered {
            history::answered(state, run, provider, None, &[]).await?;
            history::settle(state, run, RunResult::Passed, None).await
        } else {
            history::unanswered(state, run, status == AttemptStatus::Limited).await
        }
    };
    if let Err(error) = recorded.await {
        tracing::warn!(error_code = "ai_history_unrecorded", cause = %error, "AI connection test not recorded");
    }
    result
}

async fn remove_unused(state: &AppState) -> Result<()> {
    let connected: HashSet<String> = sqlx::query_scalar("SELECT provider FROM ai_connections")
        .fetch_all(&state.db)
        .await?
        .into_iter()
        .collect();
    for provider in Provider::ALL {
        let Some(tool) = provider.cli() else {
            continue;
        };
        if connected.contains(provider.key()) {
            continue;
        }
        let settings = cli::settings(state, tool)?;
        let installed = settings
            .install_directory
            .as_ref()
            .map(|directory| directory.join(tool.id()));
        for directory in [settings.home, installed].into_iter().flatten() {
            match tokio::fs::remove_dir_all(&directory).await {
                Err(error) if error.kind() != std::io::ErrorKind::NotFound => {
                    return Err(error.into());
                }
                _ => {}
            }
        }
    }
    Ok(())
}
