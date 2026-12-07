use super::{Provider, WebSource};
use crate::AppState;
use anyhow::Result;
use serde::{Deserialize, Serialize};
use serde_json::json;
use std::time::Duration;
use uuid::Uuid;

#[derive(Clone, Copy, Debug, PartialEq, Eq, Deserialize, Serialize, utoipa::ToSchema)]
#[serde(rename_all = "snake_case")]
#[schema(as = AssistantTask)]
pub enum Task {
    ImportIdentity,
    ReleaseNames,
    ReleaseIdentity,
    ReleasePick,
    BookExplain,
    BookTranslate,
    BookRecap,
    BookChapter,
    BookQuestion,
    Recommendations,
    RequestRecovery,
    ConnectionTest,
}

impl Task {
    pub(crate) const ALL: [Self; 12] = [
        Self::ImportIdentity,
        Self::ReleaseNames,
        Self::ReleaseIdentity,
        Self::ReleasePick,
        Self::BookExplain,
        Self::BookTranslate,
        Self::BookRecap,
        Self::BookChapter,
        Self::BookQuestion,
        Self::Recommendations,
        Self::RequestRecovery,
        Self::ConnectionTest,
    ];

    pub(crate) fn key(self) -> &'static str {
        match self {
            Self::ImportIdentity => "import_identity",
            Self::ReleaseNames => "release_names",
            Self::ReleaseIdentity => "release_identity",
            Self::ReleasePick => "release_pick",
            Self::BookExplain => "book_explain",
            Self::BookTranslate => "book_translate",
            Self::BookRecap => "book_recap",
            Self::BookChapter => "book_chapter",
            Self::BookQuestion => "book_question",
            Self::Recommendations => "recommendations",
            Self::RequestRecovery => "request_recovery",
            Self::ConnectionTest => "connection_test",
        }
    }

    pub(crate) fn from_key(value: &str) -> Option<Self> {
        Self::ALL.into_iter().find(|task| task.key() == value)
    }
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Deserialize, Serialize, utoipa::ToSchema)]
#[serde(rename_all = "snake_case")]
pub enum RunResult {
    Imported,
    Rejected,
    Review,
    NamesFound,
    NothingFound,
    Answered,
    Passed,
    Switched,
    Retried,
    Waiting,
}

impl RunResult {
    const ALL: [Self; 10] = [
        Self::Imported,
        Self::Rejected,
        Self::Review,
        Self::NamesFound,
        Self::NothingFound,
        Self::Answered,
        Self::Passed,
        Self::Switched,
        Self::Retried,
        Self::Waiting,
    ];

    fn key(self) -> &'static str {
        match self {
            Self::Imported => "imported",
            Self::Rejected => "rejected",
            Self::Review => "review",
            Self::NamesFound => "names_found",
            Self::NothingFound => "nothing_found",
            Self::Answered => "answered",
            Self::Passed => "passed",
            Self::Switched => "switched",
            Self::Retried => "retried",
            Self::Waiting => "waiting",
        }
    }

    pub(crate) fn from_key(value: &str) -> Option<Self> {
        Self::ALL.into_iter().find(|result| result.key() == value)
    }
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Deserialize, Serialize, utoipa::ToSchema)]
#[serde(rename_all = "snake_case")]
pub enum AttemptStatus {
    Answered,
    SignedOut,
    Limited,
    Failed,
    InvalidAnswer,
}

#[derive(Clone, Debug, Deserialize, Serialize, utoipa::ToSchema)]
pub struct RunAttempt {
    pub provider: Provider,
    pub model: Option<String>,
    pub status: AttemptStatus,
    pub duration_ms: u64,
}

pub(crate) struct Subject<'a> {
    pub task: Task,
    pub title: &'a str,
    pub request: Option<Uuid>,
    pub book: Option<Uuid>,
    pub subject: Option<Uuid>,
    pub evidence: Option<&'a str>,
}

impl<'a> Subject<'a> {
    pub(crate) fn new(task: Task, title: &'a str) -> Self {
        Self {
            task,
            title,
            request: None,
            book: None,
            subject: None,
            evidence: None,
        }
    }
}

pub(super) async fn start(state: &AppState, subject: &Subject<'_>) -> Result<Uuid> {
    let id = Uuid::new_v4();
    let title: String = subject
        .title
        .trim()
        .chars()
        .filter(|character| !character.is_control())
        .take(300)
        .collect();
    sqlx::query("INSERT INTO ai_runs(id,task,title,request_id,book_id,subject_id,evidence_hash) VALUES($1,$2,$3,$4,$5,$6,$7)")
        .bind(id)
        .bind(subject.task.key())
        .bind(if title.is_empty() { "Untitled".to_owned() } else { title })
        .bind(subject.request)
        .bind(subject.book)
        .bind(subject.subject)
        .bind(subject.evidence)
        .execute(&state.db)
        .await?;
    Ok(id)
}

pub(super) async fn attempt(state: &AppState, run: Uuid, attempt: &RunAttempt) -> Result<()> {
    sqlx::query("UPDATE ai_runs SET attempts=attempts||jsonb_build_array($2::jsonb) WHERE id=$1")
        .bind(run)
        .bind(json!(attempt))
        .execute(&state.db)
        .await?;
    Ok(())
}

pub(super) async fn answered(
    state: &AppState,
    run: Uuid,
    provider: Provider,
    model: Option<&str>,
    sources: &[WebSource],
) -> Result<()> {
    sqlx::query("UPDATE ai_runs SET state='answered',provider=$2,model=$3,sources=$4,finished_at=now() WHERE id=$1")
        .bind(run)
        .bind(provider.key())
        .bind(model)
        .bind(json!(sources))
        .execute(&state.db)
        .await?;
    Ok(())
}

pub(super) async fn unanswered(state: &AppState, run: Uuid, waiting: bool) -> Result<()> {
    sqlx::query("UPDATE ai_runs SET state=$2,finished_at=now() WHERE id=$1")
        .bind(run)
        .bind(if waiting { "waiting" } else { "failed" })
        .execute(&state.db)
        .await?;
    Ok(())
}

pub(crate) async fn settle(
    state: &AppState,
    run: Uuid,
    result: RunResult,
    summary: Option<&str>,
) -> Result<()> {
    let summary = summary
        .map(|text| text.trim().chars().take(1000).collect::<String>())
        .filter(|text| !text.is_empty());
    sqlx::query("UPDATE ai_runs SET result=$2,summary=$3 WHERE id=$1")
        .bind(run)
        .bind(result.key())
        .bind(summary)
        .execute(&state.db)
        .await?;
    Ok(())
}

pub(crate) async fn answered_before(
    state: &AppState,
    task: Task,
    subject: Uuid,
    evidence: &str,
) -> Result<bool> {
    Ok(sqlx::query_scalar("SELECT EXISTS(SELECT 1 FROM ai_runs WHERE task=$1 AND subject_id=$2 AND evidence_hash=$3 AND state='answered')")
        .bind(task.key())
        .bind(subject)
        .bind(evidence)
        .fetch_one(&state.db)
        .await?)
}

pub async fn run(state: &AppState) -> Result<()> {
    loop {
        let pruned = sqlx::query("WITH finished AS (UPDATE ai_runs SET state='failed',finished_at=now() WHERE state='running' AND created_at<now()-interval '1 hour') DELETE FROM ai_runs WHERE created_at<now()-interval '90 days'")
            .execute(&state.db)
            .await;
        if let Err(error) = pruned {
            tracing::warn!(error_code = "ai_history_maintenance_failed", cause = %error, "AI history maintenance failed");
        }
        tokio::time::sleep(Duration::from_secs(3600)).await;
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn task_and_result_keys_round_trip_and_match_serialization() {
        for task in Task::ALL {
            assert_eq!(Task::from_key(task.key()), Some(task));
            assert_eq!(serde_json::to_value(task).unwrap(), json!(task.key()));
        }
        for result in RunResult::ALL {
            assert_eq!(RunResult::from_key(result.key()), Some(result));
            assert_eq!(serde_json::to_value(result).unwrap(), json!(result.key()));
        }
    }
}
