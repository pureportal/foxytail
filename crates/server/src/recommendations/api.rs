use super::{
    context,
    models::{
        Recommendation, RecommendationAnswer, RecommendationKind, RecommendationRequest,
        RecommendationState, RecommendedTitle,
    },
    prompt::{self, Picks, Viewer},
    resolve,
};
use crate::{
    AppState, ai, auth,
    error::{ApiError, ApiResult},
    integrations::Integration,
    security,
};
use axum::{
    Json,
    extract::{Path, State},
    http::{HeaderMap, StatusCode},
};
use serde::Deserialize;
use serde_json::{Value, json};
use std::collections::HashSet;
use uuid::Uuid;

const HOURLY_LIMIT: i64 = 30;
const TURN_LIMIT: usize = 4;
const ANIMATION_GENRE: u32 = 16;

#[derive(Deserialize)]
struct Stored {
    question: String,
    language: String,
    kind: RecommendationKind,
    previous: Vec<super::models::RecommendationTurn>,
    child: bool,
    spoken: bool,
}

fn invalid() -> ApiError {
    ApiError(StatusCode::BAD_REQUEST, "recommendation_invalid")
}

fn bounded(text: &str, limit: usize) -> ApiResult<String> {
    let text = text.trim();
    if text.is_empty() || text.chars().count() > limit || text.chars().any(char::is_control) {
        return Err(invalid());
    }
    Ok(text.to_owned())
}

fn input(request: RecommendationRequest, child: bool) -> ApiResult<Value> {
    let language = request.language.trim();
    if !(2..=35).contains(&language.len())
        || !language
            .bytes()
            .all(|byte| byte.is_ascii_alphanumeric() || byte == b'-')
        || request.previous.len() > TURN_LIMIT
    {
        return Err(invalid());
    }
    let previous = request
        .previous
        .into_iter()
        .map(|turn| {
            if turn.titles.len() > prompt::PICK_LIMIT {
                return Err(invalid());
            }
            Ok(json!({
                "question": bounded(&turn.question, 500)?,
                "titles": turn.titles.iter().map(|title| bounded(title, 200)).collect::<ApiResult<Vec<_>>>()?,
            }))
        })
        .collect::<ApiResult<Vec<_>>>()?;
    Ok(json!({
        "question": bounded(&request.question, 500)?,
        "language": language,
        "kind": request.kind,
        "previous": previous,
        "child": child,
        "spoken": request.spoken,
    }))
}

type Row = (Uuid, String, Option<Value>, Option<String>);

fn recommendation(row: Row) -> ApiResult<Recommendation> {
    let contract = || {
        ApiError(
            StatusCode::INTERNAL_SERVER_ERROR,
            "response_contract_failure",
        )
    };
    let (id, state, answer, error) = row;
    Ok(Recommendation {
        id,
        state: match state.as_str() {
            "running" => RecommendationState::Running,
            "done" => RecommendationState::Done,
            "failed" => RecommendationState::Failed,
            _ => return Err(contract()),
        },
        answer: answer
            .map(serde_json::from_value::<RecommendationAnswer>)
            .transpose()
            .map_err(|_| contract())?,
        error,
    })
}

fn fits(kind: RecommendationKind, source: prompt::Source, title: &RecommendedTitle) -> bool {
    let owned = title.owned();
    let animated = owned
        || !kind.animated()
        || title
            .discover
            .as_ref()
            .is_none_or(|item| item.genres.contains(&ANIMATION_GENRE));
    source.admits(owned) && animated
}

async fn recommend(
    state: &AppState,
    viewer: Viewer,
    stored: Stored,
) -> anyhow::Result<Result<RecommendationAnswer, &'static str>> {
    let integration: Option<Integration> = sqlx::query_as("SELECT id,kind,base_url,encrypted_secret,options FROM integrations WHERE kind='tmdb' AND enabled ORDER BY name,id LIMIT 1")
        .fetch_optional(&state.db)
        .await?;
    let request = json!({
        "request": stored.question,
        "earlier_turns": stored.previous,
        "viewer": context::viewer(state, viewer, stored.kind).await?,
    });
    let instructions =
        prompt::instructions(&stored.language, stored.kind, stored.child, stored.spoken);
    let prompt = ai::Prompt {
        instructions: &instructions,
        input: request.to_string(),
        schema: prompt::schema(stored.kind, stored.spoken),
        web_search: true,
    };
    let subject = ai::Subject::new(ai::Task::Recommendations, &stored.question);
    let decision = match ai::complete::<Picks>(state, &subject, &prompt).await? {
        ai::Outcome::Answered(decision) => decision,
        ai::Outcome::Wait(_) => return Ok(Err("assistant_busy")),
        ai::Outcome::Unavailable => return Ok(Err("assistant_unavailable")),
    };
    let Some(picks) = decision.value.normalized(stored.kind) else {
        return Ok(Err("recommendation_empty"));
    };
    let shown = prompt::shown(stored.kind);
    let mut titles = Vec::with_capacity(shown);
    let mut tracks = HashSet::new();
    for pick in picks.picks {
        if titles.len() == shown {
            break;
        }
        let title =
            resolve::title(state, viewer, integration.as_ref(), &stored.language, pick).await?;
        let repeated = title
            .track
            .as_ref()
            .is_some_and(|track| !tracks.insert(track.id));
        if !repeated && fits(stored.kind, picks.source, &title) {
            titles.push(title);
        }
    }
    if titles.is_empty() {
        return Ok(Err("recommendation_empty"));
    }
    let summary = titles
        .iter()
        .map(|title| title.title.as_str())
        .collect::<Vec<_>>()
        .join(", ");
    ai::history::settle(state, decision.run, ai::RunResult::Answered, Some(&summary)).await?;
    Ok(Ok(RecommendationAnswer {
        understood: picks.understood.filter(|_| stored.spoken),
        intro: picks.intro,
        picks: titles,
        sources: decision.sources,
        integration_id: integration.map(|integration| integration.id),
    }))
}

async fn complete(state: AppState, viewer: Viewer, id: Uuid, input: Value) {
    let outcome = match serde_json::from_value::<Stored>(input) {
        Ok(stored) => recommend(&state, viewer, stored).await,
        Err(error) => Err(error.into()),
    };
    let (answer, error) = match outcome {
        Ok(Ok(answer)) => (Some(json!(answer)), None),
        Ok(Err(code)) => (None, Some(code)),
        Err(error) => {
            tracing::warn!(error_code = "recommendation_failed", cause = %error, "AI recommendation failed");
            (None, Some("recommendation_failed"))
        }
    };
    let saved = sqlx::query("UPDATE ai_recommendations SET state=CASE WHEN $2::jsonb IS NULL THEN 'failed' ELSE 'done' END,answer=$2,error_code=$3,finished_at=now() WHERE id=$1 AND state='running'")
        .bind(id)
        .bind(answer)
        .bind(error)
        .execute(&state.db)
        .await;
    if let Err(error) = saved {
        tracing::warn!(error_code = "recommendation_unrecorded", cause = %error, "AI recommendation not saved");
    }
}

#[utoipa::path(
    post,
    path = "/recommendations",
    operation_id = "ask_for_recommendations",
    tag = "recommendations",
    summary = "Ask for recommendations",
    description = "Asks the server's assistant what to watch next. Poll the answer with `get_recommendations`.",
    request_body = RecommendationRequest,
    responses((status = 200, description = "OK", body = Recommendation)),
    extensions(("x-pureportal" = json!({"mcp": "excluded", "area": "library", "reason": "Runs the server's own assistant; agents pick from search_library"})))
)]
pub async fn ask(
    State(state): State<AppState>,
    headers: HeaderMap,
    Json(request): Json<RecommendationRequest>,
) -> ApiResult<Json<Recommendation>> {
    let identity = auth::authenticate(&state, &headers).await?;
    let input = input(request, identity.child)?;
    let mut tx = state.db.begin().await?;
    if !crate::ai::ready(&state).await? {
        return Err(ApiError(StatusCode::CONFLICT, "assistant_unavailable"));
    }
    let cache_key = security::digest(&json!([identity.profile_id, input]).to_string());
    let cached: Option<Row> = sqlx::query_as("SELECT id,state,answer,error_code FROM ai_recommendations WHERE profile_id=$1 AND cache_key=$2 AND state<>'failed' AND created_at>now()-interval '1 hour' ORDER BY created_at DESC LIMIT 1")
        .bind(identity.profile_id)
        .bind(&cache_key)
        .fetch_optional(&mut *tx)
        .await?;
    if let Some(row) = cached {
        return Ok(Json(recommendation(row)?));
    }
    sqlx::query(
        "SELECT pg_advisory_xact_lock(hashtextextended('ai_recommendations:'||$1::text,0))",
    )
    .bind(identity.profile_id)
    .execute(&mut *tx)
    .await?;
    let recent: i64 = sqlx::query_scalar("SELECT count(*) FROM ai_recommendations WHERE profile_id=$1 AND created_at>now()-interval '1 hour'")
        .bind(identity.profile_id)
        .fetch_one(&mut *tx)
        .await?;
    if recent >= HOURLY_LIMIT {
        return Err(ApiError(StatusCode::TOO_MANY_REQUESTS, "assistant_busy"));
    }
    sqlx::query(
        "DELETE FROM ai_recommendations WHERE profile_id=$1 AND created_at<now()-interval '7 days'",
    )
    .bind(identity.profile_id)
    .execute(&mut *tx)
    .await?;
    let row: Row = sqlx::query_as("INSERT INTO ai_recommendations(id,profile_id,cache_key,input) VALUES($1,$2,$3,$4) RETURNING id,state,answer,error_code")
        .bind(Uuid::new_v4())
        .bind(identity.profile_id)
        .bind(&cache_key)
        .bind(&input)
        .fetch_one(&mut *tx)
        .await?;
    tx.commit().await?;
    let viewer = Viewer {
        profile: identity.profile_id,
        age_limit: identity.age_limit,
    };
    tokio::spawn(complete(state.clone(), viewer, row.0, input));
    Ok(Json(recommendation(row)?))
}

#[utoipa::path(
    get,
    path = "/recommendations/{id}",
    operation_id = "get_recommendations",
    tag = "recommendations",
    summary = "Get recommendations",
    description = "Returns the recommendations asked for with `ask_for_recommendations`.",
    params(("id" = Uuid, Path)),
    responses((status = 200, description = "OK", body = Recommendation)),
    extensions(("x-pureportal" = json!({"mcp": "excluded", "area": "library", "reason": "Runs the server's own assistant; agents pick from search_library"})))
)]
pub async fn answer(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(id): Path<Uuid>,
) -> ApiResult<Json<Recommendation>> {
    let identity = auth::authenticate(&state, &headers).await?;
    let row: Row = sqlx::query_as("UPDATE ai_recommendations SET state=CASE WHEN state='running' AND created_at<now()-interval '10 minutes' THEN 'failed' ELSE state END,error_code=CASE WHEN state='running' AND created_at<now()-interval '10 minutes' THEN 'assistant_timeout' ELSE error_code END WHERE id=$1 AND profile_id=$2 RETURNING id,state,answer,error_code")
        .bind(id)
        .bind(identity.profile_id)
        .fetch_optional(&state.db)
        .await?
        .ok_or(ApiError(StatusCode::NOT_FOUND, "unavailable"))?;
    Ok(Json(recommendation(row)?))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn request(question: &str) -> RecommendationRequest {
        RecommendationRequest {
            question: question.into(),
            language: "de-DE".into(),
            kind: RecommendationKind::Any,
            previous: Vec::new(),
            spoken: false,
        }
    }

    #[test]
    fn requests_are_validated_and_stored_with_the_audience() {
        let stored = input(request("  Something like Interstellar "), true).unwrap();
        assert_eq!(stored["question"], "Something like Interstellar");
        assert_eq!(stored["child"], true);
        assert_eq!(stored["spoken"], false);
        let mut spoken = request("A nice horror smoothie");
        spoken.spoken = true;
        assert_eq!(input(spoken, false).unwrap()["spoken"], true);
        assert!(input(request(" "), false).is_err());
        assert!(input(request(&"x".repeat(501)), false).is_err());
        let mut language = request("Comedy");
        language.language = "de; drop".into();
        assert!(input(language, false).is_err());
        let mut turns = request("More");
        turns.previous = (0..5)
            .map(|_| super::super::models::RecommendationTurn {
                question: "Again".into(),
                titles: vec!["Dune".into()],
            })
            .collect();
        assert!(input(turns, false).is_err());
    }
}
