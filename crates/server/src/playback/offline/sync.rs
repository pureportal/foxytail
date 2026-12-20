use crate::{
    AppState, auth,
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
use std::collections::{HashMap, HashSet};
use uuid::Uuid;

const MAX_ENTRIES: usize = 2000;

#[derive(Deserialize, utoipa::ToSchema)]
#[schema(rename_all = "camelCase")]
pub struct OfflineCopy {
    pub item_id: Uuid,
    pub file_id: Uuid,
    #[schema(max_length = 128)]
    pub source_fingerprint: String,
}

#[derive(Serialize, Deserialize, utoipa::ToSchema)]
#[schema(rename_all = "camelCase")]
pub struct OfflineProgress {
    pub item_id: Uuid,
    pub position: f64,
    pub duration: f64,
    pub watched: bool,
    pub updated_at: DateTime<Utc>,
}

#[derive(Deserialize, utoipa::ToSchema)]
#[schema(rename_all = "camelCase")]
pub struct OfflineSyncInput {
    #[schema(max_items = 2000)]
    pub copies: Vec<OfflineCopy>,
    #[schema(max_items = 2000)]
    pub progress: Vec<OfflineProgress>,
}

#[derive(Serialize, utoipa::ToSchema)]
#[serde(rename_all = "lowercase")]
pub enum OfflineCopyStatus {
    Active,
    Changed,
    Revoked,
}

#[derive(Serialize, utoipa::ToSchema)]
#[schema(rename_all = "camelCase")]
pub struct OfflineCopyState {
    pub item_id: Uuid,
    pub status: OfflineCopyStatus,
}

#[derive(Serialize, utoipa::ToSchema)]
#[schema(rename_all = "camelCase")]
pub struct OfflineSyncResult {
    pub copies: Vec<OfflineCopyState>,
    pub progress: Vec<OfflineProgress>,
}

fn valid(progress: &OfflineProgress) -> bool {
    progress.position.is_finite()
        && progress.duration.is_finite()
        && progress.position >= 0.
        && progress.duration >= 0.
}

#[utoipa::path(
    post,
    path = "/offline-downloads/sync",
    operation_id = "sync_offline_downloads",
    tag = "offline",
    summary = "Sync offline copies",
    description = "Reports offline progress and learns which offline copies are still valid.",
    request_body = OfflineSyncInput,
    responses((status = 200, description = "OK", body = OfflineSyncResult)),
    extensions(("x-pureportal" = json!({"mcp": "excluded", "area": "playback", "reason": "Offline copies live on the user's device"})))
)]
pub async fn sync(
    State(state): State<AppState>,
    headers: HeaderMap,
    Json(input): Json<OfflineSyncInput>,
) -> ApiResult<Json<OfflineSyncResult>> {
    let identity = auth::authenticate(&state, &headers).await?;
    if input.copies.len() > MAX_ENTRIES
        || input.progress.len() > MAX_ENTRIES
        || !input.progress.iter().all(valid)
    {
        return Err(ApiError(StatusCode::BAD_REQUEST, "invalid_offline_sync"));
    }
    let requested: Vec<Uuid> = input
        .copies
        .iter()
        .map(|copy| copy.item_id)
        .chain(input.progress.iter().map(|progress| progress.item_id))
        .collect::<HashSet<_>>()
        .into_iter()
        .collect();
    let accessible: HashSet<Uuid> = sqlx::query_scalar::<_, Uuid>(sqlx::AssertSqlSafe(format!(
        "SELECT i.id FROM items i JOIN libraries l ON l.id=i.library_id WHERE i.id=ANY($4) AND NOT l.protected AND {ACCESS}"
    )))
    .bind(identity.age_limit)
    .bind(identity.profile_id)
    .bind(false)
    .bind(&requested)
    .fetch_all(&state.db)
    .await?
    .into_iter()
    .collect();
    let files: Vec<Uuid> = input.copies.iter().map(|copy| copy.file_id).collect();
    let fingerprints: HashMap<Uuid, String> = sqlx::query_as::<_, (Uuid, String)>(
        "SELECT id,fingerprint FROM media_files WHERE id=ANY($1)",
    )
    .bind(&files)
    .fetch_all(&state.db)
    .await?
    .into_iter()
    .collect();
    let copies = input
        .copies
        .iter()
        .map(|copy| OfflineCopyState {
            item_id: copy.item_id,
            status: if !accessible.contains(&copy.item_id) {
                OfflineCopyStatus::Revoked
            } else if fingerprints.get(&copy.file_id) == Some(&copy.source_fingerprint) {
                OfflineCopyStatus::Active
            } else {
                OfflineCopyStatus::Changed
            },
        })
        .collect();
    let mut tx = state.db.begin().await?;
    auth::session_identity(&mut tx, identity.session_id, identity.profile_id).await?;
    for progress in input
        .progress
        .iter()
        .filter(|progress| accessible.contains(&progress.item_id))
    {
        sqlx::query("INSERT INTO progress(profile_id,item_id,position,duration,watched,updated_at) VALUES($1,$2,$3,$4,$5,LEAST($6,now())) ON CONFLICT(profile_id,item_id) DO UPDATE SET position=excluded.position,duration=excluded.duration,watched=excluded.watched,revision=progress.revision+1,updated_at=excluded.updated_at WHERE progress.updated_at<excluded.updated_at")
            .bind(identity.profile_id)
            .bind(progress.item_id)
            .bind(progress.position)
            .bind(progress.duration)
            .bind(progress.watched)
            .bind(progress.updated_at)
            .execute(&mut *tx)
            .await?;
    }
    let accessible: Vec<Uuid> = accessible.into_iter().collect();
    let progress = sqlx::query_as::<_, (Uuid, f64, f64, bool, DateTime<Utc>)>(
        "SELECT item_id,position,duration,watched,updated_at FROM progress WHERE profile_id=$1 AND item_id=ANY($2)",
    )
    .bind(identity.profile_id)
    .bind(&accessible)
    .fetch_all(&mut *tx)
    .await?
    .into_iter()
    .map(|(item_id, position, duration, watched, updated_at)| OfflineProgress {
        item_id,
        position,
        duration,
        watched,
        updated_at,
    })
    .collect();
    tx.commit().await?;
    Ok(Json(OfflineSyncResult { copies, progress }))
}
