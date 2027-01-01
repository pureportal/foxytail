use super::settings::TASK;
use crate::{AppState, notifications};
use anyhow::Result;
use chrono::{DateTime, NaiveDate, TimeDelta, Utc};
use pureportal_ai::{Provider, Status};
use serde::Serialize;
use std::time::Duration;

const EARLIEST_END: TimeDelta = TimeDelta::days(3);
const NOTICE: TimeDelta = TimeDelta::days(7);
const CHECK_INTERVAL: Duration = Duration::from_secs(3600);

#[derive(Clone, Debug, PartialEq, Eq, Serialize, utoipa::ToSchema)]
pub struct SignInEnding {
    #[schema(value_type = String)]
    pub provider: Provider,
    pub renew_by: NaiveDate,
}

pub(super) fn ending(
    provider: Provider,
    status: &Status,
    now: DateTime<Utc>,
) -> Option<SignInEnding> {
    let ends_at = DateTime::from_timestamp(status.sign_in_ends_at?.unix_timestamp(), 0)?;
    let renew_by = ends_at - EARLIEST_END;
    (now >= renew_by - NOTICE).then(|| SignInEnding {
        provider,
        renew_by: renew_by.date_naive(),
    })
}

pub async fn check(state: &AppState) -> Result<()> {
    let ending = match state.ai.selection(TASK).await? {
        Some(selection) => {
            let status = state.ai.status(selection.provider, false).await?;
            if !status.ready {
                return Ok(());
            }
            ending(selection.provider, &status, Utc::now())
        }
        None => None,
    };
    notifications::sign_in_ending(&state.db, ending.as_ref()).await?;
    Ok(())
}

pub async fn run(state: &AppState) -> Result<()> {
    loop {
        if let Err(error) = check(state).await {
            tracing::warn!(error_code = "ai_sign_in_check_failed", cause = %error, "AI sign-in check failed");
        }
        tokio::time::sleep(CHECK_INTERVAL).await;
    }
}
