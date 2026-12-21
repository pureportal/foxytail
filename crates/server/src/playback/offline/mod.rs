pub mod delivery;
mod snapshot;
pub mod sync;

pub use snapshot::OfflineMetadata;

use super::{Capabilities, Decision, OpenedSession, PlanInput, SessionPurpose, Source, cache};
use crate::{
    AppState, auth, catalog,
    error::{ApiError, ApiResult},
    security,
};
use axum::{
    Json,
    extract::{Path, State},
    http::{HeaderMap, StatusCode},
};
use chrono::{DateTime, Utc};
use serde::{Deserialize, Serialize};
use serde_json::Value;
use url::Url;
use uuid::Uuid;

#[derive(Deserialize, utoipa::ToSchema)]
#[schema(rename_all = "camelCase")]
pub struct OfflineInput {
    pub item_id: Uuid,
    pub file_id: Option<Uuid>,
    pub capabilities: Capabilities,
}

#[derive(Clone, Copy, PartialEq, Serialize, utoipa::ToSchema)]
#[serde(rename_all = "lowercase")]
pub enum OfflineDelivery {
    Original,
    Converted,
}

impl OfflineDelivery {
    fn value(self) -> &'static str {
        match self {
            Self::Original => "original",
            Self::Converted => "converted",
        }
    }
}

#[derive(Serialize, utoipa::ToSchema)]
#[serde(rename_all = "lowercase")]
pub enum OfflineState {
    Preparing,
    Ready,
    Failed,
}

#[derive(Serialize, utoipa::ToSchema)]
#[schema(rename_all = "camelCase")]
pub struct OfflineSubtitle {
    pub id: Uuid,
    pub codec: String,
    pub language: Option<String>,
    pub title: Option<String>,
    pub forced: bool,
    pub url: String,
}

#[derive(Serialize, utoipa::ToSchema)]
#[schema(rename_all = "camelCase")]
pub struct OfflineDownload {
    pub id: Uuid,
    pub item_id: Uuid,
    pub file_id: Uuid,
    pub source_fingerprint: String,
    pub delivery: OfflineDelivery,
    pub state: OfflineState,
    pub progress: Option<f64>,
    pub error: Option<String>,
    pub size: Option<i64>,
    pub media_url: Option<String>,
    pub artwork_url: Option<String>,
    pub subtitles: Vec<OfflineSubtitle>,
    pub expires_at: DateTime<Utc>,
    pub metadata: OfflineMetadata,
}

struct Grant<'a> {
    id: Uuid,
    item_id: Uuid,
    artwork: bool,
    source: &'a Source,
    decision: &'a Decision,
    delivery: OfflineDelivery,
    playback: Option<Uuid>,
    ticket: &'a str,
    expires_at: DateTime<Utc>,
}

fn whole_file(
    item_id: Uuid,
    file_id: Option<Uuid>,
    expected_fingerprint: Option<String>,
    capabilities: Capabilities,
) -> PlanInput {
    PlanInput {
        music_only: false,
        item_id,
        capabilities,
        file_id,
        expected_fingerprint,
        video_track: None,
        audio_track: None,
        subtitle_track: None,
        subtitle_file_id: None,
        subtitle_offset_ms: 0,
        conversion: Default::default(),
        start_position: Some(0.),
        preferred_tracks: false,
    }
}

async fn conversion_session(
    state: &AppState,
    identity: &auth::Identity,
    input: &OfflineInput,
    source: &Source,
) -> ApiResult<Uuid> {
    let previous: Option<Uuid> = sqlx::query_scalar("UPDATE playback_sessions p SET expires_at=now()+interval '30 minutes' FROM offline_downloads o WHERE o.session_id=$1 AND o.item_id=$2 AND p.id=o.playback_session_id AND p.session_id=$1 AND NOT p.cancelled AND p.source_fingerprint=$3 RETURNING p.id")
        .bind(identity.session_id)
        .bind(input.item_id)
        .bind(&source.fingerprint)
        .fetch_optional(&state.db)
        .await?;
    if let Some(previous) = previous {
        return Ok(previous);
    }
    let OpenedSession { id, .. } = super::open(
        state,
        identity,
        &whole_file(
            input.item_id,
            Some(source.id),
            Some(source.fingerprint.clone()),
            input.capabilities.clone(),
        ),
        SessionPurpose::Offline,
    )
    .await?;
    Ok(id)
}

#[utoipa::path(
    post,
    path = "/offline-downloads",
    operation_id = "create_offline_download",
    tag = "offline",
    summary = "Prepare an offline copy",
    description = "Prepares a title for download to the caller's device.",
    request_body = OfflineInput,
    responses((status = 201, description = "Created", body = OfflineDownload)),
    extensions(("x-pureportal" = json!({"mcp": "excluded", "area": "playback", "reason": "Offline copies live on the user's device"})))
)]
pub async fn prepare(
    State(state): State<AppState>,
    headers: HeaderMap,
    entitlements: pureportal_billing::Entitlements,
    Json(input): Json<OfflineInput>,
) -> ApiResult<axum::response::Response> {
    let identity = auth::authenticate(&state, &headers).await?;
    if identity.shared {
        return Err(ApiError(StatusCode::FORBIDDEN, "offline_unavailable"));
    }
    entitlements.require(crate::billing::OFFLINE_DOWNLOADS)?;
    let origin = state
        .config
        .public_origin(&headers)
        .ok_or(ApiError(StatusCode::BAD_REQUEST, "invalid_host"))?;
    let item = catalog::authorize_item(&state, &identity, input.item_id).await?;
    if item["protected"] != false {
        return Err(ApiError(StatusCode::FORBIDDEN, "offline_protected"));
    }
    let plan = whole_file(
        input.item_id,
        input.file_id,
        None,
        input.capabilities.clone(),
    );
    let (source, decision, _) = super::source(&state, &identity, &plan).await?;
    let delivery = if decision.mode == "direct" {
        OfflineDelivery::Original
    } else {
        OfflineDelivery::Converted
    };
    let playback = match delivery {
        OfflineDelivery::Original => None,
        OfflineDelivery::Converted => {
            Some(conversion_session(&state, &identity, &input, &source).await?)
        }
    };
    let ticket = security::token();
    let mut tx = state.db.begin().await?;
    auth::session_identity(&mut tx, identity.session_id, identity.profile_id).await?;
    let replaced: Option<Option<Uuid>> = sqlx::query_scalar("SELECT playback_session_id FROM offline_downloads WHERE session_id=$1 AND item_id=$2 FOR UPDATE")
        .bind(identity.session_id)
        .bind(input.item_id)
        .fetch_optional(&mut *tx)
        .await?;
    let (id, expires_at): (Uuid, DateTime<Utc>) = sqlx::query_as("INSERT INTO offline_downloads(id,session_id,profile_id,item_id,file_id,source_fingerprint,delivery,playback_session_id,ticket_hash,expires_at) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,now()+interval '7 days') ON CONFLICT(session_id,item_id) DO UPDATE SET profile_id=excluded.profile_id,file_id=excluded.file_id,source_fingerprint=excluded.source_fingerprint,delivery=excluded.delivery,playback_session_id=excluded.playback_session_id,ticket_hash=excluded.ticket_hash,expires_at=excluded.expires_at,completed_at=CASE WHEN offline_downloads.source_fingerprint=excluded.source_fingerprint THEN offline_downloads.completed_at END RETURNING id,expires_at")
        .bind(Uuid::new_v4())
        .bind(identity.session_id)
        .bind(identity.profile_id)
        .bind(input.item_id)
        .bind(source.id)
        .bind(&source.fingerprint)
        .bind(delivery.value())
        .bind(playback)
        .bind(security::digest(&ticket))
        .fetch_one(&mut *tx)
        .await?;
    if let Some(Some(previous)) = replaced
        && Some(previous) != playback
    {
        sqlx::query("UPDATE playback_sessions SET cancelled=true WHERE id=$1")
            .bind(previous)
            .execute(&mut *tx)
            .await?;
    }
    tx.commit().await?;
    Ok(crate::api::created(
        format!("/api/v1/offline-downloads/{id}"),
        describe(
            &state,
            &origin,
            Grant {
                id,
                item_id: input.item_id,
                artwork: item["artwork"].is_object(),
                source: &source,
                decision: &decision,
                delivery,
                playback,
                ticket: &ticket,
                expires_at,
            },
        )
        .await?,
    ))
}

fn error_code(code: Option<&str>) -> &'static str {
    match code {
        Some("cache_budget_exceeded") => "playback_cache_full",
        Some("encoder_version_mismatch") => "encoder_version_mismatch",
        Some("transcoding_disabled") => "transcoding_disabled",
        _ => "media_preparation_failed",
    }
}

async fn conversion_state(
    state: &AppState,
    playback: Uuid,
    duration: f64,
) -> ApiResult<(OfflineState, Option<f64>, Option<String>, Option<i64>)> {
    let artifact: Option<(Uuid, String, Option<String>)> = sqlx::query_as("SELECT c.id,c.state,c.error_code FROM playback_sessions p JOIN playback_artifacts c ON c.id=p.artifact_id WHERE p.id=$1")
        .bind(playback)
        .fetch_optional(&state.db)
        .await?;
    let Some((artifact, status, code)) = artifact else {
        return Ok((OfflineState::Preparing, Some(0.), None, None));
    };
    match status.as_str() {
        "ready" => {
            let size: Option<i64> = sqlx::query_scalar(
                "SELECT sum(size)::bigint FROM playback_assets WHERE artifact_id=$1",
            )
            .bind(artifact)
            .fetch_one(&state.db)
            .await?;
            Ok((OfflineState::Ready, None, None, size))
        }
        "failed" => Ok((
            OfflineState::Failed,
            None,
            Some(error_code(code.as_deref()).into()),
            None,
        )),
        _ => {
            let prepared = match cache::asset(state, playback, "index.m3u8").await {
                Ok(Some(asset)) => cache::read_manifest(state, &asset)
                    .await
                    .map(|manifest| cache::prepared_seconds(&manifest))
                    .unwrap_or(0.),
                _ => 0.,
            };
            let progress = if duration > 0. {
                (prepared / duration).clamp(0., 0.99)
            } else {
                0.
            };
            Ok((OfflineState::Preparing, Some(progress), None, None))
        }
    }
}

async fn describe(state: &AppState, origin: &Url, grant: Grant<'_>) -> ApiResult<OfflineDownload> {
    let base = format!("api/v1/offline/downloads/{}", grant.id);
    let url = |path: &str| {
        origin
            .join(&format!("{base}/{path}?ticket={}", grant.ticket))
            .map(String::from)
            .map_err(|_| ApiError(StatusCode::BAD_REQUEST, "invalid_host"))
    };
    let (status, progress, error, size, media_url) = match (grant.delivery, grant.playback) {
        (OfflineDelivery::Converted, Some(playback)) => {
            let (status, progress, error, size) =
                conversion_state(state, playback, grant.decision.duration).await?;
            let media_url = match status {
                OfflineState::Ready => Some(url("hls/index.m3u8")?),
                _ => None,
            };
            (status, progress, error, size, media_url)
        }
        _ => (
            OfflineState::Ready,
            None,
            None,
            Some(grant.source.size),
            Some(url("media")?),
        ),
    };
    let records: Vec<(Uuid, String, Value)> = sqlx::query_as("SELECT id,codec,metadata FROM media_subtitles WHERE file_id=$1 AND available ORDER BY path,id")
        .bind(grant.source.id)
        .fetch_all(&state.db)
        .await?;
    let subtitles = records
        .into_iter()
        .map(|(id, codec, metadata)| {
            Ok(OfflineSubtitle {
                id,
                codec,
                language: metadata["language"]
                    .as_str()
                    .and_then(crate::languages::language_tag),
                title: metadata["title"].as_str().map(str::to_owned),
                forced: metadata["forced"] == true,
                url: url(&format!("subtitles/{id}"))?,
            })
        })
        .collect::<ApiResult<Vec<_>>>()?;
    let artwork_url = if grant.artwork {
        Some(url("artwork")?)
    } else {
        None
    };
    let metadata = snapshot::load(state, grant.item_id, grant.decision.duration).await?;
    Ok(OfflineDownload {
        id: grant.id,
        item_id: grant.item_id,
        file_id: grant.source.id,
        source_fingerprint: grant.source.fingerprint.clone(),
        delivery: grant.delivery,
        state: status,
        progress,
        error,
        size,
        media_url,
        artwork_url,
        subtitles,
        expires_at: grant.expires_at,
        metadata,
    })
}

#[utoipa::path(
    post,
    path = "/offline-downloads/{id}/complete",
    operation_id = "complete_offline_download",
    tag = "offline",
    summary = "Finish an offline copy",
    description = "Marks an offline copy as fully stored on the device.",
    params(("id" = Uuid, Path)),
    responses((status = 200, description = "OK", body = crate::api::models::Id)),
    extensions(("x-pureportal" = json!({"mcp": "excluded", "area": "playback", "reason": "Offline copies live on the user's device"})))
)]
pub async fn complete(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(id): Path<Uuid>,
) -> ApiResult<Json<crate::api::models::Id>> {
    let identity = auth::authenticate(&state, &headers).await?;
    let playback: Option<Option<Uuid>> = sqlx::query_scalar("WITH previous AS (SELECT playback_session_id FROM offline_downloads WHERE id=$1 AND session_id=$2 FOR UPDATE) UPDATE offline_downloads o SET completed_at=now(),playback_session_id=NULL FROM previous WHERE o.id=$1 RETURNING previous.playback_session_id")
        .bind(id)
        .bind(identity.session_id)
        .fetch_optional(&state.db)
        .await?;
    let playback = playback.ok_or(ApiError(StatusCode::NOT_FOUND, "unavailable"))?;
    if let Some(playback) = playback {
        sqlx::query("UPDATE playback_sessions SET cancelled=true WHERE id=$1")
            .bind(playback)
            .execute(&state.db)
            .await?;
    }
    Ok(Json(crate::api::models::Id { id }))
}

#[utoipa::path(
    delete,
    path = "/offline-downloads/{id}",
    operation_id = "delete_offline_download",
    tag = "offline",
    summary = "Remove an offline copy",
    description = "Forgets an offline copy of the caller's device.",
    params(("id" = Uuid, Path)),
    responses((status = 204, description = "No Content")),
    extensions(("x-pureportal" = json!({"mcp": "excluded", "area": "playback", "reason": "Offline copies live on the user's device"})))
)]
pub async fn remove(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(id): Path<Uuid>,
) -> ApiResult<StatusCode> {
    let identity = auth::authenticate(&state, &headers).await?;
    let playback: Option<Option<Uuid>> = sqlx::query_scalar(
        "DELETE FROM offline_downloads WHERE id=$1 AND profile_id=$2 RETURNING playback_session_id",
    )
    .bind(id)
    .bind(identity.profile_id)
    .fetch_optional(&state.db)
    .await?;
    if let Some(Some(playback)) = playback {
        sqlx::query("UPDATE playback_sessions SET cancelled=true WHERE id=$1")
            .bind(playback)
            .execute(&state.db)
            .await?;
    }
    Ok(StatusCode::NO_CONTENT)
}
