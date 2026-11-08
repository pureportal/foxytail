use super::{ReleaseSearchInput, models::ReleasePolicy, search};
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
#[serde(deny_unknown_fields)]
pub struct SearchMonitorInput {
    pub generation: Option<Uuid>,
    pub indexer_id: Uuid,
    pub policy: ReleasePolicy,
    pub enabled: bool,
    pub interval_seconds: u32,
    pub next_search_at: Option<DateTime<Utc>>,
    pub automatic: Option<super::SelectRelease>,
    #[serde(default)]
    pub decision_profile_id: Option<Uuid>,
}

#[derive(Deserialize, Serialize, utoipa::ToSchema)]
pub struct SearchMonitor {
    pub generation: Uuid,
    pub request_id: Uuid,
    pub indexer_id: Uuid,
    pub policy: ReleasePolicy,
    pub enabled: bool,
    pub interval_seconds: i32,
    pub next_search_at: DateTime<Utc>,
    pub last_search_at: Option<DateTime<Utc>>,
    pub last_error: Option<String>,
    pub automatic: Option<super::SelectRelease>,
    #[serde(default)]
    pub decision_profile_id: Option<Uuid>,
}

async fn read(connection: &mut sqlx::PgConnection, id: Uuid) -> ApiResult<Option<SearchMonitor>> {
    let value: Option<Value> = sqlx::query_scalar("SELECT jsonb_build_object('generation',generation,'request_id',request_id,'indexer_id',indexer_id,'policy',policy,'enabled',enabled,'interval_seconds',interval_seconds,'next_search_at',next_search_at,'last_search_at',last_search_at,'last_error',last_error,'automatic',CASE WHEN automatic_downloader_id IS NOT NULL THEN jsonb_build_object('downloader_id',automatic_downloader_id,'library_id',automatic_library_id,'folder_id',automatic_folder_id,'category',automatic_category) END,'decision_profile_id',decision_profile_id) FROM request_search_monitors WHERE request_id=$1").bind(id).fetch_optional(connection).await?;
    crate::api::response::<Option<SearchMonitor>>(json!(value)).map(|Json(value)| value)
}

#[utoipa::path(get, path = "/api/v1/requests/{id}/search-monitor", operation_id = "request_search_monitor", tag = "acquisition", params(("id" = Uuid, Path)), responses((status = 200, body = Option<SearchMonitor>), (status = "default", body = crate::api::models::Error)), security(("bearer" = []), ("cookie" = [])))]
pub async fn inspect(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(id): Path<Uuid>,
) -> ApiResult<Json<Option<SearchMonitor>>> {
    auth::authenticate(&state, &headers)
        .await?
        .require_admin()?;
    let visible: bool = sqlx::query_scalar("SELECT NOT protected FROM requests WHERE id=$1")
        .bind(id)
        .fetch_one(&state.db)
        .await?;
    if !visible {
        return Err(ApiError(StatusCode::NOT_FOUND, "unavailable"));
    }
    Ok(Json(read(&mut *state.db.acquire().await?, id).await?))
}

#[utoipa::path(put, path = "/api/v1/requests/{id}/search-monitor", operation_id = "request_search_monitor_update", tag = "acquisition", params(("id" = Uuid, Path)), request_body = SearchMonitorInput, responses((status = 200,body=SearchMonitor), (status = "default", body = crate::api::models::Error)), security(("bearer" = []), ("cookie" = [], "csrf" = [])))]
pub async fn update(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(id): Path<Uuid>,
    Json(input): Json<SearchMonitorInput>,
) -> ApiResult<Json<SearchMonitor>> {
    let identity = auth::authenticate(&state, &headers).await?;
    identity.require_admin()?;
    if !(300..=86400).contains(&input.interval_seconds) || input.policy.validate().is_err() {
        return Err(ApiError(StatusCode::BAD_REQUEST, "invalid_search_monitor"));
    }
    let language_override = input.decision_profile_id.and(input.policy.language.clone());
    let indexer = if input.enabled {
        get(&state, input.indexer_id).await?
    } else {
        sqlx::query_as(
            "SELECT id,kind,base_url,encrypted_secret,options FROM integrations WHERE id=$1",
        )
        .bind(input.indexer_id)
        .fetch_one(&state.db)
        .await?
    };
    if indexer.kind != "newznab" {
        return Err(ApiError(StatusCode::BAD_REQUEST, "indexer_required"));
    }
    let mut tx = state.db.begin().await?;
    let (status, protected, kind): (String, bool, String) =
        sqlx::query_as("SELECT status,protected,kind FROM requests WHERE id=$1 FOR UPDATE")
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
    if protected {
        return Err(ApiError(StatusCode::NOT_FOUND, "unavailable"));
    }
    if input.enabled && status != "monitoring" {
        return Err(ApiError(StatusCode::CONFLICT, "request_not_ready"));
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
    if let Some(target) = &input.automatic {
        crate::integrations::submissions::validate_category(&target.category)?;
        if input.enabled {
            super::automatic::authority::configuration(&mut tx, target, &kind).await?;
        }
    }
    let policy = match input.decision_profile_id {
        Some(profile) => {
            crate::decisions::effective_for_monitor(
                &mut tx,
                profile,
                language_override.as_deref(),
                input.automatic.as_ref().map(|target| target.library_id),
            )
            .await?
        }
        None => input.policy,
    };
    sqlx::query("INSERT INTO request_search_monitors(request_id,generation,profile_id,indexer_id,policy,enabled,interval_seconds,next_search_at,automatic_downloader_id,automatic_library_id,automatic_category,decision_profile_id,language_override,automatic_folder_id) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14) ON CONFLICT(request_id) DO UPDATE SET generation=excluded.generation,profile_id=excluded.profile_id,indexer_id=excluded.indexer_id,policy=excluded.policy,enabled=excluded.enabled,interval_seconds=excluded.interval_seconds,next_search_at=excluded.next_search_at,automatic_downloader_id=excluded.automatic_downloader_id,automatic_library_id=excluded.automatic_library_id,automatic_folder_id=excluded.automatic_folder_id,automatic_category=excluded.automatic_category,decision_profile_id=excluded.decision_profile_id,language_override=excluded.language_override,season_cursor=NULL,last_error=NULL,active_search_id=NULL,updated_at=now()")
        .bind(id).bind(Uuid::new_v4()).bind(identity.profile_id).bind(indexer.id).bind(json!(policy)).bind(input.enabled).bind(input.interval_seconds as i32).bind(next)
        .bind(input.automatic.as_ref().map(|target|target.downloader_id)).bind(input.automatic.as_ref().map(|target|target.library_id)).bind(input.automatic.as_ref().map(|target|target.category.as_str())).bind(input.decision_profile_id).bind(&language_override).bind(input.automatic.as_ref().and_then(|target|target.folder_id)).execute(&mut *tx).await?;
    let cancelled =
        super::automatic::cancel_pending(&mut tx, id, "automatic_acquisition_reconfigured").await?;
    if status == "selected" && cancelled {
        crate::requests::record_change(
            &mut tx,
            id,
            "monitoring",
            Some("automatic_acquisition_reconfigured"),
        )
        .await?;
    }
    let job = jobs::enqueue_in(
        &mut tx,
        "release_search",
        json!({"request_id":id}),
        format!("release_search:{id}"),
    )
    .await?;
    sqlx::query("UPDATE jobs SET available_at=$2 WHERE id=$1 AND state='queued'")
        .bind(job)
        .bind(next)
        .execute(&mut *tx)
        .await?;
    let saved = read(&mut tx, id)
        .await?
        .ok_or(ApiError(StatusCode::CONFLICT, "search_monitor_changed"))?;
    tx.commit().await?;
    Ok(Json(saved))
}

#[derive(sqlx::FromRow)]
struct Pending {
    generation: Uuid,
    indexer_id: Uuid,
    policy: Value,
    interval_seconds: i32,
    next_search_at: DateTime<Utc>,
    indexer_enabled: bool,
    authorized: bool,
    database_time: DateTime<Utc>,
    active_search_id: Option<Uuid>,
    season_cursor: Option<i32>,
    scope: Value,
    kind: String,
}

const NEXT_SEASON_DELAY: Duration = Duration::from_secs(5);

async fn next_season_focus(
    state: &AppState,
    request: Uuid,
    pending: &Pending,
    outcome: Option<&'static str>,
) -> ApiResult<Option<i32>> {
    let whole_series =
        matches!(pending.kind.as_str(), "series" | "anime") && pending.scope["type"] == "title";
    let continues = matches!(outcome, None | Some("automatic_identity_review"));
    if !whole_series || !continues {
        return Ok(None);
    }
    let mut connection = state.db.acquire().await?;
    let busy: bool = sqlx::query_scalar("SELECT EXISTS(SELECT 1 FROM automatic_acquisitions WHERE request_id=$1 AND state IN ('queued','staged')) OR EXISTS(SELECT 1 FROM acquisitions WHERE request_id=$1 AND status IN ('pending_submission','submitting','submission_unknown','retry_unknown','submitted','queued','paused','downloading','post_processing','validating','importing'))")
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
    let indexer = get(state, pending.indexer_id).await?;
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
                .find(|season| pending.season_cursor.is_none_or(|cursor| *season > cursor))
        })
        .flatten())
}

pub(crate) async fn run(state: &AppState, request_id: Uuid) -> anyhow::Result<Option<Duration>> {
    let monitor: Option<Pending> = sqlx::query_as("SELECT m.generation,m.indexer_id,m.policy,m.interval_seconds,m.next_search_at,m.active_search_id,m.season_cursor,r.scope,r.kind,i.enabled indexer_enabled,(a.adult AND a.admin) authorized,clock_timestamp() database_time FROM request_search_monitors m JOIN requests r ON r.id=m.request_id JOIN integrations i ON i.id=m.indexer_id JOIN profiles p ON p.id=m.profile_id JOIN accounts a ON a.id=p.account_id WHERE m.request_id=$1 AND m.enabled AND r.status='monitoring' AND NOT r.protected").bind(request_id).fetch_optional(&state.db).await?;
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
    if !monitor.indexer_enabled {
        sqlx::query("UPDATE request_search_monitors SET last_error='indexer_disabled',next_search_at=now()+make_interval(secs=>$3) WHERE request_id=$1 AND generation=$2").bind(request_id).bind(monitor.generation).bind(monitor.interval_seconds as f64).execute(&state.db).await?;
        return Ok(Some(Duration::from_secs(monitor.interval_seconds as u64)));
    }
    let result = if let Some(search_id) = monitor.active_search_id {
        search::resume(state, monitor.generation, request_id, search_id).await
    } else {
        search::perform(
            state,
            monitor.generation,
            request_id,
            ReleaseSearchInput {
                indexer_id: monitor.indexer_id,
                policy: serde_json::from_value(monitor.policy.clone())?,
            },
            monitor.season_cursor.map(|season| season as u32),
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
        let authorized:Option<bool>=sqlx::query_scalar("SELECT a.adult AND a.admin FROM request_search_monitors m JOIN profiles p ON p.id=m.profile_id JOIN accounts a ON a.id=p.account_id WHERE m.request_id=$1 AND m.generation=$2 AND m.enabled").bind(request_id).bind(monitor.generation).fetch_optional(&state.db).await?;
        if authorized == Some(false) {
            pause_unauthorized(state, request_id, monitor.generation)
                .await
                .map_err(|error| anyhow::anyhow!(error.1))?;
            return Ok(None);
        }
    }
    let paused: bool = sqlx::query_scalar("SELECT status IN ('selected','submitted','downloading','validating','importing','available') AND NOT protected FROM requests WHERE id=$1")
        .bind(request_id).fetch_optional(&state.db).await?.unwrap_or(false);
    if paused {
        return Ok(None);
    }
    let permanent = result.as_ref().err().is_some_and(|error| {
        matches!(
            error.1,
            "request_not_ready"
                | "request_changed"
                | "unavailable"
                | "indexer_search_unsupported"
                | "indexer_category_unsupported"
                | "invalid_query"
                | "invalid_release_policy"
        )
    });
    let failed = result.is_err();
    let error = match result {
        Ok(reason) => reason,
        Err(error) => Some(error.1),
    };
    let enabled = !permanent;
    let next_season = if failed {
        None
    } else {
        next_season_focus(state, request_id, &monitor, error)
            .await
            .map_err(|error| anyhow::anyhow!(error.1))?
    };
    let delay = if next_season.is_some() {
        NEXT_SEASON_DELAY
    } else {
        Duration::from_secs(monitor.interval_seconds as u64)
    };
    let updated = sqlx::query("UPDATE request_search_monitors SET enabled=$3,last_search_at=now(),last_error=$4,next_search_at=now()+make_interval(secs=>$5),season_cursor=$6,updated_at=now() WHERE request_id=$1 AND generation=$2 AND enabled")
        .bind(request_id).bind(monitor.generation).bind(enabled).bind(error).bind(delay.as_secs_f64()).bind(next_season).execute(&state.db).await?.rows_affected();
    Ok((enabled && updated == 1).then_some(delay))
}

pub(crate) async fn search_now(
    connection: &mut sqlx::PgConnection,
    request: Uuid,
) -> Result<(), sqlx::Error> {
    sqlx::query("UPDATE request_search_monitors SET next_search_at=clock_timestamp(),active_search_id=NULL WHERE request_id=$1 AND enabled")
        .bind(request)
        .execute(connection)
        .await?;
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
