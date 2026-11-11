use super::{
    Provider,
    cli::{self, SignInPrompt, Tool},
    install,
};
use crate::{AppState, security};
use anyhow::{Context, Result, anyhow};
use serde_json::json;
use std::{collections::HashSet, path::Path, time::Duration};
use tokio::{
    io::{AsyncRead, AsyncReadExt, AsyncWriteExt},
    sync::mpsc,
};
use uuid::Uuid;

const SIGN_IN_TIMEOUT: Duration = Duration::from_secs(15 * 60);
const OUTPUT_LIMIT: usize = 1024 * 1024;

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
    let owner = Uuid::new_v4();
    let claimed: Option<(Uuid, String)> = sqlx::query_as("UPDATE ai_connections SET sign_in_owner=$1,sign_in_lease_until=now()+interval '60 seconds' WHERE id=(SELECT id FROM ai_connections WHERE state='signing_in' AND (sign_in_lease_until IS NULL OR sign_in_lease_until<now()) ORDER BY updated_at,id LIMIT 1 FOR UPDATE SKIP LOCKED) RETURNING id,provider")
        .bind(owner)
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
) -> Result<Vec<String>, &'static str> {
    let Some(tool) = provider.tool() else {
        return Err("ai_sign_in_failed");
    };
    let work = sign_in(state, id, provider, tool, owner);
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
    outcome: Result<Vec<String>, &'static str>,
) -> Result<()> {
    match outcome {
        Err("ai_sign_in_cancelled") => {}
        Err(code) => {
            sqlx::query("UPDATE ai_connections SET state='failed',error_code=$3,sign_in=NULL,encrypted_sign_in_code=NULL,sign_in_owner=NULL,sign_in_lease_until=NULL,updated_at=now() WHERE id=$1 AND sign_in_owner=$2")
                .bind(id).bind(owner).bind(code).execute(&state.db).await?;
        }
        Ok(models) => {
            sqlx::query("UPDATE ai_connections SET state='ready',models=$3,model=CASE WHEN model=ANY($3) THEN model END,error_code=NULL,sign_in=NULL,encrypted_sign_in_code=NULL,paused_until=NULL,sign_in_owner=NULL,sign_in_lease_until=NULL,updated_at=now() WHERE id=$1 AND sign_in_owner=$2")
                .bind(id).bind(owner).bind(models).execute(&state.db).await?;
        }
    }
    Ok(())
}

async fn sign_in(
    state: &AppState,
    id: Uuid,
    provider: Provider,
    tool: &dyn Tool,
    owner: Uuid,
) -> Result<Vec<String>, &'static str> {
    let program = install::install(state, provider, tool).await.map_err(|error| {
        tracing::warn!(provider = provider.key(), error_code = "ai_install_failed", cause = %error, "AI tool installation failed");
        "ai_install_failed"
    })?;
    let home = cli::home(state, provider);
    let outcome = tokio::time::timeout(
        SIGN_IN_TIMEOUT,
        converse(state, id, owner, tool, &program, &home),
    )
    .await
    .map_err(|_| "ai_sign_in_expired")?;
    match outcome {
        Ok(true) => Ok(match cli::models(&program, tool, &home).await {
            Ok(models) => models,
            Err(error) => {
                tracing::warn!(provider = provider.key(), error_code = "ai_models_unavailable", cause = %error, "AI model list unavailable");
                Vec::new()
            }
        }),
        Ok(false) => Err("ai_sign_in_failed"),
        Err(error) => {
            tracing::warn!(provider = provider.key(), error_code = "ai_sign_in_failed", cause = %error, "AI sign-in failed");
            Err("ai_sign_in_failed")
        }
    }
}

async fn converse(
    state: &AppState,
    id: Uuid,
    owner: Uuid,
    tool: &dyn Tool,
    program: &Path,
    home: &Path,
) -> Result<bool> {
    match tokio::fs::remove_dir_all(home).await {
        Err(error) if error.kind() != std::io::ErrorKind::NotFound => return Err(error.into()),
        _ => {}
    }
    cli::prepare_home(tool, home)?;
    let mut child = cli::command(program, tool, home, home)
        .args(tool.sign_in())
        .spawn()
        .context("Sign-in could not start")?;
    let mut stdin = child.stdin.take().context("Input unavailable")?;
    let (sender, mut output) = mpsc::channel(64);
    tokio::spawn(forward(
        child.stdout.take().context("Output unavailable")?,
        sender.clone(),
    ));
    tokio::spawn(forward(
        child.stderr.take().context("Output unavailable")?,
        sender,
    ));
    let mut transcript = String::new();
    let mut prompt: Option<SignInPrompt> = None;
    let mut submitted: Option<usize> = None;
    let mut poll = tokio::time::interval(Duration::from_secs(2));
    loop {
        tokio::select! {
            Some(chunk) = output.recv() => {
                transcript.push_str(&chunk);
                anyhow::ensure!(transcript.len() <= OUTPUT_LIMIT, "Sign-in output too large");
                let text = cli::strip_terminal_codes(&transcript);
                let lines = &text[..text.rfind('\n').map_or(0, |end| end + 1)];
                if prompt.is_none() && let Some(found) = tool.sign_in_prompt(lines) {
                    sqlx::query("UPDATE ai_connections SET sign_in=$3,updated_at=now() WHERE id=$1 AND sign_in_owner=$2")
                        .bind(id).bind(owner).bind(json!(found)).execute(&state.db).await?;
                    prompt = Some(found);
                }
                if let Some(start) = submitted
                    && text.get(start..).is_some_and(|after| after.to_lowercase().contains("invalid code"))
                {
                    sqlx::query("UPDATE ai_connections SET sign_in=sign_in||'{\"code_rejected\":true}',updated_at=now() WHERE id=$1 AND sign_in_owner=$2")
                        .bind(id).bind(owner).execute(&state.db).await?;
                    submitted = None;
                }
            }
            status = child.wait() => return Ok(status?.success()),
            _ = poll.tick(), if prompt.as_ref().is_some_and(|prompt| prompt.code.is_none()) => {
                let code: Option<String> = sqlx::query_scalar("WITH pending AS (SELECT id,encrypted_sign_in_code FROM ai_connections WHERE id=$1 AND sign_in_owner=$2 AND encrypted_sign_in_code IS NOT NULL FOR UPDATE) UPDATE ai_connections c SET encrypted_sign_in_code=NULL,sign_in=c.sign_in-'code_rejected' FROM pending WHERE c.id=pending.id RETURNING pending.encrypted_sign_in_code")
                    .bind(id).bind(owner).fetch_optional(&state.db).await?;
                if let Some(code) = code {
                    let code = security::decrypt(&code, &state.config.master_key)?;
                    stdin.write_all(format!("{}\n", code.trim()).as_bytes()).await?;
                    stdin.flush().await?;
                    submitted = Some(cli::strip_terminal_codes(&transcript).len());
                }
            }
        }
    }
}

async fn forward(mut stream: impl AsyncRead + Unpin, sender: mpsc::Sender<String>) {
    let mut buffer = vec![0u8; 4096];
    while let Ok(read) = stream.read(&mut buffer).await {
        if read == 0
            || sender
                .send(String::from_utf8_lossy(&buffer[..read]).into_owned())
                .await
                .is_err()
        {
            break;
        }
    }
}

async fn remove_unused(state: &AppState) -> Result<()> {
    let connected: HashSet<String> = sqlx::query_scalar("SELECT provider FROM ai_connections")
        .fetch_all(&state.db)
        .await?
        .into_iter()
        .collect();
    let root = cli::root(state);
    for area in ["homes", "tools"] {
        let mut entries = match tokio::fs::read_dir(root.join(area)).await {
            Ok(entries) => entries,
            Err(error) if error.kind() == std::io::ErrorKind::NotFound => continue,
            Err(error) => return Err(error.into()),
        };
        while let Some(entry) = entries.next_entry().await? {
            let name = entry.file_name();
            if name.to_str().is_none_or(|name| !connected.contains(name)) {
                tokio::fs::remove_dir_all(entry.path()).await?;
            }
        }
    }
    let mut runs = match tokio::fs::read_dir(root.join("runs")).await {
        Ok(entries) => entries,
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => return Ok(()),
        Err(error) => return Err(error.into()),
    };
    while let Some(entry) = runs.next_entry().await? {
        let stale = entry
            .metadata()
            .await?
            .modified()?
            .elapsed()
            .is_ok_and(|age| age > Duration::from_secs(3600));
        if stale {
            tokio::fs::remove_dir_all(entry.path()).await?;
        }
    }
    Ok(())
}
