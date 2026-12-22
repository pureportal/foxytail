use super::{
    GIB, Settings, finish,
    layout::Layout,
    plan::{self, Limits, Strategy},
    wake,
};
use crate::{
    AppState,
    auth::{self, Identity},
    catalog::ACCESS,
    error::{ApiError, ApiResult},
};
use axum::{
    Json,
    extract::State,
    http::{HeaderMap, StatusCode},
};
use chrono::{DateTime, Utc};
use serde::{Deserialize, Serialize};
use std::{collections::HashSet, path::Path};
use uuid::Uuid;

#[derive(Serialize, Deserialize, utoipa::ToSchema)]
#[schema(rename_all = "camelCase")]
#[serde(deny_unknown_fields)]
pub struct BalanceSettings {
    pub enabled: bool,
    pub strategy: Strategy,
    pub tolerance_percent: u16,
    pub tolerance_gib: u32,
    #[schema(max_items = 7)]
    pub days: Vec<u8>,
    pub start_minute: u16,
    pub duration_minutes: u16,
    #[schema(max_length = 64)]
    pub timezone: String,
    pub run_limit_gib: Option<u32>,
    pub revision: i64,
}

impl From<&Settings> for BalanceSettings {
    fn from(settings: &Settings) -> Self {
        Self {
            enabled: settings.enabled,
            strategy: settings.strategy(),
            tolerance_percent: settings.tolerance_percent.max(0) as u16,
            tolerance_gib: settings.tolerance_gib.max(0) as u32,
            days: settings.days.iter().map(|day| *day as u8).collect(),
            start_minute: settings.start_minute.max(0) as u16,
            duration_minutes: settings.duration_minutes.max(0) as u16,
            timezone: settings.timezone.clone(),
            run_limit_gib: settings.run_limit_gib.map(|limit| limit.max(0) as u32),
            revision: settings.revision,
        }
    }
}

#[derive(Serialize, Deserialize, utoipa::ToSchema)]
#[serde(rename_all = "snake_case")]
pub enum RunOutcome {
    Balanced,
    WindowEnded,
    LimitReached,
    Stopped,
    Failed,
}

#[derive(Serialize, utoipa::ToSchema)]
#[schema(rename_all = "camelCase")]
pub struct BalanceRun {
    pub started_at: DateTime<Utc>,
    pub until: Option<DateTime<Utc>>,
    pub finished_at: Option<DateTime<Utc>>,
    pub outcome: Option<RunOutcome>,
    pub moved_bytes: u64,
    pub moves: u32,
}

#[derive(Serialize, Deserialize, utoipa::ToSchema)]
#[serde(rename_all = "snake_case")]
pub enum MoveState {
    Copying,
    Publishing,
    Cleanup,
    Done,
    Failed,
    Cancelled,
}

#[derive(Serialize, utoipa::ToSchema)]
#[schema(rename_all = "camelCase")]
pub struct BalanceMove {
    pub id: Uuid,
    pub library_id: Uuid,
    pub name: String,
    pub source: String,
    pub destination: String,
    pub bytes: u64,
    pub progress: f64,
    pub state: MoveState,
    pub error_code: Option<String>,
    pub created_at: DateTime<Utc>,
    pub updated_at: DateTime<Utc>,
}

#[derive(Serialize, utoipa::ToSchema)]
#[schema(rename_all = "camelCase")]
pub struct BalanceFolder {
    pub id: Uuid,
    pub library_id: Uuid,
    pub library_name: String,
    pub kind: String,
    pub path: String,
    pub balanced: bool,
}

#[derive(Serialize, utoipa::ToSchema)]
#[schema(rename_all = "camelCase")]
pub struct BalanceDisk {
    pub mount: String,
    pub total_bytes: u64,
    pub free_bytes: u64,
    pub target_used: Option<f64>,
    pub folders: Vec<BalanceFolder>,
}

#[derive(Serialize, utoipa::ToSchema)]
#[schema(rename_all = "camelCase")]
pub struct StorageBalance {
    pub settings: BalanceSettings,
    pub next_run_at: Option<DateTime<Utc>>,
    pub run: Option<BalanceRun>,
    pub disks: Vec<BalanceDisk>,
    pub moves: Vec<BalanceMove>,
}

#[derive(Serialize, utoipa::ToSchema)]
#[schema(rename_all = "camelCase")]
pub struct PlannedMove {
    pub library_id: Uuid,
    pub name: String,
    pub bytes: u64,
    pub source: String,
    pub destination: String,
}

#[derive(Serialize, utoipa::ToSchema)]
#[schema(rename_all = "camelCase")]
pub struct BalancePlan {
    pub moves: Vec<PlannedMove>,
    pub count: u32,
    pub bytes: u64,
}

#[derive(sqlx::FromRow)]
struct MoveRow {
    id: Uuid,
    library_id: Uuid,
    name: String,
    source: String,
    destination: String,
    bytes: i64,
    processed_bytes: i64,
    state: String,
    error_code: Option<String>,
    created_at: DateTime<Utc>,
    updated_at: DateTime<Utc>,
}

async fn administrator(state: &AppState, headers: &HeaderMap) -> ApiResult<Identity> {
    let identity = auth::authenticate(state, headers).await?;
    identity.require_admin()?;
    Ok(identity)
}

async fn visible_libraries(state: &AppState, identity: &Identity) -> ApiResult<HashSet<Uuid>> {
    let sql = format!("SELECT l.id FROM libraries l WHERE {ACCESS}");
    Ok(sqlx::query_scalar(sqlx::AssertSqlSafe(sql))
        .bind(identity.age_limit)
        .bind(identity.profile_id)
        .bind(identity.unlocked)
        .fetch_all(&state.db)
        .await?
        .into_iter()
        .collect())
}

fn storage_unavailable(_: anyhow::Error) -> ApiError {
    ApiError(StatusCode::SERVICE_UNAVAILABLE, "storage_unavailable")
}

fn parent(path: &str) -> String {
    Path::new(path)
        .parent()
        .and_then(Path::to_str)
        .unwrap_or(path)
        .to_owned()
}

#[utoipa::path(
    get,
    path = "/settings/storage-balance",
    operation_id = "get_storage_balance",
    tag = "storage",
    summary = "Get storage balancing",
    description = "Shows how media is spread over the server's disks and whether balancing runs.",
    responses((status = 200, description = "OK", body = StorageBalance)),
    extensions(("x-pureportal" = json!({"mcp": "catalog", "area": "server", "synonyms": ["disks", "spread", "free space"]})))
)]
pub async fn inspect(
    State(state): State<AppState>,
    headers: HeaderMap,
) -> ApiResult<Json<StorageBalance>> {
    let identity = administrator(&state, &headers).await?;
    let visible = visible_libraries(&state, &identity).await?;
    let settings = Settings::load(&state.db).await?;
    let layout = Layout::load(&state).await.map_err(storage_unavailable)?;
    let targets = plan::targets(&layout.planner_disks(), &layout.pools, settings.strategy());
    let mut disks = Vec::new();
    for (index, volume) in layout.disks.iter().enumerate() {
        let folders: Vec<BalanceFolder> = layout
            .folders
            .iter()
            .filter(|folder| folder.disk == index && visible.contains(&folder.library_id))
            .map(|folder| BalanceFolder {
                id: folder.id,
                library_id: folder.library_id,
                library_name: folder.library_name.clone(),
                kind: folder.kind.clone(),
                path: folder.path.clone(),
                balanced: folder.balanced,
            })
            .collect();
        if folders.is_empty() {
            continue;
        }
        disks.push(BalanceDisk {
            mount: volume.mount.to_string_lossy().into_owned(),
            total_bytes: volume.usage.total,
            free_bytes: volume.usage.available,
            target_used: targets[index],
            folders,
        });
    }
    let rows: Vec<MoveRow> = sqlx::query_as("SELECT id,library_id,name,source,destination,bytes,processed_bytes,state,error_code,created_at,updated_at FROM storage_moves ORDER BY created_at DESC,id LIMIT 100")
        .fetch_all(&state.db)
        .await?;
    let moves = rows
        .into_iter()
        .filter(|row| visible.contains(&row.library_id))
        .take(20)
        .map(|row| BalanceMove {
            progress: if row.bytes > 0 {
                (row.processed_bytes as f64 / (2.0 * row.bytes as f64)).clamp(0.0, 1.0)
            } else {
                0.0
            },
            state: serde_json::from_value(serde_json::Value::String(row.state))
                .unwrap_or(MoveState::Failed),
            id: row.id,
            library_id: row.library_id,
            source: parent(&row.source),
            destination: parent(&row.destination),
            name: row.name,
            bytes: row.bytes.max(0) as u64,
            error_code: row.error_code,
            created_at: row.created_at,
            updated_at: row.updated_at,
        })
        .collect();
    Ok(Json(StorageBalance {
        run: settings.run_started_at.map(|started_at| BalanceRun {
            started_at,
            until: settings.run_until,
            finished_at: settings.run_finished_at,
            outcome: settings.run_outcome.clone().and_then(|outcome| {
                serde_json::from_value(serde_json::Value::String(outcome)).ok()
            }),
            moved_bytes: settings.run_moved_bytes.max(0) as u64,
            moves: settings.run_moves.max(0) as u32,
        }),
        next_run_at: settings.next_run_at.filter(|_| settings.enabled),
        settings: BalanceSettings::from(&settings),
        disks,
        moves,
    }))
}

#[utoipa::path(
    get,
    path = "/storage-balance-runs/plan",
    operation_id = "preview_storage_balance",
    tag = "storage",
    summary = "Preview storage balancing",
    description = "Lists the moves a balancing run would make, without moving anything.",
    responses((status = 200, description = "OK", body = BalancePlan)),
    extensions(("x-pureportal" = json!({"mcp": "catalog", "area": "server"})))
)]
pub async fn preview(
    State(state): State<AppState>,
    headers: HeaderMap,
) -> ApiResult<Json<BalancePlan>> {
    let identity = administrator(&state, &headers).await?;
    let visible = visible_libraries(&state, &identity).await?;
    let settings = Settings::load(&state.db).await?;
    let layout = Layout::load(&state)
        .await
        .map_err(storage_unavailable)?
        .with_units(&state, None)
        .await
        .map_err(storage_unavailable)?;
    let planned = layout.plan(
        settings.goal(),
        Limits {
            bytes: settings
                .run_limit_gib
                .map_or(u64::MAX, |limit| limit.max(0) as u64 * GIB),
            moves: 1000,
        },
    );
    let moves: Vec<PlannedMove> = planned
        .iter()
        .filter_map(|entry| {
            let unit = &layout.units[entry.unit];
            let source = layout.folder(unit.folder);
            visible.contains(&source.library_id).then(|| PlannedMove {
                library_id: source.library_id,
                name: unit.name.clone(),
                bytes: unit.bytes,
                source: source.path.clone(),
                destination: layout.folder(entry.destination).path.clone(),
            })
        })
        .collect();
    Ok(Json(BalancePlan {
        count: moves.len() as u32,
        bytes: moves.iter().map(|entry| entry.bytes).sum(),
        moves: moves.into_iter().take(25).collect(),
    }))
}

fn valid(input: &BalanceSettings) -> bool {
    let mut days = input.days.clone();
    days.sort_unstable();
    days.dedup();
    (1..=50).contains(&input.tolerance_percent)
        && (1..=100_000).contains(&input.tolerance_gib)
        && !input.days.is_empty()
        && days.len() == input.days.len()
        && days.iter().all(|day| (1..=7).contains(day))
        && input.start_minute < 1440
        && (15..=1440).contains(&input.duration_minutes)
        && !input.timezone.is_empty()
        && input.timezone.len() <= 64
        && input
            .run_limit_gib
            .is_none_or(|limit| (1..=1_000_000).contains(&limit))
}

#[utoipa::path(
    put,
    path = "/settings/storage-balance",
    operation_id = "update_storage_balance",
    tag = "storage",
    summary = "Change storage balancing",
    description = "Sets how media is spread over the server's disks. Administrators with approved settings access only.",
    request_body = BalanceSettings,
    responses((status = 200, description = "OK", body = BalanceSettings)),
    extensions(("x-pureportal" = json!({"mcp": "excluded", "area": "server", "reason": "Server settings take the administrator's PIN or password"})))
)]
pub async fn update(
    State(state): State<AppState>,
    headers: HeaderMap,
    entitlements: pureportal_billing::Entitlements,
    Json(input): Json<BalanceSettings>,
) -> ApiResult<Json<BalanceSettings>> {
    let identity = administrator(&state, &headers).await?;
    if !valid(&input) {
        return Err(ApiError(StatusCode::BAD_REQUEST, "invalid_storage_balance"));
    }
    let known: bool =
        sqlx::query_scalar("SELECT EXISTS(SELECT 1 FROM pg_timezone_names WHERE name=$1)")
            .bind(&input.timezone)
            .fetch_one(&state.db)
            .await?;
    if !known {
        return Err(ApiError(StatusCode::BAD_REQUEST, "invalid_storage_balance"));
    }
    let mut tx = state.db.begin().await?;
    auth::session_identity(&mut tx, identity.session_id, identity.profile_id)
        .await?
        .require_settings()?;
    let previous: (bool, i64) =
        sqlx::query_as("SELECT enabled,revision FROM storage_balance WHERE id FOR UPDATE")
            .fetch_one(&mut *tx)
            .await?;
    if previous.1 != input.revision {
        return Err(ApiError(StatusCode::CONFLICT, "storage_balance_changed"));
    }
    if input.enabled && !previous.0 {
        entitlements.require(crate::billing::STORAGE_BALANCING)?;
    }
    let days: Vec<i16> = input.days.iter().map(|day| i16::from(*day)).collect();
    let settings: Settings = sqlx::query_as("UPDATE storage_balance SET enabled=$1,strategy=$2,tolerance_percent=$3,tolerance_gib=$4,days=$5,start_minute=$6,duration_minutes=$7,timezone=$8,run_limit_gib=$9,revision=revision+1,next_run_at=CASE WHEN $1 THEN storage_balance_window(now(),$8,$5,$6::integer,$7::integer) END WHERE id RETURNING enabled,strategy,tolerance_percent,tolerance_gib,days,start_minute,duration_minutes,timezone,run_limit_gib,revision,next_run_at,run_started_at,run_until,run_finished_at,run_outcome,run_moved_bytes,run_moves")
        .bind(input.enabled)
        .bind(match input.strategy {
            Strategy::Percentage => "percentage",
            Strategy::FreeSpace => "free_space",
        })
        .bind(input.tolerance_percent as i16)
        .bind(input.tolerance_gib as i32)
        .bind(&days)
        .bind(input.start_minute as i16)
        .bind(input.duration_minutes as i16)
        .bind(&input.timezone)
        .bind(input.run_limit_gib.map(|limit| limit as i32))
        .fetch_one(&mut *tx)
        .await?;
    tx.commit().await?;
    if previous.0 && !input.enabled {
        finish(&state, "stopped")
            .await
            .map_err(|_| ApiError(StatusCode::INTERNAL_SERVER_ERROR, "database_failure"))?;
    }
    Ok(Json(BalanceSettings::from(&settings)))
}

#[utoipa::path(
    post,
    path = "/storage-balance-runs/start",
    operation_id = "start_storage_balance",
    tag = "storage",
    summary = "Start storage balancing",
    description = "Starts moving media between disks as planned by `preview_storage_balance`. Administrators with approved settings access only.",
    responses((status = 200, description = "OK", body = StorageBalance)),
    extensions(("x-pureportal" = json!({"mcp": "excluded", "area": "server", "reason": "Server settings take the administrator's PIN or password"})))
)]
pub async fn start(
    State(state): State<AppState>,
    headers: HeaderMap,
    entitlements: pureportal_billing::Entitlements,
) -> ApiResult<Json<StorageBalance>> {
    auth::authenticate(&state, &headers)
        .await?
        .require_settings()?;
    entitlements.require(crate::billing::STORAGE_BALANCING)?;
    let started: Option<bool> = sqlx::query_scalar("UPDATE storage_balance SET run_started_at=now(),run_until=NULL,run_finished_at=NULL,run_outcome=NULL,run_moved_bytes=0,run_moves=0 WHERE id AND (run_started_at IS NULL OR run_finished_at IS NOT NULL) RETURNING true")
        .fetch_optional(&state.db)
        .await?;
    if started.is_none() {
        return Err(ApiError(StatusCode::CONFLICT, "storage_balance_running"));
    }
    wake(&state)
        .await
        .map_err(|_| ApiError(StatusCode::INTERNAL_SERVER_ERROR, "database_failure"))?;
    inspect(State(state), headers).await
}

#[utoipa::path(
    post,
    path = "/storage-balance-runs/stop",
    operation_id = "stop_storage_balance",
    tag = "storage",
    summary = "Stop storage balancing",
    description = "Stops a running balancing after the current file. Administrators only.",
    responses((status = 200, description = "OK", body = StorageBalance)),
    extensions(("x-pureportal" = json!({"mcp": "excluded", "area": "server", "reason": "Server settings take the administrator's PIN or password"})))
)]
pub async fn stop(
    State(state): State<AppState>,
    headers: HeaderMap,
) -> ApiResult<Json<StorageBalance>> {
    auth::authenticate(&state, &headers)
        .await?
        .require_settings()?;
    finish(&state, "stopped")
        .await
        .map_err(|_| ApiError(StatusCode::INTERNAL_SERVER_ERROR, "database_failure"))?;
    inspect(State(state), headers).await
}
