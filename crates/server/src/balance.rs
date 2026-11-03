use crate::AppState;
use anyhow::Result;
use chrono::{DateTime, Utc};
use plan::{Goal, Limits, Strategy};
use serde_json::json;
use std::time::Duration;

pub mod api;
mod layout;
mod moves;
mod plan;
mod schedule;
#[cfg(test)]
mod tests;
mod transfer;

pub use schedule::tick;
pub(crate) use schedule::{run as schedule, wake};
pub(crate) use transfer::STAGING_PREFIX;

const GIB: u64 = 1 << 30;
pub(crate) const JOB_KEY: &str = "storage_balance";

#[derive(sqlx::FromRow)]
struct Settings {
    enabled: bool,
    strategy: String,
    tolerance_percent: i16,
    tolerance_gib: i32,
    days: Vec<i16>,
    start_minute: i16,
    duration_minutes: i16,
    timezone: String,
    run_limit_gib: Option<i32>,
    revision: i64,
    next_run_at: Option<DateTime<Utc>>,
    run_started_at: Option<DateTime<Utc>>,
    run_until: Option<DateTime<Utc>>,
    run_finished_at: Option<DateTime<Utc>>,
    run_outcome: Option<String>,
    run_moved_bytes: i64,
    run_moves: i32,
}

impl Settings {
    async fn load(executor: impl sqlx::PgExecutor<'_>) -> sqlx::Result<Self> {
        sqlx::query_as("SELECT enabled,strategy,tolerance_percent,tolerance_gib,days,start_minute,duration_minutes,timezone,run_limit_gib,revision,next_run_at,run_started_at,run_until,run_finished_at,run_outcome,run_moved_bytes,run_moves FROM storage_balance WHERE id")
            .fetch_one(executor)
            .await
    }

    fn strategy(&self) -> Strategy {
        if self.strategy == "free_space" {
            Strategy::FreeSpace
        } else {
            Strategy::Percentage
        }
    }

    fn goal(&self) -> Goal {
        Goal {
            strategy: self.strategy(),
            tolerance_percent: self.tolerance_percent.max(0) as u16,
            tolerance_bytes: self.tolerance_gib.max(0) as u64 * GIB,
        }
    }

    fn active_run(&self) -> Option<DateTime<Utc>> {
        self.run_started_at
            .filter(|_| self.run_finished_at.is_none())
    }
}

pub(crate) async fn step(state: &AppState) -> Result<Option<Duration>> {
    moves::recover(state).await?;
    let settings = Settings::load(&state.db).await?;
    let Some(started) = settings.active_run() else {
        return Ok(None);
    };
    if settings.run_until.is_some_and(|until| until <= Utc::now()) {
        finish(state, "window_ended").await?;
        return Ok(None);
    }
    let remaining = settings.run_limit_gib.map(|limit| {
        (limit.max(0) as u64 * GIB).saturating_sub(settings.run_moved_bytes.max(0) as u64)
    });
    let layout = layout::Layout::load(state)
        .await?
        .with_units(state, Some(started))
        .await?;
    let limits = Limits {
        bytes: remaining.unwrap_or(u64::MAX),
        moves: 1,
    };
    let Some(next) = layout.plan(settings.goal(), limits).into_iter().next() else {
        let limited = remaining.is_some()
            && !layout
                .plan(
                    settings.goal(),
                    Limits {
                        bytes: u64::MAX,
                        ..limits
                    },
                )
                .is_empty();
        finish(state, if limited { "limit_reached" } else { "balanced" }).await?;
        return Ok(None);
    };
    let unit = &layout.units[next.unit];
    let request = moves::Request {
        source: layout.folder(unit.folder),
        destination: layout.folder(next.destination),
        name: &unit.name,
        estimate: unit.bytes,
    };
    match moves::perform(state, request).await? {
        moves::Outcome::Moved(bytes) => {
            sqlx::query("UPDATE storage_balance SET run_moved_bytes=run_moved_bytes+$1,run_moves=run_moves+1 WHERE run_started_at=$2 AND run_finished_at IS NULL")
                .bind(i64::try_from(bytes)?)
                .bind(started)
                .execute(&state.db)
                .await?;
        }
        moves::Outcome::Skipped => {}
        moves::Outcome::Cancelled => return Ok(None),
    }
    Ok(Some(Duration::from_secs(1)))
}

pub(crate) async fn finish(state: &AppState, outcome: &str) -> Result<()> {
    let started: Option<DateTime<Utc>> = sqlx::query_scalar("UPDATE storage_balance SET run_finished_at=now(),run_outcome=$1 WHERE run_started_at IS NOT NULL AND run_finished_at IS NULL RETURNING run_started_at")
        .bind(outcome)
        .fetch_optional(&state.db)
        .await?;
    let Some(started) = started else {
        return Ok(());
    };
    let libraries: Vec<uuid::Uuid> = sqlx::query_scalar(
        "SELECT DISTINCT library_id FROM storage_moves WHERE created_at>=$1 AND state='done'",
    )
    .bind(started)
    .fetch_all(&state.db)
    .await?;
    for library in libraries {
        crate::jobs::enqueue(
            state,
            "scan",
            json!({"library_id":library}),
            format!("scan:{library}"),
        )
        .await
        .map_err(|error| anyhow::anyhow!(error.1))?;
    }
    sqlx::query("DELETE FROM storage_moves WHERE state IN ('done','failed','cancelled') AND id NOT IN (SELECT id FROM storage_moves ORDER BY created_at DESC,id LIMIT 200)")
        .execute(&state.db)
        .await?;
    Ok(())
}
