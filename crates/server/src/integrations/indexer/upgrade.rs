mod replace;
#[cfg(test)]
mod tests;
pub(crate) use replace::replace;

use super::{
    automatic,
    models::{ReleaseFormat, ReleasePolicy, UpgradeBaseline},
    monitor, priority,
    quality::{self, PackFit},
};
use crate::{
    AppState,
    acquisition_import::naming,
    error::{ApiError, ApiResult},
    metadata::{
        discover,
        providers::{ContentScope, Patch, Reference},
        transport,
    },
    requests::{self, creation, scope::RequestScope},
    wanted::models::{VideoCategory, resolution_class},
};
use axum::http::StatusCode;
use chrono::{DateTime, Utc};
use serde_json::Value;
use std::{path::Path, time::Duration};
use uuid::Uuid;

pub(crate) const JOB_KEY: &str = "quality-upgrades";
const INTERVAL: Duration = Duration::from_secs(6 * 3600);
const CHECKS_PER_RUN: i64 = 5;
const RECHECK_DAYS: i32 = 30;
const RETRY_DAYS: i32 = 1;
const LONGEST_SEARCH_DAYS: i32 = 7;

pub(crate) async fn baseline(
    connection: &mut sqlx::PgConnection,
    request: Uuid,
    file: Uuid,
    policy: &ReleasePolicy,
) -> ApiResult<UpgradeBaseline> {
    let file: Option<(String, Value, i64, Option<i16>)> =
        sqlx::query_as("SELECT path,probe,size,video_resolution FROM media_files WHERE id=$1")
            .bind(file)
            .fetch_optional(&mut *connection)
            .await?;
    let Some((path, probe, size, resolution)) = file else {
        return Err(ApiError(StatusCode::CONFLICT, "upgrade_source_missing"));
    };
    let source: Option<Value> =
        sqlx::query_scalar("SELECT source_metadata FROM requests WHERE id=$1")
            .bind(request)
            .fetch_one(&mut *connection)
            .await?;
    let source: Option<Patch> = source
        .map(serde_json::from_value)
        .transpose()
        .map_err(|_| ApiError(StatusCode::INTERNAL_SERVER_ERROR, "invalid_request_source"))?;
    let field = |name: &str| source.as_ref().map(|source| &source.fields[name]);
    let name = Path::new(&path)
        .file_stem()
        .map(|stem| stem.to_string_lossy().into_owned())
        .unwrap_or_default();
    let traits = naming::file_traits(
        &name,
        &probe,
        resolution.map(|value| resolution_class(value as u16)),
    );
    Ok(quality::baseline(
        &traits,
        size as u64,
        &quality::Context {
            policy,
            original_language: field("original_language").and_then(Value::as_str),
            runtime_minutes: field("runtime")
                .and_then(Value::as_u64)
                .map(|minutes| minutes as u32),
            title_year: field("year").and_then(Value::as_u64),
            pack_fit: PackFit::NotApplicable,
        },
    ))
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
    let upgrade: bool = sqlx::query_scalar(
        "SELECT EXISTS(SELECT 1 FROM requests WHERE id=$1 AND upgrade_of IS NOT NULL AND status='monitoring')",
    )
    .bind(request)
    .fetch_one(&state.db)
    .await?;
    if upgrade {
        close(state, request, "no_upgrade_found").await?;
    }
    Ok(upgrade)
}

async fn expire(state: &AppState) -> ApiResult<()> {
    let stale: Vec<Uuid> = sqlx::query_scalar("SELECT r.id FROM requests r WHERE r.upgrade_of IS NOT NULL AND r.status IN ('monitoring','needs_attention','awaiting_approval') AND (r.created_at<now()-make_interval(days=>$1) OR NOT EXISTS(SELECT 1 FROM media_files f WHERE f.id=r.upgrade_of AND f.available))")
        .bind(LONGEST_SEARCH_DAYS)
        .fetch_all(&state.db)
        .await?;
    for request in stale {
        close(state, request, "no_upgrade_found").await?;
    }
    Ok(())
}

struct Candidate {
    movie: Uuid,
    file: Uuid,
    tmdb: String,
}

async fn candidates(state: &AppState, movies: u16, anime: u16) -> ApiResult<Vec<Candidate>> {
    let rows: Vec<(Uuid, Uuid, String)> = sqlx::query_as(
        "SELECT movie,file,tmdb FROM (
            SELECT DISTINCT ON (w.id) w.id movie,f.id file,w.external_ids->'tmdb:movie'->>'id' tmdb,c.next_check_at,video_resolution_class(f.video_resolution) resolution
            FROM movie_works w
            JOIN libraries l ON l.id=w.library_id AND l.available AND l.managed AND NOT l.protected
            JOIN movie_items m ON m.movie_id=w.id AND m.extra_type IS NULL
            JOIN media_files f ON f.item_id=m.item_id AND f.available AND f.video_resolution IS NOT NULL
            LEFT JOIN quality_upgrade_checks c ON c.movie_id=w.id
            WHERE w.external_ids->'tmdb:movie'->>'id' IS NOT NULL
              AND (c.next_check_at IS NULL OR c.next_check_at<=now())
              AND video_resolution_class(f.video_resolution)<=CASE WHEN title_is_anime('movie',w.external_ids) THEN $2 ELSE $1 END
              AND NOT EXISTS(SELECT 1 FROM requests r WHERE r.provider='tmdb:movie' AND r.external_id=w.external_ids->'tmdb:movie'->>'id' AND r.status NOT IN ('available','cancelled','rejected'))
            ORDER BY w.id,video_resolution_class(f.video_resolution) DESC,f.size DESC
        ) due ORDER BY next_check_at NULLS FIRST,resolution,movie LIMIT $3",
    )
    .bind(i16::try_from(movies).unwrap_or(i16::MAX))
    .bind(i16::try_from(anime).unwrap_or(i16::MAX))
    .bind(CHECKS_PER_RUN)
    .fetch_all(&state.db)
    .await?;
    Ok(rows
        .into_iter()
        .map(|(movie, file, tmdb)| Candidate { movie, file, tmdb })
        .collect())
}

async fn remember(
    connection: &mut sqlx::PgConnection,
    candidate: &Candidate,
    request: Option<Uuid>,
    days: i32,
) -> ApiResult<()> {
    sqlx::query("INSERT INTO quality_upgrade_checks(movie_id,file_id,request_id,checked_at,next_check_at) VALUES($1,$2,$3,now(),now()+make_interval(days=>$4)) ON CONFLICT(movie_id) DO UPDATE SET file_id=excluded.file_id,request_id=excluded.request_id,checked_at=excluded.checked_at,next_check_at=excluded.next_check_at")
        .bind(candidate.movie)
        .bind(candidate.file)
        .bind(request)
        .bind(days)
        .execute(connection)
        .await?;
    Ok(())
}

async fn start(
    state: &AppState,
    profile: Uuid,
    integration: &crate::integrations::Integration,
    candidate: &Candidate,
) -> ApiResult<()> {
    let reference = Reference {
        entity: "movie".into(),
        id: candidate.tmdb.clone(),
        locale: "en-US".into(),
    };
    let source = transport::fetch(state, integration, &reference, ContentScope::General).await?;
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
    let request = creation::ResolvedRequest {
        title,
        kind: "movie".into(),
        protected: false,
        scope: RequestScope::Title,
        source: Some(source),
        episodes: Vec::new(),
        languages: Vec::new(),
        resolution: None,
        upgrade_of: Some(candidate.file),
    };
    let mut tx = state.db.begin().await?;
    let created = creation::create_automatic(&mut tx, profile, &request).await?;
    if created.status == "monitoring" {
        let now: DateTime<Utc> = sqlx::query_scalar("SELECT clock_timestamp()")
            .fetch_one(&mut *tx)
            .await?;
        monitor::store(
            &mut tx,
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
    remember(&mut tx, candidate, Some(created.id), RECHECK_DAYS).await?;
    tx.commit().await?;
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
    let profile: Option<Uuid> = sqlx::query_scalar("SELECT w.upgrades_profile_id FROM wanted_settings w JOIN profiles p ON p.id=w.upgrades_profile_id JOIN accounts a ON a.id=p.account_id WHERE a.admin AND a.adult")
        .fetch_optional(&mut *connection)
        .await?;
    let Some(profile) = profile else {
        return Ok(Some(INTERVAL));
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
        return Ok(Some(INTERVAL));
    }
    let Ok(integration) = discover::tmdb_integration(state).await else {
        return Ok(Some(INTERVAL));
    };
    let movies = settings.versions.choice(VideoCategory::Movies).wanted;
    let anime = settings.versions.choice(VideoCategory::Anime).wanted;
    for candidate in candidates(state, movies, anime)
        .await
        .map_err(unavailable)?
    {
        if let Err(error) = start(state, profile, &integration, &candidate).await {
            tracing::warn!(error_code = error.1, "Upgrade check not started");
            remember(
                &mut *state.db.acquire().await?,
                &candidate,
                None,
                RETRY_DAYS,
            )
            .await
            .map_err(unavailable)?;
        }
    }
    Ok(Some(INTERVAL))
}
