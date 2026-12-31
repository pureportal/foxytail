use super::{
    automatic::Outcome,
    identity,
    models::{ReleaseFormat, ReleasePolicy},
    priority::{self, Ranked},
    search,
};
use crate::{
    AppState, auth,
    error::{ApiError, ApiResult},
    integrations::get,
    jobs,
};
use axum::{
    Json,
    extract::{Path, State},
    http::{HeaderMap, StatusCode},
};
use chrono::{DateTime, Utc};
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};
use std::time::Duration;
use uuid::Uuid;

#[derive(Deserialize, utoipa::ToSchema)]
#[schema(rename_all = "camelCase")]
#[serde(deny_unknown_fields)]
pub struct SearchMonitorInput {
    pub generation: Option<Uuid>,
    pub enabled: bool,
    pub interval_seconds: u32,
    pub next_search_at: Option<DateTime<Utc>>,
    #[serde(default)]
    pub automatic: bool,
    #[serde(default)]
    #[schema(max_length = 35)]
    pub language: Option<String>,
    #[serde(default)]
    pub format: ReleaseFormat,
}

#[derive(Deserialize, Serialize, utoipa::ToSchema)]
#[schema(rename_all = "camelCase")]
pub struct SearchMonitor {
    pub generation: Uuid,
    pub request_id: Uuid,
    pub policy: ReleasePolicy,
    pub enabled: bool,
    pub interval_seconds: i32,
    pub next_search_at: DateTime<Utc>,
    pub last_search_at: Option<DateTime<Utc>>,
    pub last_error: Option<String>,
    #[serde(default)]
    pub automatic: bool,
    #[serde(default)]
    pub language: Option<String>,
}

async fn read(connection: &mut sqlx::PgConnection, id: Uuid) -> ApiResult<Option<SearchMonitor>> {
    let value: Option<Value> = sqlx::query_scalar("SELECT jsonb_build_object('generation',generation,'request_id',request_id,'policy',policy,'enabled',enabled,'interval_seconds',interval_seconds,'next_search_at',next_search_at,'last_search_at',last_search_at,'last_error',last_error,'automatic',automatic_library_id IS NOT NULL,'language',language_override) FROM request_search_monitors WHERE request_id=$1").bind(id).fetch_optional(connection).await?;
    crate::api::response::<Option<SearchMonitor>>(json!(value)).map(|Json(value)| value)
}

#[utoipa::path(
    get,
    path = "/requests/{id}/search-monitor",
    operation_id = "get_search_monitor",
    tag = "releases",
    summary = "Get automatic searching of a request",
    description = "Shows whether and how often the server searches indexers for a request on its own, and which library it imports into.",
    params(("id" = Uuid, Path)),
    responses((status = 200, description = "OK", body = SearchMonitor)),
    extensions(("x-pureportal" = json!({"mcp": "catalog", "area": "downloads"})))
)]
pub async fn inspect(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(id): Path<Uuid>,
) -> ApiResult<Json<SearchMonitor>> {
    let identity = auth::authenticate(&state, &headers).await?;
    identity.require_admin()?;
    let (protected, owner): (bool, Uuid) =
        sqlx::query_as("SELECT protected,profile_id FROM requests WHERE id=$1")
            .bind(id)
            .fetch_one(&state.db)
            .await?;
    identity.require_private_access(protected, owner)?;
    read(&mut *state.db.acquire().await?, id)
        .await?
        .map(Json)
        .ok_or(ApiError(StatusCode::NOT_FOUND, "search_monitor_missing"))
}

#[utoipa::path(
    put,
    path = "/requests/{id}/search-monitor",
    operation_id = "update_search_monitor",
    tag = "releases",
    summary = "Change automatic searching of a request",
    description = "Turns automatic indexer searches for a request on or off and sets the target library and release policy. Administrators only.",
    params(("id" = Uuid, Path)),
    request_body = SearchMonitorInput,
    responses((status = 200, description = "OK", body = SearchMonitor)),
    extensions(("x-pureportal" = json!({"mcp": "catalog", "area": "downloads", "synonyms": ["monitor", "auto download"]})))
)]
pub async fn update(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(id): Path<Uuid>,
    Json(input): Json<SearchMonitorInput>,
) -> ApiResult<Json<SearchMonitor>> {
    let identity = auth::authenticate(&state, &headers).await?;
    identity.require_admin()?;
    let language = input
        .language
        .as_deref()
        .map(str::trim)
        .filter(|language| !language.is_empty());
    if !(300..=86400).contains(&input.interval_seconds) {
        return Err(ApiError(StatusCode::BAD_REQUEST, "invalid_search_monitor"));
    }
    let mut tx = state.db.begin().await?;
    let (status, protected, owner): (String, bool, Uuid) =
        sqlx::query_as("SELECT status,protected,profile_id FROM requests WHERE id=$1 FOR UPDATE")
            .bind(id)
            .fetch_one(&mut *tx)
            .await?;
    let identity =
        auth::session_identity(&mut tx, identity.session_id, identity.profile_id).await?;
    identity.require_admin()?;
    if input.enabled && !identity.adult {
        return Err(ApiError(
            StatusCode::FORBIDDEN,
            "monitor_authorization_required",
        ));
    }
    let database_time: DateTime<Utc> = sqlx::query_scalar("SELECT clock_timestamp()")
        .fetch_one(&mut *tx)
        .await?;
    if input.next_search_at.is_some_and(|time| {
        time < database_time - chrono::Duration::seconds(5)
            || time > database_time + chrono::Duration::days(365)
    }) {
        return Err(ApiError(StatusCode::BAD_REQUEST, "invalid_search_monitor"));
    }
    let next = input.next_search_at.unwrap_or(database_time);
    identity.require_private_access(protected, owner)?;
    if input.enabled && status != "monitoring" {
        return Err(ApiError(StatusCode::CONFLICT, "request_not_ready"));
    }
    if input.enabled && priority::current(&priority::ordered(&mut tx).await?, None).is_none() {
        return Err(ApiError(StatusCode::BAD_REQUEST, "indexer_required"));
    }
    let existing: Option<Uuid> = sqlx::query_scalar(
        "SELECT generation FROM request_search_monitors WHERE request_id=$1 FOR UPDATE",
    )
    .bind(id)
    .fetch_optional(&mut *tx)
    .await?;
    if existing != input.generation {
        return Err(ApiError(StatusCode::CONFLICT, "search_monitor_changed"));
    }
    store(
        &mut tx,
        id,
        identity.profile_id,
        Schedule {
            enabled: input.enabled,
            interval_seconds: input.interval_seconds as i32,
            next_search_at: next,
            automatic: input.automatic,
            language,
            format: input.format,
        },
    )
    .await?;
    let saved = read(&mut tx, id)
        .await?
        .ok_or(ApiError(StatusCode::CONFLICT, "search_monitor_changed"))?;
    tx.commit().await?;
    Ok(Json(saved))
}

pub(crate) struct Schedule<'a> {
    pub enabled: bool,
    pub interval_seconds: i32,
    pub next_search_at: DateTime<Utc>,
    pub automatic: bool,
    pub language: Option<&'a str>,
    pub format: ReleaseFormat,
}

pub(crate) async fn store(
    connection: &mut sqlx::PgConnection,
    id: Uuid,
    profile: Uuid,
    schedule: Schedule<'_>,
) -> ApiResult<()> {
    let (status, protected, kind, reason): (String, bool, String, Option<String>) =
        sqlx::query_as("SELECT status,protected,kind,reason FROM requests WHERE id=$1")
            .bind(id)
            .fetch_one(&mut *connection)
            .await?;
    let automatic = if schedule.enabled && schedule.automatic {
        let destination = crate::catalog::destinations::for_request(connection, id).await?;
        let target = super::SelectRelease {
            library_id: destination.library,
            folder_id: None,
        };
        super::automatic::authority::configuration(connection, &target, &kind, protected).await?;
        Some(target)
    } else {
        None
    };
    let mut policy = crate::wanted::policy_for_request(connection, id, schedule.language).await?;
    policy.format = schedule.format;
    if policy.validate().is_err() {
        return Err(ApiError(StatusCode::BAD_REQUEST, "invalid_search_monitor"));
    }
    sqlx::query("INSERT INTO request_search_monitors(request_id,generation,profile_id,policy,enabled,interval_seconds,next_search_at,automatic_library_id,language_override,automatic_folder_id) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) ON CONFLICT(request_id) DO UPDATE SET generation=excluded.generation,profile_id=excluded.profile_id,indexer_id=NULL,policy=excluded.policy,enabled=excluded.enabled,interval_seconds=excluded.interval_seconds,next_search_at=excluded.next_search_at,automatic_library_id=excluded.automatic_library_id,automatic_folder_id=excluded.automatic_folder_id,language_override=excluded.language_override,season_cursor=NULL,miss_streak=0,last_error=NULL,active_search_id=NULL,updated_at=now()")
        .bind(id).bind(Uuid::new_v4()).bind(profile).bind(json!(policy)).bind(schedule.enabled).bind(schedule.interval_seconds).bind(schedule.next_search_at)
        .bind(automatic.as_ref().map(|target|target.library_id)).bind(schedule.language).bind(automatic.as_ref().and_then(|target|target.folder_id)).execute(&mut *connection).await?;
    if reason.as_deref() == Some(NO_LIBRARY_FOLDER) {
        crate::requests::record_change(connection, id, &status, None).await?;
    }
    let cancelled =
        super::automatic::cancel_pending(connection, id, "automatic_acquisition_reconfigured")
            .await?;
    if status == "selected" && cancelled {
        crate::requests::record_change(
            connection,
            id,
            "monitoring",
            Some("automatic_acquisition_reconfigured"),
        )
        .await?;
    }
    let job = jobs::enqueue_in(
        connection,
        "release_search",
        json!({"request_id":id}),
        format!("release_search:{id}"),
    )
    .await?;
    sqlx::query("UPDATE jobs SET available_at=$2 WHERE id=$1 AND state='queued'")
        .bind(job)
        .bind(schedule.next_search_at)
        .execute(&mut *connection)
        .await?;
    Ok(())
}

#[derive(sqlx::FromRow)]
struct Pending {
    generation: Uuid,
    indexer_id: Option<Uuid>,
    policy: Value,
    interval_seconds: i32,
    miss_streak: i32,
    next_search_at: DateTime<Utc>,
    authorized: bool,
    database_time: DateTime<Utc>,
    active_search_id: Option<Uuid>,
    season_cursor: Option<i32>,
    scope: Value,
    kind: String,
}

const NEXT_STEP_DELAY: Duration = Duration::from_secs(5);
const PERSISTENT_FAILURE_CYCLES: i32 = 3;
const LONGEST_WAIT_SECONDS: u64 = 7 * 24 * 3600;

pub(crate) fn cycle_delay(interval_seconds: i32, miss_streak: i32) -> Duration {
    let base = interval_seconds.max(1) as u64;
    let grown = base + base / 2 * miss_streak.max(0) as u64;
    Duration::from_secs(grown.min(LONGEST_WAIT_SECONDS.max(base)))
}

struct Step {
    indexer: Uuid,
    season: Option<i32>,
}

async fn next_season_focus(
    state: &AppState,
    request: Uuid,
    pending: &Pending,
    step: &Step,
    outcome: Option<&'static str>,
) -> ApiResult<Option<i32>> {
    let whole_series =
        matches!(pending.kind.as_str(), "series" | "anime") && pending.scope["type"] == "title";
    let continues = matches!(
        outcome,
        None | Some(identity::REVIEW | identity::CHECKING | identity::UNAVAILABLE)
    );
    if !whole_series || !continues {
        return Ok(None);
    }
    let mut connection = state.db.acquire().await?;
    let busy: bool = sqlx::query_scalar("SELECT EXISTS(SELECT 1 FROM automatic_acquisitions WHERE request_id=$1 AND state IN ('queued','staged')) OR EXISTS(SELECT 1 FROM acquisitions WHERE request_id=$1 AND status IN ('pending_submission','submitting','submitted','queued','paused','downloading','post_processing','validating','importing'))")
        .bind(request)
        .fetch_one(&mut *connection)
        .await?;
    if busy {
        return Ok(None);
    }
    let mut seasons: Vec<i32> = crate::requests::coverage::episode_states(&mut connection, request)
        .await?
        .iter()
        .filter(|episode| episode.wanted())
        .map(|episode| episode.season as i32)
        .collect();
    seasons.dedup();
    drop(connection);
    let indexer = get(state, step.indexer).await?;
    let searchable = super::inspect_capabilities(state, &indexer, false)
        .await?
        .searches
        .iter()
        .any(|search| {
            search.available
                && search.function == "tvsearch"
                && search
                    .parameters
                    .iter()
                    .any(|parameter| parameter == "season")
        });
    Ok(searchable
        .then(|| {
            seasons
                .into_iter()
                .find(|season| step.season.is_none_or(|cursor| *season > cursor))
        })
        .flatten())
}

fn request_level(error: &str) -> bool {
    matches!(
        error,
        "request_not_ready"
            | "request_changed"
            | "unavailable"
            | "invalid_query"
            | "invalid_release_policy"
            | "unsupported_request_kind"
    )
}

async fn end_cycle(
    state: &AppState,
    request: Uuid,
    monitor: &Pending,
    order: &[Ranked],
) -> anyhow::Result<Option<Duration>> {
    let error = priority::current(order, None)
        .is_none()
        .then_some("indexer_disabled");
    let streak = monitor.miss_streak.saturating_add(1);
    let delay = cycle_delay(monitor.interval_seconds, streak);
    let updated=sqlx::query("UPDATE request_search_monitors SET indexer_id=NULL,season_cursor=NULL,active_search_id=NULL,last_error=COALESCE($3,last_error),miss_streak=$5,next_search_at=now()+make_interval(secs=>$4),updated_at=now() WHERE request_id=$1 AND generation=$2 AND enabled")
        .bind(request).bind(monitor.generation).bind(error).bind(delay.as_secs_f64()).bind(streak).execute(&state.db).await?.rows_affected();
    Ok((updated == 1).then_some(delay))
}

pub(crate) async fn run(state: &AppState, request_id: Uuid) -> anyhow::Result<Option<Duration>> {
    let monitor: Option<Pending> = sqlx::query_as("SELECT m.generation,m.indexer_id,m.policy,m.interval_seconds,m.miss_streak,m.next_search_at,m.active_search_id,m.season_cursor,r.scope,r.kind,(a.adult AND a.admin AND (NOT r.protected OR r.profile_id=m.profile_id)) authorized,clock_timestamp() database_time FROM request_search_monitors m JOIN requests r ON r.id=m.request_id JOIN profiles p ON p.id=m.profile_id JOIN accounts a ON a.id=p.account_id WHERE m.request_id=$1 AND m.enabled AND r.status='monitoring'").bind(request_id).fetch_optional(&state.db).await?;
    let Some(monitor) = monitor else {
        return Ok(None);
    };
    if !monitor.authorized {
        pause_unauthorized(state, request_id, monitor.generation)
            .await
            .map_err(|error| anyhow::anyhow!(error.1))?;
        return Ok(None);
    }
    if crate::requests::coverage::refresh(state, request_id)
        .await
        .map_err(|error| anyhow::anyhow!(error.1))?
    {
        return Ok(None);
    }
    if monitor.next_search_at > monitor.database_time {
        return Ok(Some(
            (monitor.next_search_at - monitor.database_time)
                .to_std()
                .unwrap_or(Duration::from_secs(1))
                .max(Duration::from_secs(1)),
        ));
    }
    if let Err(error) = crate::metadata::details::refresh_request(state, request_id).await {
        tracing::warn!(error_code = "request_release_dates_unavailable", cause = %error, "Release dates not refreshed");
    }
    let order = priority::ordered(&mut *state.db.acquire().await?)
        .await
        .map_err(|error| anyhow::anyhow!(error.1))?;
    let Some(indexer) = priority::current(&order, monitor.indexer_id) else {
        return end_cycle(state, request_id, &monitor, &order).await;
    };
    let resuming = monitor.indexer_id == Some(indexer);
    let step = Step {
        indexer,
        season: monitor.season_cursor.filter(|_| resuming),
    };
    let result = if let Some(search_id) = monitor.active_search_id.filter(|_| resuming) {
        search::resume(state, monitor.generation, request_id, search_id).await
    } else {
        search::perform(
            state,
            monitor.generation,
            request_id,
            step.indexer,
            serde_json::from_value(monitor.policy.clone())?,
            step.season.map(|season| season as u32),
        )
        .await
    };
    if let Ok(page) = &result
        && page
            .next_offset
            .is_some_and(|offset| i64::from(offset) < super::automatic::RELEASES_CONSIDERED)
    {
        let updated=sqlx::query("UPDATE request_search_monitors SET last_error=NULL,next_search_at=clock_timestamp()+interval '3 seconds',updated_at=now() WHERE request_id=$1 AND generation=$2 AND enabled AND active_search_id=$3")
            .bind(request_id).bind(monitor.generation).bind(page.id).execute(&state.db).await?.rows_affected();
        return Ok((updated == 1).then_some(Duration::from_secs(3)));
    }
    let result = match result {
        Ok(result) => super::automatic::queue(state, request_id, monitor.generation, &result).await,
        Err(error) => Err(error),
    };
    sqlx::query("UPDATE request_search_monitors SET active_search_id=NULL WHERE request_id=$1 AND generation=$2")
        .bind(request_id).bind(monitor.generation).execute(&state.db).await?;
    if result
        .as_ref()
        .err()
        .is_some_and(|error| error.1 == "unavailable")
    {
        let authorized:Option<bool>=sqlx::query_scalar("SELECT a.adult AND a.admin AND (NOT r.protected OR r.profile_id=m.profile_id) FROM request_search_monitors m JOIN requests r ON r.id=m.request_id JOIN profiles p ON p.id=m.profile_id JOIN accounts a ON a.id=p.account_id WHERE m.request_id=$1 AND m.generation=$2 AND m.enabled").bind(request_id).bind(monitor.generation).fetch_optional(&state.db).await?;
        if authorized == Some(false) {
            pause_unauthorized(state, request_id, monitor.generation)
                .await
                .map_err(|error| anyhow::anyhow!(error.1))?;
            return Ok(None);
        }
    }
    let paused: bool = sqlx::query_scalar("SELECT status IN ('selected','submitted','downloading','validating','importing','available') FROM requests WHERE id=$1")
        .bind(request_id).fetch_optional(&state.db).await?.unwrap_or(false);
    if paused {
        return Ok(None);
    }
    let (reason, unmatched) = match &result {
        Ok(Outcome::Settled(reason)) => (*reason, false),
        Ok(Outcome::Unmatched(reason)) => (*reason, true),
        Err(error) => (Some(error.1), !request_level(error.1)),
    };
    if result.is_err() && !unmatched {
        sqlx::query("UPDATE request_search_monitors SET enabled=false,last_search_at=now(),last_error=$3,updated_at=now() WHERE request_id=$1 AND generation=$2 AND enabled")
            .bind(request_id).bind(monitor.generation).bind(reason).execute(&state.db).await?;
        return Ok(None);
    }
    let next_season = if result.is_err() {
        None
    } else {
        next_season_focus(state, request_id, &monitor, &step, reason)
            .await
            .map_err(|error| anyhow::anyhow!(error.1))?
    };
    let fallback = unmatched
        .then(|| priority::after(&order, step.indexer))
        .flatten();
    let streak = match (next_season, fallback, unmatched) {
        (None, None, true) => monitor.miss_streak.saturating_add(1),
        (_, _, true) => monitor.miss_streak,
        (_, _, false) => 0,
    };
    let exhausted = unmatched
        && next_season.is_none()
        && fallback.is_none()
        && (result.is_ok() || streak >= PERSISTENT_FAILURE_CYCLES);
    let (cursor, season, delay) = match (next_season, fallback) {
        (Some(season), _) => (Some(step.indexer), Some(season), NEXT_STEP_DELAY),
        (None, Some(next)) => (Some(next), None, NEXT_STEP_DELAY),
        (None, None) => (None, None, cycle_delay(monitor.interval_seconds, streak)),
    };
    let updated = sqlx::query("UPDATE request_search_monitors SET indexer_id=$3,season_cursor=$4,last_search_at=now(),last_error=$5,miss_streak=$7,next_search_at=now()+make_interval(secs=>$6),updated_at=now() WHERE request_id=$1 AND generation=$2 AND enabled")
        .bind(request_id).bind(monitor.generation).bind(cursor).bind(season).bind(reason).bind(delay.as_secs_f64()).bind(streak).execute(&state.db).await?.rows_affected();
    if updated == 1
        && exhausted
        && !super::upgrade::close_unmatched(state, request_id)
            .await
            .map_err(|error| anyhow::anyhow!(error.1))?
        && let Err(error) =
            super::names::schedule(&mut *state.db.acquire().await?, request_id).await
    {
        tracing::warn!(error_code = "ai_search_review_unavailable", cause = %error, "Search review not scheduled");
    }
    Ok((updated == 1).then_some(delay))
}

pub(crate) async fn search_now(
    connection: &mut sqlx::PgConnection,
    request: Uuid,
) -> Result<bool, sqlx::Error> {
    Ok(sqlx::query("UPDATE request_search_monitors SET next_search_at=clock_timestamp(),miss_streak=0,active_search_id=NULL,indexer_id=NULL,season_cursor=NULL WHERE request_id=$1 AND enabled")
        .bind(request)
        .execute(connection)
        .await?
        .rows_affected()
        > 0)
}

const AUTOMATIC_INTERVAL_SECONDS: i32 = 3600;
const NO_LIBRARY_FOLDER: &str = "library_folder_unavailable";

pub(crate) async fn automate(
    connection: &mut sqlx::PgConnection,
    request: Uuid,
) -> ApiResult<bool> {
    let authority: Option<Uuid> = sqlx::query_scalar("SELECT p.id FROM requests r JOIN profiles p ON p.id=r.profile_id OR NOT r.protected JOIN accounts a ON a.id=p.account_id WHERE r.id=$1 AND r.status='monitoring' AND a.admin AND a.adult AND NOT EXISTS(SELECT 1 FROM request_search_monitors m WHERE m.request_id=r.id AND m.enabled AND m.automatic_library_id IS NOT NULL) ORDER BY p.id=r.profile_id DESC,a.created_at,p.id LIMIT 1")
        .bind(request)
        .fetch_optional(&mut *connection)
        .await?;
    let Some(profile) = authority else {
        return Ok(false);
    };
    if priority::current(&priority::ordered(connection).await?, None).is_none() {
        return Ok(false);
    }
    let now: DateTime<Utc> = sqlx::query_scalar("SELECT clock_timestamp()")
        .fetch_one(&mut *connection)
        .await?;
    let schedule = Schedule {
        enabled: true,
        interval_seconds: AUTOMATIC_INTERVAL_SECONDS,
        next_search_at: now,
        automatic: true,
        language: None,
        format: ReleaseFormat::default(),
    };
    match store(connection, request, profile, schedule).await {
        Ok(()) => Ok(true),
        Err(ApiError(_, NO_LIBRARY_FOLDER)) => {
            crate::requests::record_change(
                connection,
                request,
                "monitoring",
                Some(NO_LIBRARY_FOLDER),
            )
            .await?;
            Ok(false)
        }
        Err(ApiError(
            _,
            "import_library_mismatch" | "import_library_unavailable" | "unavailable",
        )) => Ok(false),
        Err(error) => Err(error),
    }
}

pub(crate) async fn automate_unmonitored(state: &AppState) -> ApiResult<()> {
    let pending: Vec<Uuid> = sqlx::query_scalar("SELECT r.id FROM requests r WHERE r.status='monitoring' AND NOT EXISTS(SELECT 1 FROM request_search_monitors m WHERE m.request_id=r.id) ORDER BY r.created_at,r.id LIMIT 50")
        .fetch_all(&state.db)
        .await?;
    for request in pending {
        let mut tx = state.db.begin().await?;
        let ready: bool = sqlx::query_scalar(
            "SELECT EXISTS(SELECT 1 FROM requests WHERE id=$1 AND status='monitoring' FOR UPDATE)",
        )
        .bind(request)
        .fetch_one(&mut *tx)
        .await?;
        if ready {
            automate(&mut tx, request).await?;
            tx.commit().await?;
        }
    }
    Ok(())
}

async fn pause_unauthorized(state: &AppState, request: Uuid, generation: Uuid) -> ApiResult<()> {
    let mut tx = state.db.begin().await?;
    let status: String = sqlx::query_scalar("SELECT status FROM requests WHERE id=$1 FOR UPDATE")
        .bind(request)
        .fetch_one(&mut *tx)
        .await?;
    let changed=sqlx::query("UPDATE request_search_monitors SET enabled=false,generation=$3,last_error='monitor_authorization_required',updated_at=now() WHERE request_id=$1 AND generation=$2 AND enabled").bind(request).bind(generation).bind(Uuid::new_v4()).execute(&mut *tx).await?.rows_affected();
    if changed == 1 {
        let cancelled =
            super::automatic::cancel_pending(&mut tx, request, "monitor_authorization_required")
                .await?;
        if status == "selected" && cancelled {
            crate::requests::record_change(
                &mut tx,
                request,
                "monitoring",
                Some("monitor_authorization_required"),
            )
            .await?;
        }
    }
    tx.commit().await?;
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn searches_slow_down_by_half_the_interval_per_miss_and_stay_bounded() {
        assert_eq!(cycle_delay(21_600, 0), Duration::from_secs(21_600));
        assert_eq!(cycle_delay(21_600, 1), Duration::from_secs(32_400));
        assert_eq!(cycle_delay(21_600, 4), Duration::from_secs(64_800));
        assert_eq!(cycle_delay(21_600, 1_000), Duration::from_secs(604_800));
        assert_eq!(cycle_delay(900_000, 3), Duration::from_secs(900_000));
    }
}
