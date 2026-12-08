use super::{Answer, Failure, Query};
use crate::AppState;
use anyhow::anyhow;
use pureportal_ai::{Defaults, Effort, ErrorCode, Request, Settings};
use serde_json::Value;
use std::time::Duration;

const ANSWER_TIMEOUT: Duration = Duration::from_secs(240);

pub(super) fn settings(
    state: &AppState,
    cli: pureportal_ai::Provider,
) -> Result<Settings, pureportal_ai::Error> {
    let root = state.config.data_root.join("ai");
    Settings::from_environment(
        cli,
        Defaults {
            home: Some(root.join("homes").join(cli.id())),
            install_directory: Some(root.join("tools")),
        },
    )
}

pub(super) fn failure(error: pureportal_ai::Error) -> Failure {
    match error.code {
        ErrorCode::NotSignedIn => Failure::SignedOut,
        ErrorCode::UsageLimit => Failure::Limited,
        _ => Failure::Unavailable(error.into()),
    }
}

pub(super) async fn complete(
    state: &AppState,
    cli: pureportal_ai::Provider,
    model: Option<&str>,
    query: &Query<'_>,
) -> Result<Answer, Failure> {
    let settings = settings(state, cli).map_err(failure)?;
    if settings.find().is_none() {
        pureportal_ai::install(&settings, None, |_| {})
            .await
            .map_err(failure)?;
    }
    let request = Request {
        prompt: query.input.to_owned(),
        instructions: query.instructions.to_owned(),
        model: model.map(str::to_owned),
        effort: Some(Effort::Low),
        output_schema: Some(query.schema.clone()),
        web_search: query.web_search,
        timeout: Some(ANSWER_TIMEOUT),
        ..Request::default()
    };
    let answer = pureportal_ai::run(&settings, &request, |_| {})
        .await
        .map_err(failure)?;
    let value = answer
        .structured
        .filter(Value::is_object)
        .ok_or_else(|| Failure::Unavailable(anyhow!("Structured answer missing")))?;
    Ok(Answer {
        value,
        model: answer.model,
    })
}

pub(super) async fn models(settings: &Settings) -> Result<Vec<String>, pureportal_ai::Error> {
    Ok(pureportal_ai::models(settings)
        .await?
        .into_iter()
        .map(|model| model.id)
        .collect())
}
