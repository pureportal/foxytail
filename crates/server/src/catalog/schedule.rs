use crate::{
    AppState, auth,
    catalog::ACCESS,
    error::{ApiError, ApiResult},
};
use axum::{
    Json,
    extract::{Path, State},
    http::{HeaderMap, StatusCode},
};
use chrono::{DateTime, Utc};
use serde::{Deserialize, Serialize};
use sqlx::FromRow;
use std::time::Duration;
use uuid::Uuid;

#[derive(Serialize, Deserialize, FromRow, utoipa::ToSchema)]
#[schema(rename_all = "camelCase")]
pub struct ScanSchedule {
    pub interval_seconds: i32,
    pub next_scan_at: DateTime<Utc>,
    pub revision: i64,
}

#[derive(Deserialize, utoipa::ToSchema)]
#[schema(rename_all = "camelCase")]
#[serde(deny_unknown_fields)]
pub struct ScanScheduleInput {
    pub interval_seconds: u32,
    pub revision: i64,
}

const COLUMNS: &str =
    "scan_interval_seconds AS interval_seconds,next_scan_at,scan_schedule_revision AS revision";

#[utoipa::path(
    get,
    path = "/libraries/{id}/scan-schedule",
    operation_id = "get_scan_schedule",
    tag = "libraries",
    summary = "Get a library's scan schedule",
    description = "Returns how often the server scans a library on its own.",
    params(("id"=Uuid,Path)),
    responses((status = 200, description = "OK", body = ScanSchedule)),
    extensions(("x-pureportal" = json!({"mcp": "catalog", "area": "server", "synonyms": ["automatic scan", "scan interval"]})))
)]
pub async fn inspect(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(id): Path<Uuid>,
) -> ApiResult<Json<ScanSchedule>> {
    let identity = auth::authenticate(&state, &headers).await?;
    identity.require_admin()?;
    let sql = format!("SELECT {COLUMNS} FROM libraries l WHERE {ACCESS} AND l.id=$4");
    let schedule = sqlx::query_as(sqlx::AssertSqlSafe(sql))
        .bind(identity.age_limit)
        .bind(identity.profile_id)
        .bind(identity.unlocked)
        .bind(id)
        .fetch_optional(&state.db)
        .await?
        .ok_or(ApiError(StatusCode::NOT_FOUND, "unavailable"))?;
    Ok(Json(schedule))
}

#[utoipa::path(
    put,
    path = "/libraries/{id}/scan-schedule",
    operation_id = "update_scan_schedule",
    tag = "libraries",
    summary = "Change a library's scan schedule",
    description = "Sets how often the server scans a library on its own. Administrators with approved settings access only.",
    params(("id"=Uuid,Path)),
    request_body=ScanScheduleInput,
    responses((status = 200, description = "OK", body = ScanSchedule)),
    extensions(("x-pureportal" = json!({"mcp": "excluded", "area": "server", "reason": "Server settings take the administrator's PIN or password"})))
)]
pub async fn update(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(id): Path<Uuid>,
    Json(input): Json<ScanScheduleInput>,
) -> ApiResult<Json<ScanSchedule>> {
    let identity = auth::authenticate(&state, &headers).await?;
    identity.require_settings()?;
    if !(300..=2592000).contains(&input.interval_seconds) || input.interval_seconds % 60 != 0 {
        return Err(ApiError(StatusCode::BAD_REQUEST, "invalid_scan_schedule"));
    }
    let mut tx = state.db.begin().await?;
    let identity =
        auth::session_identity(&mut tx, identity.session_id, identity.profile_id).await?;
    identity.require_settings()?;
    let sql = format!("SELECT {COLUMNS} FROM libraries l WHERE {ACCESS} AND l.id=$4 FOR UPDATE");
    let previous: ScanSchedule = sqlx::query_as(sqlx::AssertSqlSafe(sql))
        .bind(identity.age_limit)
        .bind(identity.profile_id)
        .bind(identity.unlocked)
        .bind(id)
        .fetch_optional(&mut *tx)
        .await?
        .ok_or(ApiError(StatusCode::NOT_FOUND, "unavailable"))?;
    if previous.revision != input.revision {
        return Err(ApiError(StatusCode::CONFLICT, "scan_schedule_changed"));
    }
    let sql = format!(
        "UPDATE libraries SET scan_interval_seconds=$2,next_scan_at=now()+make_interval(secs=>$2),scan_schedule_revision=scan_schedule_revision+1 WHERE id=$1 RETURNING {COLUMNS}"
    );
    let schedule = sqlx::query_as(sqlx::AssertSqlSafe(sql))
        .bind(id)
        .bind(input.interval_seconds as i32)
        .fetch_one(&mut *tx)
        .await?;
    sqlx::query("UPDATE libraries SET scan_interval_seconds=$2,next_scan_at=now()+make_interval(secs=>$2),scan_schedule_revision=scan_schedule_revision+1 WHERE parent_id=$1")
        .bind(id)
        .bind(input.interval_seconds as i32)
        .execute(&mut *tx)
        .await?;
    tx.commit().await?;
    Ok(Json(schedule))
}

pub async fn enqueue_due(state: &AppState) -> anyhow::Result<usize> {
    let mut tx = state.db.begin().await?;
    let due: Vec<(Uuid,i32)> = sqlx::query_as("SELECT l.id,l.scan_interval_seconds FROM libraries l WHERE l.next_scan_at<=now() AND NOT EXISTS(SELECT 1 FROM jobs j WHERE j.idempotency_key='scan:' || l.id::text AND j.state IN ('queued','running')) ORDER BY l.next_scan_at,l.id FOR UPDATE OF l SKIP LOCKED LIMIT 100")
        .fetch_all(&mut *tx).await?;
    let mut count = 0;
    for (id, interval) in due {
        let queued:Option<Uuid> = sqlx::query_scalar("INSERT INTO jobs(id,kind,payload,idempotency_key) VALUES($1,'scan',jsonb_build_object('library_id',$2::uuid),'scan:' || $2::text) ON CONFLICT(idempotency_key) DO UPDATE SET state='queued',attempts=0,available_at=now(),error_code=NULL,lease_owner=NULL,lease_until=NULL,reschedule_requested=false WHERE jobs.state IN ('done','failed') RETURNING id")
            .bind(Uuid::new_v4()).bind(id).fetch_optional(&mut *tx).await?;
        if queued.is_some() {
            sqlx::query(
                "UPDATE libraries SET next_scan_at=now()+make_interval(secs=>$2::integer) WHERE id=$1",
            )
            .bind(id)
            .bind(interval)
            .execute(&mut *tx)
            .await?;
            count += 1;
        }
    }
    tx.commit().await?;
    Ok(count)
}

pub(crate) async fn run(state: &AppState) -> anyhow::Result<()> {
    let mut timer = tokio::time::interval(Duration::from_secs(5));
    timer.set_missed_tick_behavior(tokio::time::MissedTickBehavior::Delay);
    loop {
        timer.tick().await;
        if enqueue_due(state).await.is_err() {
            tracing::warn!(
                error_code = "scan_schedule_unavailable",
                "Library scan scheduling failed"
            );
        }
    }
}
