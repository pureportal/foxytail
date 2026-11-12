use super::{
    AssistanceAnswer, AssistanceTask, TEXT_FORMATS,
    prompts::{self, Reading},
};
use crate::{AppState, ai, catalog};
use anyhow::{Context, Result, anyhow};
use serde::Deserialize;
use serde_json::{Value, json};
use std::{sync::Arc, time::Duration};
use tokio::sync::Semaphore;
use uuid::Uuid;

const CONCURRENCY: usize = 4;

#[derive(Deserialize)]
struct Input {
    language: String,
    child: bool,
    text: Option<String>,
    context: Option<String>,
    question: Option<String>,
    fraction: Option<f64>,
}

#[derive(sqlx::FromRow)]
struct Pending {
    task: String,
    input: Value,
    book_id: Uuid,
    title: String,
    authors: Vec<String>,
    book_language: Option<String>,
    path: String,
    format: Option<String>,
    protected: bool,
}

enum Answered {
    Done {
        answer: Box<AssistanceAnswer>,
        provider: &'static str,
        model: Option<String>,
    },
    Failed(&'static str),
}

pub async fn run(state: &AppState) -> Result<()> {
    let slots = Arc::new(Semaphore::new(CONCURRENCY));
    let mut maintained = tokio::time::Instant::now() - Duration::from_secs(600);
    loop {
        if maintained.elapsed() >= Duration::from_secs(600) {
            if let Err(error) = maintain(state).await {
                tracing::warn!(error_code = "assistant_maintenance_failed", cause = %error, "Book assistant maintenance failed");
            }
            maintained = tokio::time::Instant::now();
        }
        let claimed = match slots.clone().try_acquire_owned() {
            Ok(permit) => match claim(state).await {
                Ok(Some((id, owner))) => {
                    let state = state.clone();
                    tokio::spawn(async move {
                        let outcome = supervise(&state, id, owner).await;
                        if let Err(error) = finish(&state, id, owner, outcome).await {
                            tracing::warn!(error_code = "assistant_unrecorded", cause = %error, "Book assistant answer not saved");
                        }
                        drop(permit);
                    });
                    true
                }
                Ok(None) => false,
                Err(error) => {
                    tracing::warn!(error_code = "assistant_unavailable", cause = %error, "Book assistant queue unavailable");
                    false
                }
            },
            Err(_) => false,
        };
        if !claimed {
            tokio::time::sleep(Duration::from_millis(500)).await;
        }
    }
}

async fn maintain(state: &AppState) -> Result<()> {
    sqlx::query("UPDATE book_assistance SET state='failed',error_code='assistant_timeout',finished_at=now(),owner=NULL,lease_until=NULL WHERE created_at<now()-interval '10 minutes' AND (state='queued' OR (state='running' AND lease_until<now()))")
        .execute(&state.db)
        .await?;
    sqlx::query("DELETE FROM book_assistance WHERE created_at<now()-interval '30 days'")
        .execute(&state.db)
        .await?;
    Ok(())
}

async fn claim(state: &AppState) -> Result<Option<(Uuid, Uuid)>> {
    let owner = Uuid::new_v4();
    let id: Option<Uuid> = sqlx::query_scalar("UPDATE book_assistance SET state='running',owner=$1,lease_until=now()+interval '60 seconds' WHERE id=(SELECT id FROM book_assistance WHERE created_at>now()-interval '10 minutes' AND (state='queued' OR (state='running' AND lease_until<now())) ORDER BY created_at,id LIMIT 1 FOR UPDATE SKIP LOCKED) RETURNING id")
        .bind(owner)
        .fetch_optional(&state.db)
        .await?;
    Ok(id.map(|id| (id, owner)))
}

async fn supervise(state: &AppState, id: Uuid, owner: Uuid) -> Result<Answered> {
    let work = answer(state, id);
    tokio::pin!(work);
    let mut heartbeat = tokio::time::interval(Duration::from_secs(20));
    heartbeat.tick().await;
    loop {
        tokio::select! {
            result = &mut work => return result,
            _ = heartbeat.tick() => {
                let renewed = sqlx::query("UPDATE book_assistance SET lease_until=now()+interval '60 seconds' WHERE id=$1 AND owner=$2 AND state='running'")
                    .bind(id).bind(owner).execute(&state.db).await?;
                anyhow::ensure!(renewed.rows_affected() == 1, "Book assistant lease lost");
            }
        }
    }
}

async fn finish(state: &AppState, id: Uuid, owner: Uuid, outcome: Result<Answered>) -> Result<()> {
    let outcome = outcome.unwrap_or_else(|error| {
        tracing::warn!(error_code = "assistant_failed", cause = %error, "Book assistant request failed");
        Answered::Failed("assistant_failed")
    });
    match outcome {
        Answered::Done {
            answer,
            provider,
            model,
        } => {
            sqlx::query("UPDATE book_assistance SET state='done',answer=$3,provider=$4,model=$5,finished_at=now(),owner=NULL,lease_until=NULL WHERE id=$1 AND owner=$2")
                .bind(id)
                .bind(owner)
                .bind(json!(answer))
                .bind(provider)
                .bind(model)
                .execute(&state.db)
                .await?;
        }
        Answered::Failed(code) => {
            sqlx::query("UPDATE book_assistance SET state='failed',error_code=$3,finished_at=now(),owner=NULL,lease_until=NULL WHERE id=$1 AND owner=$2")
                .bind(id)
                .bind(owner)
                .bind(code)
                .execute(&state.db)
                .await?;
        }
    }
    Ok(())
}

async fn answer(state: &AppState, id: Uuid) -> Result<Answered> {
    let Pending {
        task,
        input,
        book_id,
        title,
        authors,
        book_language,
        path,
        format,
        protected,
    } = sqlx::query_as("SELECT a.task,a.input,a.book_id,b.title,b.authors,f.probe->'book'->>'language' AS book_language,f.path,f.probe->'book'->>'format' AS format,l.protected FROM book_assistance a JOIN book_entries b ON b.item_id=a.book_id JOIN items i ON i.id=a.book_id JOIN libraries l ON l.id=i.library_id JOIN media_files f ON f.id=a.file_id AND f.item_id=a.book_id WHERE a.id=$1")
        .bind(id)
        .fetch_one(&state.db)
        .await?;
    if protected {
        return Ok(Answered::Failed("assistant_private"));
    }
    let task = AssistanceTask::from_key(&task).context("Unknown assistant task")?;
    let input: Input = serde_json::from_value(input)?;
    let reading = Reading {
        title: &title,
        authors: &authors,
        book_language: book_language.as_deref(),
        language: &input.language,
        child: input.child,
    };
    let book = prompts::book(&reading);
    let request = match task {
        AssistanceTask::Explain | AssistanceTask::Translate => json!({
            "book": book,
            "selected_text": input.text,
            "passage": input.context,
        }),
        AssistanceTask::Recap | AssistanceTask::Chapter | AssistanceTask::Question => {
            let format = format.filter(|format| TEXT_FORMATS.contains(&format.as_str()));
            let Some(format) = format else {
                return Ok(Answered::Failed("assistant_text_unavailable"));
            };
            let fraction = input
                .fraction
                .ok_or_else(|| anyhow!("Reading position missing"))?;
            let path =
                catalog::roots::resolve_library(&state.config, std::path::Path::new(&path)).await?;
            let sections =
                tokio::task::spawn_blocking(move || crate::books::text::sections(&path, &format))
                    .await??;
            match task {
                AssistanceTask::Chapter => {
                    let (chapter, text) = prompts::chapter(&sections, fraction);
                    json!({"book": book, "chapter": chapter, "text_read_so_far": text})
                }
                AssistanceTask::Question => json!({
                    "book": book,
                    "question": input.question,
                    "text_read_so_far": prompts::so_far(&sections, fraction),
                }),
                _ => {
                    json!({"book": book, "text_read_so_far": prompts::so_far(&sections, fraction)})
                }
            }
        }
    };
    let instructions = prompts::instructions(task, &reading);
    let prompt = ai::Prompt {
        instructions: &instructions,
        input: request.to_string(),
        schema: prompts::schema(task),
        web_search: prompts::searches_web(task),
    };
    let subject = ai::Subject {
        book: Some(book_id),
        ..ai::Subject::new(task.history(), &title)
    };
    Ok(
        match ai::complete::<AssistanceAnswer>(state, &subject, &prompt).await? {
            ai::Outcome::Answered(decision) => {
                let answer = AssistanceAnswer {
                    sources: decision.sources,
                    ..decision.value
                };
                match answer.normalized(task) {
                    Some(answer) => {
                        ai::history::settle(state, decision.run, ai::RunResult::Answered, None)
                            .await?;
                        Answered::Done {
                            answer: Box::new(answer),
                            provider: decision.provider.key(),
                            model: decision.model,
                        }
                    }
                    None => Answered::Failed("assistant_failed"),
                }
            }
            ai::Outcome::Wait(_) => Answered::Failed("assistant_busy"),
            ai::Outcome::Unavailable => Answered::Failed("assistant_unavailable"),
        },
    )
}
