mod prompts;
mod worker;

pub use worker::run;

use crate::{
    AppState, auth, catalog,
    error::{ApiError, ApiResult},
    security,
};
use axum::{
    Json,
    extract::{Path, State},
    http::{HeaderMap, StatusCode},
};
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};
use uuid::Uuid;

pub(super) const TEXT_FORMATS: [&str; 4] = ["epub", "fb2", "fbz", "txt"];
const HOURLY_LIMIT: i64 = 120;

#[derive(Clone, Copy, Debug, PartialEq, Eq, Deserialize, Serialize, utoipa::ToSchema)]
#[serde(rename_all = "snake_case")]
pub enum AssistanceTask {
    Explain,
    Translate,
    Recap,
    Chapter,
    Question,
}

impl AssistanceTask {
    fn key(self) -> &'static str {
        match self {
            Self::Explain => "explain",
            Self::Translate => "translate",
            Self::Recap => "recap",
            Self::Chapter => "chapter",
            Self::Question => "question",
        }
    }

    fn from_key(value: &str) -> Option<Self> {
        [
            Self::Explain,
            Self::Translate,
            Self::Recap,
            Self::Chapter,
            Self::Question,
        ]
        .into_iter()
        .find(|task| task.key() == value)
    }

    fn reads_book(self) -> bool {
        matches!(self, Self::Recap | Self::Chapter | Self::Question)
    }

    fn history(self) -> crate::ai::Task {
        match self {
            Self::Explain => crate::ai::Task::BookExplain,
            Self::Translate => crate::ai::Task::BookTranslate,
            Self::Recap => crate::ai::Task::BookRecap,
            Self::Chapter => crate::ai::Task::BookChapter,
            Self::Question => crate::ai::Task::BookQuestion,
        }
    }
}

#[derive(Deserialize, utoipa::ToSchema)]
#[schema(rename_all = "camelCase")]
#[serde(deny_unknown_fields)]
pub struct AssistanceRequest {
    pub file: Uuid,
    pub task: AssistanceTask,
    #[schema(max_length = 35)]
    pub language: String,
    #[schema(max_length = 3000)]
    pub text: Option<String>,
    #[schema(max_length = 3000)]
    pub context: Option<String>,
    #[schema(max_length = 500)]
    pub question: Option<String>,
    pub fraction: Option<f64>,
}

#[derive(Serialize, utoipa::ToSchema)]
#[serde(rename_all = "snake_case")]
pub enum AssistanceState {
    Queued,
    Running,
    Done,
    Failed,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Deserialize, Serialize, utoipa::ToSchema)]
#[serde(rename_all = "snake_case")]
pub enum SelectionKind {
    Word,
    Phrase,
    Sentence,
    Name,
    Reference,
}

#[derive(Debug, Default, PartialEq, Deserialize, Serialize, utoipa::ToSchema)]
#[schema(rename_all = "camelCase")]
pub struct AssistanceAnswer {
    #[serde(default)]
    pub text: Option<String>,
    #[serde(default)]
    pub term: Option<String>,
    #[serde(default)]
    pub kind: Option<SelectionKind>,
    #[serde(default)]
    pub meaning: Option<String>,
    #[serde(default)]
    pub context: Option<String>,
    #[serde(default)]
    pub translation: Option<String>,
    #[serde(default)]
    pub source_language: Option<String>,
    #[serde(default)]
    pub note: Option<String>,
    #[serde(default)]
    pub alternatives: Vec<String>,
    #[serde(default)]
    pub sources: Vec<crate::ai::WebSource>,
}

fn clean(value: Option<String>, limit: usize) -> Option<String> {
    value
        .map(|text| text.trim().chars().take(limit).collect::<String>())
        .filter(|text| !text.is_empty())
}

impl AssistanceAnswer {
    pub(super) fn normalized(self, task: AssistanceTask) -> Option<Self> {
        let mut alternatives: Vec<String> = Vec::new();
        for alternative in self.alternatives {
            let alternative: String = alternative.trim().chars().take(120).collect();
            if !alternative.is_empty()
                && !alternatives
                    .iter()
                    .any(|known| known.eq_ignore_ascii_case(&alternative))
            {
                alternatives.push(alternative);
            }
        }
        alternatives.truncate(3);
        let answer = Self {
            text: clean(self.text, 20_000),
            term: clean(self.term, 200),
            kind: self.kind,
            meaning: clean(self.meaning, 2000),
            context: clean(self.context, 2000),
            translation: clean(self.translation, 6000),
            source_language: clean(self.source_language, 35).filter(|tag| {
                tag.bytes()
                    .all(|byte| byte.is_ascii_alphanumeric() || byte == b'-')
            }),
            note: clean(self.note, 1000),
            alternatives,
            sources: self.sources,
        };
        let complete = match task {
            AssistanceTask::Explain => answer.meaning.is_some() && answer.term.is_some(),
            AssistanceTask::Translate => answer.translation.is_some(),
            AssistanceTask::Recap | AssistanceTask::Chapter | AssistanceTask::Question => {
                answer.text.is_some()
            }
        };
        complete.then_some(answer)
    }
}

#[derive(Serialize, utoipa::ToSchema)]
#[schema(rename_all = "camelCase")]
pub struct Assistance {
    pub id: Uuid,
    pub state: AssistanceState,
    pub answer: Option<AssistanceAnswer>,
    pub error: Option<String>,
}

fn invalid() -> ApiError {
    ApiError(StatusCode::BAD_REQUEST, "assistant_request_invalid")
}

fn bounded(value: Option<&str>, limit: usize) -> ApiResult<Option<String>> {
    match value.map(str::trim).filter(|value| !value.is_empty()) {
        Some(value) if value.chars().count() <= limit => Ok(Some(value.to_owned())),
        Some(_) => Err(invalid()),
        None => Ok(None),
    }
}

fn language(value: &str) -> ApiResult<&str> {
    let value = value.trim();
    if (2..=35).contains(&value.len())
        && value
            .bytes()
            .all(|byte| byte.is_ascii_alphanumeric() || byte == b'-')
    {
        Ok(value)
    } else {
        Err(invalid())
    }
}

fn input(request: &AssistanceRequest, child: bool) -> ApiResult<Value> {
    let language = language(&request.language)?;
    let text = bounded(request.text.as_deref(), 3000)?;
    let context = bounded(request.context.as_deref(), 3000)?;
    let question = bounded(request.question.as_deref(), 500)?;
    let fraction = request
        .fraction
        .filter(|fraction| (0.0..=1.0).contains(fraction));
    let complete = match request.task {
        AssistanceTask::Explain | AssistanceTask::Translate => text.is_some(),
        AssistanceTask::Recap | AssistanceTask::Chapter => fraction.is_some(),
        AssistanceTask::Question => fraction.is_some() && question.is_some(),
    };
    if !complete {
        return Err(invalid());
    }
    Ok(json!({
        "language": language,
        "child": child,
        "text": text,
        "context": context,
        "question": question,
        "fraction": fraction.filter(|_| request.task.reads_book()).map(|fraction| (fraction * 100.0).floor() / 100.0),
    }))
}

type AssistanceRow = (Uuid, String, Option<Value>, Option<String>);

fn assistance(row: AssistanceRow) -> ApiResult<Assistance> {
    let (id, state, answer, error) = row;
    Ok(Assistance {
        id,
        state: match state.as_str() {
            "queued" => AssistanceState::Queued,
            "running" => AssistanceState::Running,
            "done" => AssistanceState::Done,
            "failed" => AssistanceState::Failed,
            _ => {
                return Err(ApiError(
                    StatusCode::INTERNAL_SERVER_ERROR,
                    "response_contract_failure",
                ));
            }
        },
        answer: answer
            .map(serde_json::from_value)
            .transpose()
            .map_err(|_| {
                ApiError(
                    StatusCode::INTERNAL_SERVER_ERROR,
                    "response_contract_failure",
                )
            })?,
        error,
    })
}

#[utoipa::path(
    post,
    path = "/books/{id}/questions",
    operation_id = "ask_about_book",
    tag = "books",
    summary = "Ask the assistant about a book",
    description = "Asks the server's assistant a question about a book. Poll the answer with `get_book_answer`.",
    params(("id" = Uuid, Path)),
    request_body = AssistanceRequest,
    responses((status = 200, description = "OK", body = Assistance)),
    extensions(("x-pureportal" = json!({"mcp": "excluded", "area": "library", "reason": "Runs the server's own assistant; agents read the text with get_book_text"})))
)]
pub async fn ask(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(id): Path<Uuid>,
    Json(request): Json<AssistanceRequest>,
) -> ApiResult<Json<Assistance>> {
    let identity = auth::authenticate(&state, &headers).await?;
    let input = input(&request, identity.child)?;
    let format: Option<String> = sqlx::query_scalar(sqlx::AssertSqlSafe(format!(
        "SELECT f.probe->'book'->>'format' FROM media_files f JOIN book_entries b ON b.item_id=f.item_id JOIN items i ON i.id=b.item_id JOIN libraries l ON l.id=i.library_id WHERE {} AND f.id=$4 AND f.item_id=$5 AND f.available AND l.available",
        catalog::ACCESS
    )))
    .bind(identity.age_limit)
    .bind(identity.profile_id)
    .bind(identity.unlocked)
    .bind(request.file)
    .bind(id)
    .fetch_optional(&state.db)
    .await?
    .ok_or(ApiError(StatusCode::NOT_FOUND, "unavailable"))?;
    if request.task.reads_book()
        && !format.is_some_and(|format| TEXT_FORMATS.contains(&format.as_str()))
    {
        return Err(ApiError(
            StatusCode::UNPROCESSABLE_ENTITY,
            "assistant_text_unavailable",
        ));
    }
    let mut tx = state.db.begin().await?;
    if !crate::ai::ready(&state).await? {
        return Err(ApiError(StatusCode::CONFLICT, "assistant_unavailable"));
    }
    let cache_key = security::digest(
        &json!([
            identity.profile_id,
            id,
            request.file,
            request.task.key(),
            input
        ])
        .to_string(),
    );
    let cached: Option<AssistanceRow> = sqlx::query_as("SELECT id,state,answer,error_code FROM book_assistance WHERE cache_key=$1 AND profile_id=$2 AND (state IN ('queued','running') OR (state='done' AND finished_at>now()-interval '30 days')) ORDER BY created_at DESC LIMIT 1")
        .bind(&cache_key)
        .bind(identity.profile_id)
        .fetch_optional(&mut *tx)
        .await?;
    if let Some(row) = cached {
        return Ok(Json(assistance(row)?));
    }
    sqlx::query("SELECT pg_advisory_xact_lock(hashtextextended('book_assistance:'||$1::text,0))")
        .bind(identity.profile_id)
        .execute(&mut *tx)
        .await?;
    let recent: i64 = sqlx::query_scalar("SELECT count(*) FROM book_assistance WHERE profile_id=$1 AND created_at>now()-interval '1 hour'")
        .bind(identity.profile_id)
        .fetch_one(&mut *tx)
        .await?;
    if recent >= HOURLY_LIMIT {
        return Err(ApiError(StatusCode::TOO_MANY_REQUESTS, "assistant_busy"));
    }
    let row: AssistanceRow = sqlx::query_as("INSERT INTO book_assistance(id,profile_id,book_id,file_id,task,cache_key,input) VALUES($1,$2,$3,$4,$5,$6,$7) RETURNING id,state,answer,error_code")
        .bind(Uuid::new_v4())
        .bind(identity.profile_id)
        .bind(id)
        .bind(request.file)
        .bind(request.task.key())
        .bind(&cache_key)
        .bind(&input)
        .fetch_one(&mut *tx)
        .await?;
    tx.commit().await?;
    Ok(Json(assistance(row)?))
}

#[utoipa::path(
    get,
    path = "/books/{id}/questions/{questionId}",
    operation_id = "get_book_answer",
    tag = "books",
    summary = "Get the assistant's answer about a book",
    description = "Returns the answer to a question asked with `ask_about_book`.",
    params(("id" = Uuid, Path, description = "Book ID"), ("questionId" = Uuid, Path, description = "Question ID")),
    responses((status = 200, description = "OK", body = Assistance)),
    extensions(("x-pureportal" = json!({"mcp": "excluded", "area": "library", "reason": "Runs the server's own assistant; agents read the text with get_book_text"})))
)]
pub async fn answer(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path((id, request)): Path<(Uuid, Uuid)>,
) -> ApiResult<Json<Assistance>> {
    let identity = auth::authenticate(&state, &headers).await?;
    let row: AssistanceRow = sqlx::query_as("SELECT id,state,answer,error_code FROM book_assistance WHERE id=$1 AND book_id=$2 AND profile_id=$3")
        .bind(request)
        .bind(id)
        .bind(identity.profile_id)
        .fetch_optional(&state.db)
        .await?
        .ok_or(ApiError(StatusCode::NOT_FOUND, "unavailable"))?;
    Ok(Json(assistance(row)?))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn request(task: AssistanceTask) -> AssistanceRequest {
        AssistanceRequest {
            file: Uuid::nil(),
            task,
            language: "en-US".into(),
            text: None,
            context: None,
            question: None,
            fraction: None,
        }
    }

    #[test]
    fn selections_need_text_and_summaries_need_a_position() {
        assert!(input(&request(AssistanceTask::Explain), false).is_err());
        let mut explain = request(AssistanceTask::Explain);
        explain.text = Some("  ephemeral  ".into());
        explain.fraction = Some(0.42);
        let value = input(&explain, false).unwrap();
        assert_eq!(value["text"], "ephemeral");
        assert!(value["fraction"].is_null());
        assert!(input(&request(AssistanceTask::Recap), false).is_err());
        let mut recap = request(AssistanceTask::Recap);
        recap.fraction = Some(0.4267);
        assert_eq!(input(&recap, true).unwrap()["fraction"], 0.42);
        let mut question = request(AssistanceTask::Question);
        question.fraction = Some(0.5);
        assert!(input(&question, false).is_err());
        question.question = Some("Who is Momo?".into());
        assert!(input(&question, false).is_ok());
    }

    #[test]
    fn answers_are_trimmed_and_must_hold_what_the_task_shows() {
        let explained = AssistanceAnswer {
            term: Some(" amiable ".into()),
            kind: Some(SelectionKind::Word),
            meaning: Some(" Friendly and pleasant. ".into()),
            context: Some("  ".into()),
            alternatives: vec![
                " friendly".into(),
                "Friendly".into(),
                "kind".into(),
                "nice".into(),
                "warm".into(),
            ],
            ..AssistanceAnswer::default()
        }
        .normalized(AssistanceTask::Explain)
        .unwrap();
        assert_eq!(explained.term.as_deref(), Some("amiable"));
        assert_eq!(explained.context, None);
        assert_eq!(explained.alternatives, ["friendly", "kind", "nice"]);
        let untranslated = AssistanceAnswer {
            translation: Some(" ".into()),
            ..AssistanceAnswer::default()
        };
        assert_eq!(untranslated.normalized(AssistanceTask::Translate), None);
        let tagged = AssistanceAnswer {
            translation: Some("freundlich".into()),
            source_language: Some("en; drop".into()),
            ..AssistanceAnswer::default()
        }
        .normalized(AssistanceTask::Translate)
        .unwrap();
        assert_eq!(tagged.source_language, None);
    }

    #[test]
    fn languages_and_lengths_are_validated() {
        let mut explain = request(AssistanceTask::Translate);
        explain.text = Some("word".into());
        explain.language = "de-DE; drop".into();
        assert!(input(&explain, false).is_err());
        explain.language = "pt-BR".into();
        explain.text = Some("x".repeat(3001));
        assert!(input(&explain, false).is_err());
        assert_eq!(
            AssistanceTask::from_key("recap"),
            Some(AssistanceTask::Recap)
        );
    }
}
