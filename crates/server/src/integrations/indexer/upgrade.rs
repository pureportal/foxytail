mod movies;
mod owned;
mod pace;
mod replace;
mod seasons;
#[cfg(test)]
mod tests;
pub(crate) use replace::replace;

use super::{
    automatic,
    models::{ReleaseFormat, ReleasePolicy, UpgradeBaseline},
    monitor, priority,
};
use crate::{
    AppState,
    error::{ApiError, ApiResult},
    integrations::Integration,
    metadata::{
        discover,
        providers::{ContentScope, Patch, Reference},
        transport,
    },
    requests::{self, creation},
    wanted::models::{VideoCategory, WantedSettings},
};
use axum::http::StatusCode;
use chrono::{DateTime, Utc};
use std::time::Duration;
use uuid::Uuid;

pub(crate) const JOB_KEY: &str = "quality-upgrades";
const LONGEST_SEARCH_DAYS: i32 = 7;
const DOWNLOADING: &str = "EXISTS(SELECT 1 FROM acquisitions a WHERE a.request_id=r.id AND a.status IN ('pending_submission','submitting','submitted','queued','paused','downloading','post_processing','validating','importing'))";

struct Thresholds {
    movies: i16,
    series: i16,
    anime: i16,
    adult: i16,
    hentai: i16,
}

impl Thresholds {
    fn new(settings: &WantedSettings) -> Self {
        let wanted =
            |category| i16::try_from(settings.versions.choice(category).wanted).unwrap_or(i16::MAX);
        Self {
            movies: wanted(VideoCategory::Movies),
            series: wanted(VideoCategory::Series),
            anime: wanted(VideoCategory::Anime),
            adult: wanted(VideoCategory::Adult),
            hentai: wanted(VideoCategory::Hentai),
        }
    }
}

pub(crate) async fn baseline(
    connection: &mut sqlx::PgConnection,
    request: Uuid,
    policy: &ReleasePolicy,
) -> ApiResult<UpgradeBaseline> {
    owned::load(connection, request).await?.baseline(policy)
}

async fn source(
    state: &AppState,
    integration: &Integration,
    reference: &Reference,
    protected: bool,
) -> ApiResult<(Patch, String)> {
    let scope = if protected {
        ContentScope::Protected
    } else {
        ContentScope::General
    };
    let source = transport::fetch(state, integration, reference, scope).await?;
    let title = source.fields["title"]
        .as_str()
        .map(str::trim)
        .filter(|title| {
            !title.is_empty() && title.len() <= 300 && !title.chars().any(char::is_control)
        })
        .ok_or(ApiError(
            StatusCode::BAD_GATEWAY,
            "invalid_provider_response",
        ))?
        .to_owned();
    Ok((source, title))
}

async fn open(
    connection: &mut sqlx::PgConnection,
    profile: Uuid,
    request: &creation::ResolvedRequest,
) -> ApiResult<(Uuid, i32)> {
    let created = creation::create_automatic(connection, profile, request).await?;
    if created.status == "monitoring" {
        let now: DateTime<Utc> = sqlx::query_scalar("SELECT clock_timestamp()")
            .fetch_one(&mut *connection)
            .await?;
        monitor::store(
            connection,
            created.id,
            profile,
            monitor::Schedule {
                enabled: true,
                interval_seconds: 3600,
                next_search_at: now,
                automatic: true,
                language: None,
                format: ReleaseFormat::default(),
            },
        )
        .await?;
    }
    let policy = crate::wanted::policy_for_request(connection, created.id, None).await?;
    let condition = owned::load(connection, created.id)
        .await?
        .condition(&policy);
    Ok((created.id, pace::base_days(condition)))
}

async fn close(state: &AppState, request: Uuid, reason: &str) -> ApiResult<()> {
    let mut tx = state.db.begin().await?;
    sqlx::query(
        "UPDATE request_search_monitors SET enabled=false,updated_at=now() WHERE request_id=$1",
    )
    .bind(request)
    .execute(&mut *tx)
    .await?;
    automatic::cancel_pending(&mut tx, request, reason).await?;
    requests::record_change(&mut tx, request, "cancelled", Some(reason)).await?;
    tx.commit().await?;
    Ok(())
}

pub(crate) async fn close_unmatched(state: &AppState, request: Uuid) -> ApiResult<bool> {
    let (upgrade, downloading): (bool, bool) = sqlx::query_as(sqlx::AssertSqlSafe(format!(
        "SELECT r.upgrade AND r.status='monitoring',{DOWNLOADING} FROM requests r WHERE r.id=$1"
    )))
    .bind(request)
    .fetch_one(&state.db)
    .await?;
    if upgrade && !downloading {
        close(state, request, "no_upgrade_found").await?;
    }
    Ok(upgrade)
}

async fn expire(state: &AppState) -> ApiResult<()> {
    let stale: Vec<Uuid> = sqlx::query_scalar(sqlx::AssertSqlSafe(format!("SELECT r.id FROM requests r WHERE r.upgrade AND r.status IN ('monitoring','needs_attention','awaiting_approval') AND NOT {DOWNLOADING} AND (r.created_at<now()-make_interval(days=>$1) OR NOT EXISTS(SELECT 1 FROM request_upgrade_files s JOIN media_files f ON f.id=s.file_id WHERE s.request_id=r.id AND f.available))")))
        .bind(LONGEST_SEARCH_DAYS)
        .fetch_all(&state.db)
        .await?;
    for request in stale {
        close(state, request, "no_upgrade_found").await?;
    }
    Ok(())
}

pub(crate) async fn run(state: &AppState) -> anyhow::Result<Option<Duration>> {
    let unavailable = |error: ApiError| anyhow::anyhow!(error.1);
    let mut connection = state.db.acquire().await?;
    let (settings, _) = crate::wanted::load(&mut connection)
        .await
        .map_err(unavailable)?;
    if !settings.upgrades {
        return Ok(None);
    }
    if !crate::billing::entitled(state, crate::billing::QUALITY_UPGRADES) {
        return Ok(Some(pace::RUN_INTERVAL));
    }
    let profile: Option<Uuid> = sqlx::query_scalar("SELECT w.upgrades_profile_id FROM wanted_settings w JOIN profiles p ON p.id=w.upgrades_profile_id JOIN accounts a ON a.id=p.account_id WHERE a.admin AND a.adult")
        .fetch_optional(&mut *connection)
        .await?;
    let Some(profile) = profile else {
        return Ok(Some(pace::RUN_INTERVAL));
    };
    let searchable = priority::current(
        &priority::ordered(&mut connection)
            .await
            .map_err(unavailable)?,
        None,
    )
    .is_some();
    drop(connection);
    expire(state).await.map_err(unavailable)?;
    if !searchable {
        return Ok(Some(pace::RUN_INTERVAL));
    }
    let Ok(integration) = discover::tmdb_integration(state).await else {
        return Ok(Some(pace::RUN_INTERVAL));
    };
    let thresholds = Thresholds::new(&settings);
    let (movies, movies_due) = movies::candidates(state, &thresholds, pace::MOST_CHECKS_PER_RUN)
        .await
        .map_err(unavailable)?;
    let (seasons, seasons_due) = seasons::candidates(state, &thresholds, pace::MOST_CHECKS_PER_RUN)
        .await
        .map_err(unavailable)?;
    let open = pace::open_checks(&mut *state.db.acquire().await?)
        .await
        .map_err(unavailable)?;
    let (movie_checks, season_checks) = pace::split(
        pace::budget(movies_due + seasons_due, open),
        movies_due,
        seasons_due,
    );
    movies::check(
        state,
        profile,
        &integration,
        &movies[..movie_checks.min(movies.len())],
    )
    .await
    .map_err(unavailable)?;
    seasons::check(
        state,
        profile,
        &integration,
        &seasons[..season_checks.min(seasons.len())],
    )
    .await
    .map_err(unavailable)?;
    Ok(Some(pace::RUN_INTERVAL))
}
