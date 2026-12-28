use crate::{
    AppState, auth, catalog,
    error::{ApiError, ApiResult},
    jobs, security,
};
use axum::{
    Json,
    body::Body,
    extract::{Path as AxumPath, Query, State},
    http::{HeaderMap, Method, StatusCode, header},
    response::{IntoResponse, Response},
};
use chrono::{DateTime, Utc};
use serde::Deserialize;
use serde_json::{Value, json};
use sqlx::FromRow;
use std::{
    path::Path,
    time::{Duration, Instant},
};
use tokio::io::{AsyncReadExt, AsyncSeekExt};
use uuid::Uuid;

pub mod activity;
mod automatic_tracks;
pub mod cache;
mod completion;
pub mod languages;
pub mod lyrics;
pub mod offline;
pub mod planner;
pub mod preview;
mod seek;
pub mod subtitles;
pub mod tracks;
pub use planner::{Capabilities, Conversion, Decision, OutputLimits, PlanInput, Selection, decide};

const CACHE_CLEANUP_WAIT: Duration = Duration::from_secs(12);
const CACHE_CLEANUP_POLL: Duration = Duration::from_millis(500);

#[derive(FromRow)]
struct Source {
    id: Uuid,
    path: String,
    probe: Value,
    size: i64,
    fingerprint: String,
    file_revision: String,
    library_id: Uuid,
    protected: bool,
}

const SESSION_JOINS: &str = "FROM playback_sessions ps JOIN sessions s ON s.id=ps.session_id JOIN profiles p ON p.id=s.profile_id JOIN accounts a ON a.id=s.account_id JOIN media_files f ON f.id=ps.file_id JOIN items i ON i.id=f.item_id JOIN libraries l ON l.id=i.library_id";
const SESSION_ACCESS: &str = "ps.source_fingerprint=f.fingerprint AND s.profile_id=ps.profile_id AND NOT ps.cancelled AND NOT s.revoked AND ps.expires_at>now() AND s.expires_at>now() AND f.available AND l.available AND (NOT ps.music_only OR (i.kind='music' AND NOT l.protected)) AND (NOT l.protected OR (a.adult AND s.unlocked_until>now()))";
pub(crate) fn validate_capabilities(caps: &planner::Capabilities) -> ApiResult<()> {
    if caps.max_bitrate > 1_000_000_000
        || caps.max_width > 16_384
        || caps.max_height > 16_384
        || caps.max_width == 1
        || caps.max_height == 1
        || [&caps.containers, &caps.video_codecs, &caps.audio_codecs]
            .iter()
            .any(|values| {
                values.len() > 32
                    || values.iter().any(|value| {
                        value.len() > 32
                            || !value
                                .bytes()
                                .all(|c| c.is_ascii_alphanumeric() || matches!(c, b'_' | b'-'))
                    })
            })
    {
        return Err(ApiError(StatusCode::BAD_REQUEST, "invalid_capabilities"));
    }
    Ok(())
}
pub(crate) fn validate_fingerprint(file: Option<Uuid>, fingerprint: Option<&str>) -> ApiResult<()> {
    if fingerprint.is_some_and(|value| {
        file.is_none()
            || value.len() != 64
            || !value
                .bytes()
                .all(|byte| byte.is_ascii_digit() || (b'a'..=b'f').contains(&byte))
    }) {
        return Err(ApiError(
            StatusCode::BAD_REQUEST,
            "invalid_source_fingerprint",
        ));
    }
    Ok(())
}
async fn source(
    state: &AppState,
    identity: &auth::Identity,
    input: &PlanInput,
) -> ApiResult<(Source, Decision, Option<String>)> {
    validate_capabilities(&input.capabilities)?;
    validate_fingerprint(input.file_id, input.expected_fingerprint.as_deref())?;
    let item = catalog::authorize_item(state, identity, input.item_id).await?;
    if input.music_only && (item["kind"] != "music" || item["protected"] != false) {
        return Err(ApiError(StatusCode::NOT_FOUND, "unavailable"));
    }
    if input.subtitle_track.is_some() && input.subtitle_file_id.is_some() {
        return Err(ApiError(
            StatusCode::BAD_REQUEST,
            "ambiguous_subtitle_selection",
        ));
    }
    if input.preferred_tracks
        && (input.audio_track.is_some()
            || input.subtitle_track.is_some()
            || input.subtitle_file_id.is_some())
    {
        return Err(ApiError(
            StatusCode::BAD_REQUEST,
            "ambiguous_track_selection",
        ));
    }
    if !(-600_000..=600_000).contains(&input.subtitle_offset_ms)
        || input.subtitle_offset_ms != 0
            && input.subtitle_track.is_none()
            && input.subtitle_file_id.is_none()
    {
        return Err(ApiError(StatusCode::BAD_REQUEST, "invalid_subtitle_offset"));
    }
    if input
        .start_position
        .is_some_and(|position| !position.is_finite() || position < 0.)
    {
        return Err(ApiError(StatusCode::BAD_REQUEST, "invalid_start_position"));
    }
    if (input.video_track.is_some()
        || input.audio_track.is_some()
        || input.subtitle_track.is_some()
        || input.subtitle_file_id.is_some())
        && input.file_id.is_none()
    {
        return Err(ApiError(StatusCode::BAD_REQUEST, "file_required_for_track"));
    }
    let sources:Vec<Source>=sqlx::query_as("SELECT f.id,f.path,f.probe,f.size,f.fingerprint,f.file_revision,i.library_id,l.protected FROM media_files f JOIN items i ON i.id=f.item_id JOIN libraries l ON l.id=i.library_id WHERE f.item_id=$1 AND f.available AND ($2::uuid IS NULL OR f.id=$2) ORDER BY f.size DESC,f.id").bind(input.item_id).bind(input.file_id).fetch_all(&state.db).await?;
    let preference = if input.preferred_tracks && item["kind"] != "music" {
        Some(languages::preference(state, identity.profile_id, &item).await?)
    } else {
        None
    };
    let mut sidecars = match preference {
        Some(_) => {
            let ids: Vec<Uuid> = sources.iter().map(|source| source.id).collect();
            tracks::sidecars(state, &ids).await?
        }
        None => Default::default(),
    };
    let (source, mut decision, subtitle_file_id) = sources
        .into_iter()
        .map(|source| {
            let automatic = preference
                .as_ref()
                .map(|preference| {
                    automatic_tracks::choose(
                        &tracks::inspect(&source.probe),
                        &sidecars.remove(&source.id).unwrap_or_default(),
                        preference,
                    )
                })
                .unwrap_or_default();
            let decision = planner::decide(
                &source.probe,
                &input.capabilities,
                Selection {
                    video_track: input.video_track,
                    audio_track: input.audio_track.or(automatic.audio_track),
                    subtitle_track: input.subtitle_track.or(automatic.subtitle_track),
                    conversion: input.conversion,
                },
            )?;
            Ok((
                source,
                decision,
                input.subtitle_file_id.or(automatic.subtitle_file_id),
            ))
        })
        .collect::<ApiResult<Vec<_>>>()?
        .into_iter()
        .min_by_key(|(_, d, _)| planner::converts_video(d))
        .ok_or(ApiError(StatusCode::NOT_FOUND, "unavailable"))?;
    if decision.mode == "video-transcode" && crate::billing::encoder(state).is_none() {
        decision.output = decision.output.bounded(
            crate::hardware::SOFTWARE_MAX_WIDTH,
            crate::hardware::SOFTWARE_MAX_HEIGHT,
        );
    }
    verify_source(state, &source).await?;
    if input
        .expected_fingerprint
        .as_ref()
        .is_some_and(|fingerprint| *fingerprint != source.fingerprint)
    {
        return Err(ApiError(StatusCode::CONFLICT, "source_changed"));
    }
    let mut subtitle_hash = None;
    if let Some(id) = subtitle_file_id {
        let subtitle = crate::media::subtitles::selected(state, source.id, id)
            .await?
            .ok_or(ApiError(StatusCode::NOT_FOUND, "unavailable"))?;
        if !tracks::basic_subtitle(&subtitle.codec) || subtitle.metadata["selectable"] != true {
            return Err(ApiError(
                StatusCode::UNPROCESSABLE_ENTITY,
                "subtitle_renderer_unavailable",
            ));
        }
        crate::media::subtitles::validate(&subtitle, Path::new(&source.path))
            .await
            .map_err(|_| ApiError(StatusCode::NOT_FOUND, "unavailable"))?;
        subtitle_hash = Some(subtitle.fingerprint);
        decision.subtitle_file_id = Some(id);
    }
    decision.subtitle_offset_ms = input.subtitle_offset_ms;
    Ok((source, decision, subtitle_hash))
}
#[utoipa::path(
    post,
    path = "/playback-plans",
    operation_id = "plan_playback",
    tag = "playback",
    summary = "Plan playback on this device",
    description = "Decides whether a file plays directly, remuxed or transcoded on the caller's device, without starting playback.",
    request_body = PlanInput,
    responses((status = 200, description = "OK", body = Decision)),
    extensions(("x-pureportal" = json!({"mcp": "excluded", "area": "playback", "reason": "Streams and sessions are for the caller's own player"})))
)]
pub async fn plan(
    State(state): State<AppState>,
    headers: HeaderMap,
    Json(input): Json<PlanInput>,
) -> ApiResult<Json<Decision>> {
    let identity = auth::authenticate(&state, &headers).await?;
    Ok(Json(source(&state, &identity, &input).await?.1))
}
pub(crate) enum SessionPurpose {
    Playback,
    Offline,
}

pub(crate) struct OpenedSession {
    pub(crate) id: Uuid,
    pub(crate) ticket: String,
    pub(crate) source_id: Uuid,
    pub(crate) source_fingerprint: String,
    pub(crate) expires_at: DateTime<Utc>,
    pub(crate) decision: Decision,
}

pub(crate) async fn open(
    state: &AppState,
    identity: &auth::Identity,
    input: &PlanInput,
    purpose: SessionPurpose,
) -> ApiResult<OpenedSession> {
    let (source, mut decision, subtitle_hash) = source(state, identity, input).await?;
    decision.start_position = seek::start_position(
        state,
        identity,
        &source,
        &decision,
        input.start_position.unwrap_or(0.),
    )
    .await?;
    if decision.mode == "video-transcode" {
        if input.capabilities.max_width == 1
            || input.capabilities.max_height == 1
            || input.capabilities.max_bitrate > 0 && input.capabilities.max_bitrate < 128_000
        {
            return Err(ApiError(
                StatusCode::UNPROCESSABLE_ENTITY,
                "output_limits_too_low",
            ));
        }
        if !input.capabilities.video_codecs.iter().any(|c| c == "h264") {
            return Err(ApiError(
                StatusCode::UNPROCESSABLE_ENTITY,
                "output_codec_unsupported",
            ));
        }
    }
    if decision.audio_conversion
        && decision.audio_codec == "aac"
        && !input.capabilities.audio_codecs.iter().any(|c| c == "aac")
    {
        return Err(ApiError(
            StatusCode::UNPROCESSABLE_ENTITY,
            "output_codec_unsupported",
        ));
    }
    let id = Uuid::new_v4();
    let ticket = security::token();
    let cache_request = cache::request(state, &source, &decision, subtitle_hash.as_deref()).await?;
    let cleanup_deadline = Instant::now() + CACHE_CLEANUP_WAIT;
    let (mut tx, artifacts) = loop {
        let mut tx = state.db.begin().await?;
        auth::session_identity(&mut tx, identity.session_id, identity.profile_id).await?;
        if input.music_only {
            let ordinary:Option<Uuid>=sqlx::query_scalar("SELECT i.id FROM items i JOIN libraries l ON l.id=i.library_id WHERE i.id=$1 AND i.kind='music' AND NOT l.protected FOR SHARE OF i,l").bind(input.item_id).fetch_optional(&mut *tx).await?;
            if ordinary.is_none() {
                return Err(ApiError(StatusCode::NOT_FOUND, "unavailable"));
            }
        }
        match cache::claim(&mut tx, state, &source, &cache_request).await? {
            cache::Admission::Attached(artifacts) => break (tx, artifacts),
            cache::Admission::Blocked(code) => {
                tx.commit().await?;
                if code != cache::CLEANUP || Instant::now() >= cleanup_deadline {
                    return Err(ApiError(StatusCode::SERVICE_UNAVAILABLE, code));
                }
            }
        }
        tokio::time::sleep(CACHE_CLEANUP_POLL).await;
    };
    let current: Option<Uuid> = sqlx::query_scalar(
        "SELECT id FROM media_files WHERE id=$1 AND fingerprint=$2 AND file_revision=$3 AND available FOR SHARE",
    )
    .bind(source.id)
    .bind(&source.fingerprint)
    .bind(&source.file_revision)
    .fetch_optional(&mut *tx)
    .await?;
    if current.is_none() {
        return Err(ApiError(StatusCode::CONFLICT, "source_changed"));
    }
    let expiry:DateTime<Utc>=sqlx::query_scalar("INSERT INTO playback_sessions(id,session_id,file_id,ticket_hash,plan,expires_at,music_only,profile_id,subtitle_file_id,subtitle_fingerprint,source_fingerprint,artifact_id,subtitle_artifact_id) VALUES($1,$2,$3,$4,$5,now()+interval '30 minutes',$6,$7,$8,$9,$10,$11,$12) RETURNING expires_at").bind(id).bind(identity.session_id).bind(source.id).bind(security::digest(&ticket)).bind(json!(decision)).bind(input.music_only).bind(identity.profile_id).bind(decision.subtitle_file_id).bind(subtitle_hash).bind(&source.fingerprint).bind(artifacts.media).bind(artifacts.subtitles).fetch_one(&mut *tx).await?;
    if matches!(purpose, SessionPurpose::Playback) {
        activity::started(
            &mut tx,
            id,
            identity,
            input.item_id,
            &decision.mode,
            decision.start_position,
            decision.duration,
        )
        .await?;
        sqlx::query(
            "DELETE FROM continue_watching_dismissed_items WHERE profile_id=$1 AND item_id=$2",
        )
        .bind(identity.profile_id)
        .bind(input.item_id)
        .execute(&mut *tx)
        .await?;
        sqlx::query("DELETE FROM continue_watching_dismissed_series WHERE profile_id=$1 AND series_id IN (SELECT e.series_id FROM tv_episode_items m JOIN tv_episodes e ON e.id=m.episode_id WHERE m.item_id=$2)")
            .bind(identity.profile_id)
            .bind(input.item_id)
            .execute(&mut *tx)
            .await?;
    }
    tx.commit().await?;
    Ok(OpenedSession {
        id,
        ticket,
        source_id: source.id,
        source_fingerprint: source.fingerprint,
        expires_at: expiry,
        decision,
    })
}

#[utoipa::path(
    post,
    path = "/playback-sessions",
    operation_id = "start_playback_session",
    tag = "playback",
    summary = "Start a playback session",
    description = "Starts streaming a file to the caller's device and returns its stream addresses.",
    request_body = PlanInput,
    responses((status = 200, description = "OK", body = crate::api::models::PlaybackSession)),
    extensions(("x-pureportal" = json!({"mcp": "excluded", "area": "playback", "reason": "Streams and sessions are for the caller's own player"})))
)]
pub async fn create(
    State(state): State<AppState>,
    headers: HeaderMap,
    Json(input): Json<PlanInput>,
) -> ApiResult<Json<crate::api::models::PlaybackSession>> {
    let identity = auth::authenticate(&state, &headers).await?;
    let origin = state
        .config
        .public_origin(&headers)
        .ok_or(ApiError(StatusCode::BAD_REQUEST, "invalid_host"))?;
    let OpenedSession {
        id,
        ticket,
        source_id,
        source_fingerprint,
        expires_at: expiry,
        decision,
    } = open(&state, &identity, &input, SessionPurpose::Playback).await?;
    let resource = if decision.mode == "direct" {
        "original"
    } else {
        "hls/index.m3u8"
    };
    let media_url = origin
        .join(&format!(
            "api/v1/playback/sessions/{id}/{resource}?ticket={ticket}"
        ))
        .unwrap();
    let subtitle_url = decision.text_subtitles().then(|| {
        origin
            .join(&format!(
                "api/v1/playback/sessions/{id}/subtitles.vtt?ticket={ticket}"
            ))
            .unwrap()
    });
    let preview_url = decision.video_track.map(|_| {
        origin
            .join(&format!(
                "api/v1/playback/sessions/{id}/preview.jpg?ticket={ticket}"
            ))
            .unwrap()
    });
    crate::api::response(
        json!({"session_id":id,"file_id":source_id,"source_fingerprint":source_fingerprint,"media_url":media_url,"subtitle_url":subtitle_url,"preview_url":preview_url,"expires_at":expiry,"plan":decision}),
    )
}
#[utoipa::path(
    delete,
    path = "/playback-sessions/{id}",
    operation_id = "stop_playback_session",
    tag = "playback",
    summary = "Stop a playback session",
    description = "Ends a playback session and frees its transcoder.",
    params(("id" = Uuid, Path)),
    responses((status = 204, description = "No Content")),
    extensions(("x-pureportal" = json!({"mcp": "excluded", "area": "playback", "reason": "Streams and sessions are for the caller's own player"})))
)]
pub async fn cancel(
    State(state): State<AppState>,
    headers: HeaderMap,
    AxumPath(id): AxumPath<Uuid>,
) -> ApiResult<StatusCode> {
    let identity = auth::authenticate(&state, &headers).await?;
    activity::ended(&state.db, id, identity.session_id).await?;
    sqlx::query("UPDATE playback_sessions SET cancelled=true WHERE id=$1 AND session_id=$2")
        .bind(id)
        .bind(identity.session_id)
        .execute(&state.db)
        .await?;
    Ok(StatusCode::NO_CONTENT)
}
#[utoipa::path(
    post,
    path = "/playback-sessions/{id}/renew",
    operation_id = "renew_playback_session",
    tag = "playback",
    summary = "Keep a playback session alive",
    description = "Extends a playback session that is still in use.",
    params(("id" = Uuid, Path)),
    responses((status = 200, description = "OK", body = crate::api::models::Expiry)),
    extensions(("x-pureportal" = json!({"mcp": "excluded", "area": "playback", "reason": "Streams and sessions are for the caller's own player"})))
)]
pub async fn renew(
    State(state): State<AppState>,
    headers: HeaderMap,
    AxumPath(id): AxumPath<Uuid>,
) -> ApiResult<Json<crate::api::models::Expiry>> {
    let identity = auth::authenticate(&state, &headers).await?;
    let item: Option<Uuid> = sqlx::query_scalar("SELECT f.item_id FROM playback_sessions p JOIN media_files f ON f.id=p.file_id WHERE p.id=$1 AND p.session_id=$2").bind(id).bind(identity.session_id).fetch_optional(&state.db).await?;
    let item = item.ok_or(ApiError(StatusCode::NOT_FOUND, "unavailable"))?;
    authorized_source(&state, id, None).await?;
    catalog::authorize_item(&state, &identity, item).await?;
    let expiry: Option<DateTime<Utc>> = sqlx::query_scalar("UPDATE playback_sessions SET expires_at=now()+interval '30 minutes' WHERE id=$1 AND session_id=$2 AND NOT cancelled AND expires_at>now() RETURNING expires_at").bind(id).bind(identity.session_id).fetch_optional(&state.db).await?;
    crate::api::response(
        json!({"expires_at":expiry.ok_or(ApiError(StatusCode::NOT_FOUND,"unavailable"))?}),
    )
}
#[derive(Deserialize, utoipa::ToSchema)]
#[schema(rename_all = "camelCase")]
pub struct ProgressInput {
    position: f64,
    duration: f64,
    sequence: i64,
    revision: i64,
    #[serde(default)]
    telemetry: Option<activity::ClientTelemetry>,
}
#[utoipa::path(
    post,
    path = "/playback-sessions/{id}/progress",
    operation_id = "report_playback_progress",
    tag = "playback",
    summary = "Report playback progress",
    description = "Stores the position reached in a playback session.",
    params(("id" = Uuid, Path)),
    request_body = ProgressInput,
    responses((status = 200, description = "OK", body = crate::api::models::Revision)),
    extensions(("x-pureportal" = json!({"mcp": "excluded", "area": "playback", "reason": "Streams and sessions are for the caller's own player"})))
)]
pub async fn progress(
    State(state): State<AppState>,
    headers: HeaderMap,
    AxumPath(id): AxumPath<Uuid>,
    Json(input): Json<ProgressInput>,
) -> ApiResult<Json<crate::api::models::Revision>> {
    let identity = auth::authenticate(&state, &headers).await?;
    if !input.position.is_finite()
        || !input.duration.is_finite()
        || input.position < 0.
        || input.duration < 0.
        || input.sequence < 1
    {
        return Err(ApiError(StatusCode::BAD_REQUEST, "invalid_progress"));
    }
    if let Some(telemetry) = &input.telemetry {
        telemetry.validate()?;
    }
    authorized_source(&state, id, None).await?;
    let mut tx = state.db.begin().await?;
    auth::session_identity(&mut tx, identity.session_id, identity.profile_id).await?;
    let locked:Option<Uuid>=sqlx::query_scalar("SELECT i.id FROM playback_sessions p JOIN media_files f ON f.id=p.file_id JOIN items i ON i.id=f.item_id WHERE p.id=$1 AND p.session_id=$2 AND p.profile_id=$3 AND p.source_fingerprint=f.fingerprint AND NOT p.cancelled AND p.expires_at>now() FOR KEY SHARE OF i").bind(id).bind(identity.session_id).bind(identity.profile_id).fetch_optional(&mut *tx).await?;
    if locked.is_none() {
        return Err(ApiError(StatusCode::NOT_FOUND, "unavailable"));
    }
    let (item_id,seq,file_id,probe):(Uuid,i64,Uuid,Value)=sqlx::query_as("SELECT f.item_id,p.event_seq,f.id,f.probe FROM playback_sessions p JOIN media_files f ON f.id=p.file_id WHERE p.id=$1 AND p.session_id=$2 AND p.profile_id=$3 AND p.source_fingerprint=f.fingerprint AND NOT p.cancelled AND p.expires_at>now() FOR SHARE OF f FOR UPDATE OF p").bind(id).bind(identity.session_id).bind(identity.profile_id).fetch_optional(&mut *tx).await?.ok_or(ApiError(StatusCode::NOT_FOUND,"unavailable"))?;
    catalog::authorize_item(&state, &identity, item_id).await?;
    if input.sequence <= seq {
        return Err(ApiError(StatusCode::CONFLICT, "stale_sequence"));
    }
    let revision: Option<i64> = sqlx::query_scalar(
        "SELECT revision FROM progress WHERE profile_id=$1 AND item_id=$2 FOR UPDATE",
    )
    .bind(identity.profile_id)
    .bind(item_id)
    .fetch_optional(&mut *tx)
    .await?;
    if revision.unwrap_or(0) != input.revision {
        return Err(ApiError(StatusCode::CONFLICT, "stale_revision"));
    }
    let detected = crate::segments::detected(&mut *tx, &[file_id])
        .await?
        .remove(&file_id)
        .unwrap_or_default();
    let segments = crate::segments::of_file(
        &crate::media::chapters::inspect(&probe).unwrap_or_default(),
        detected,
    );
    let finished = completion::finished(input.position, input.duration, &segments);
    let completed = completion::video_completed(&mut tx, item_id, finished).await?;
    let revision:i64=sqlx::query_scalar("INSERT INTO progress(profile_id,item_id,position,duration,watched) VALUES($1,$2,$3,$4,$5) ON CONFLICT(profile_id,item_id) DO UPDATE SET position=$3,duration=$4,watched=progress.watched OR $5,revision=progress.revision+1,updated_at=now() RETURNING revision").bind(identity.profile_id).bind(item_id).bind(input.position).bind(input.duration).bind(completed).fetch_one(&mut *tx).await?;
    if completed {
        completion::mark_party_watched(&mut tx, identity.session_id, item_id).await?;
    }
    activity::progressed(
        &mut tx,
        id,
        input.position,
        input.duration,
        finished,
        input.telemetry.as_ref(),
    )
    .await?;
    if input
        .telemetry
        .as_ref()
        .is_some_and(|telemetry| telemetry.buffer_limited_stalls > 0)
    {
        crate::pairing::settings::buffer_limited(&mut tx, identity.session_id).await?;
    }
    sqlx::query("UPDATE playback_sessions SET event_seq=$1,progress_revision=$3 WHERE id=$2")
        .bind(input.sequence)
        .bind(id)
        .bind(revision)
        .execute(&mut *tx)
        .await?;
    tx.commit().await?;
    crate::api::response(json!({"revision":revision}))
}
#[derive(Deserialize)]
pub struct Ticket {
    ticket: String,
}
async fn authorized_source(state: &AppState, id: Uuid, ticket: Option<&str>) -> ApiResult<Source> {
    let sql = format!(
        "SELECT f.id,f.path,f.probe,f.size,f.fingerprint,f.file_revision,i.library_id,l.protected {SESSION_JOINS} WHERE ps.id=$1 AND ($2::text IS NULL OR ps.ticket_hash=$2) AND {SESSION_ACCESS}"
    );
    let source = sqlx::query_as(sqlx::AssertSqlSafe(sql))
        .bind(id)
        .bind(ticket.map(security::digest))
        .fetch_optional(&state.db)
        .await?
        .ok_or(ApiError(StatusCode::NOT_FOUND, "unavailable"))?;
    verify_source(state, &source).await?;
    Ok(source)
}

async fn invalidate_source(state: &AppState, source: &Source) -> ApiResult<()> {
    let mut tx = state.db.begin().await?;
    if crate::media::source::invalidate_in(
        &mut tx,
        source.id,
        Some(&source.file_revision),
        &source.probe,
    )
    .await?
    {
        jobs::enqueue_in(
            &mut tx,
            "scan",
            json!({"library_id":source.library_id}),
            format!("scan:{}", source.library_id),
        )
        .await?;
    }
    tx.commit().await?;
    Ok(())
}

async fn verify_source(state: &AppState, source: &Source) -> ApiResult<()> {
    if !crate::media::input::supported(&source.probe) {
        invalidate_source(state, source).await?;
        return Err(ApiError(StatusCode::NOT_FOUND, "unavailable"));
    }
    let path = crate::catalog::roots::resolve_library(&state.config, Path::new(&source.path)).await;
    let current = if let Ok(path) = path {
        crate::media::file_revision::capture(&path).await.ok()
    } else {
        None
    };
    if !current.is_some_and(|snapshot| {
        snapshot.size == source.size && snapshot.revision == source.file_revision
    }) {
        invalidate_source(state, source).await?;
        return Err(ApiError(StatusCode::CONFLICT, "source_changed"));
    }
    Ok(())
}
#[derive(Debug, PartialEq)]
pub enum ByteRange {
    Full,
    Partial(u64, u64),
    Unsatisfiable,
}
pub fn byte_range(value: Option<&str>, size: u64) -> ByteRange {
    let Some(value) = value.and_then(|v| v.strip_prefix("bytes=")) else {
        return ByteRange::Full;
    };
    if value.contains(',') {
        return ByteRange::Full;
    }
    let Some((start, end)) = value.split_once('-') else {
        return ByteRange::Full;
    };
    if start.is_empty() {
        let Ok(suffix) = end.parse::<u64>() else {
            return ByteRange::Full;
        };
        return if suffix == 0 || size == 0 {
            ByteRange::Unsatisfiable
        } else {
            ByteRange::Partial(size.saturating_sub(suffix), size - 1)
        };
    }
    let Ok(start) = start.parse::<u64>() else {
        return ByteRange::Full;
    };
    let end = if end.is_empty() {
        size.saturating_sub(1)
    } else {
        let Ok(end) = end.parse::<u64>() else {
            return ByteRange::Full;
        };
        end.min(size.saturating_sub(1))
    };
    if start >= size || start > end {
        ByteRange::Unsatisfiable
    } else {
        ByteRange::Partial(start, end)
    }
}
enum FileBinding<'a> {
    Original(&'a Source),
    Generated(&'a cache::Asset),
}

async fn file_response(
    path: &Path,
    headers: &HeaderMap,
    method: Method,
    expected: FileBinding<'_>,
    state: &AppState,
) -> ApiResult<Response> {
    let (file, snapshot) = match expected {
        FileBinding::Original(source) => match crate::media::file_revision::open(path).await {
            Ok((file, snapshot))
                if snapshot.size == source.size && snapshot.revision == source.file_revision =>
            {
                (file, snapshot)
            }
            _ => {
                invalidate_source(state, source).await?;
                return Err(ApiError(StatusCode::CONFLICT, "source_changed"));
            }
        },
        FileBinding::Generated(asset) => cache::open(state, asset).await?,
    };
    let content_type = mime_guess::from_path(path)
        .first_or_octet_stream()
        .to_string();
    ranged_response(file, snapshot, &content_type, headers, method).await
}

pub(crate) async fn ranged_response(
    mut file: tokio::fs::File,
    snapshot: crate::media::file_revision::Snapshot,
    content_type: &str,
    headers: &HeaderMap,
    method: Method,
) -> ApiResult<Response> {
    let size = snapshot.size as u64;
    let modified = snapshot.modified;
    let etag = format!("\"{}\"", snapshot.revision);
    let mut response = Response::new(Body::empty());
    let response_headers = response.headers_mut();
    response_headers.insert(header::ACCEPT_RANGES, "bytes".parse().unwrap());
    response_headers.insert(header::ETAG, etag.parse().unwrap());
    response_headers.insert(
        header::LAST_MODIFIED,
        httpdate::fmt_http_date(modified).parse().unwrap(),
    );
    response_headers.insert(
        header::CONTENT_TYPE,
        content_type
            .parse()
            .map_err(|_| ApiError(StatusCode::INTERNAL_SERVER_ERROR, "invalid_content_type"))?,
    );
    if headers
        .get(header::IF_NONE_MATCH)
        .and_then(|v| v.to_str().ok())
        == Some(etag.as_str())
    {
        *response.status_mut() = StatusCode::NOT_MODIFIED;
        return Ok(response);
    }
    let range_allowed = headers
        .get(header::IF_RANGE)
        .and_then(|v| v.to_str().ok())
        .is_none_or(|value| {
            value == etag
                || httpdate::parse_http_date(value).is_ok_and(|date| {
                    modified
                        .duration_since(std::time::UNIX_EPOCH)
                        .unwrap_or_default()
                        .as_secs()
                        <= date
                            .duration_since(std::time::UNIX_EPOCH)
                            .unwrap_or_default()
                            .as_secs()
                })
        });
    let range = byte_range(
        if range_allowed {
            headers.get(header::RANGE).and_then(|v| v.to_str().ok())
        } else {
            None
        },
        size,
    );
    let (start, length) = match range {
        ByteRange::Full => (0, size),
        ByteRange::Unsatisfiable => {
            *response.status_mut() = StatusCode::RANGE_NOT_SATISFIABLE;
            response.headers_mut().insert(
                header::CONTENT_RANGE,
                format!("bytes */{size}").parse().unwrap(),
            );
            return Ok(response);
        }
        ByteRange::Partial(start, end) => {
            *response.status_mut() = StatusCode::PARTIAL_CONTENT;
            response.headers_mut().insert(
                header::CONTENT_RANGE,
                format!("bytes {start}-{end}/{size}").parse().unwrap(),
            );
            (start, end - start + 1)
        }
    };
    response
        .headers_mut()
        .insert(header::CONTENT_LENGTH, length.to_string().parse().unwrap());
    if method != Method::HEAD {
        file.seek(std::io::SeekFrom::Start(start)).await?;
        *response.body_mut() = Body::from_stream(tokio_util::io::ReaderStream::with_capacity(
            file.take(length),
            64 * 1024,
        ));
    }
    Ok(response)
}
pub async fn original(
    State(state): State<AppState>,
    AxumPath(id): AxumPath<Uuid>,
    Query(ticket): Query<Ticket>,
    headers: HeaderMap,
    method: Method,
) -> ApiResult<Response> {
    let source = authorized_source(&state, id, Some(&ticket.ticket)).await?;
    let path = crate::catalog::roots::resolve_library(&state.config, Path::new(&source.path))
        .await
        .map_err(|_| ApiError(StatusCode::NOT_FOUND, "unavailable"))?;
    file_response(
        &path,
        &headers,
        method,
        FileBinding::Original(&source),
        &state,
    )
    .await
}
fn manifest_response(manifest: &str, ticket: &str, method: &Method) -> Response {
    let manifest = manifest
        .lines()
        .map(|line| {
            if line.starts_with('#') {
                line.replace(
                    "URI=\"init.mp4\"",
                    &format!("URI=\"init.mp4?ticket={ticket}\""),
                )
            } else if line.is_empty() {
                String::new()
            } else {
                format!("{line}?ticket={ticket}")
            }
        })
        .collect::<Vec<_>>()
        .join("\n");
    let size = manifest.len();
    let mut response = (
        [(header::CONTENT_TYPE, "application/vnd.apple.mpegurl")],
        if *method == Method::HEAD {
            String::new()
        } else {
            manifest
        },
    )
        .into_response();
    response
        .headers_mut()
        .insert(header::CONTENT_LENGTH, size.to_string().parse().unwrap());
    response
}
pub async fn hls(
    State(state): State<AppState>,
    AxumPath((id, asset)): AxumPath<(Uuid, String)>,
    Query(ticket): Query<Ticket>,
    headers: HeaderMap,
    method: Method,
) -> ApiResult<Response> {
    authorized_source(&state, id, Some(&ticket.ticket)).await?;
    if asset == "subtitles.vtt" {
        return Err(ApiError(StatusCode::NOT_FOUND, "unavailable"));
    }
    let Some(prepared) = cache::asset(&state, id, &asset).await? else {
        return Ok((
            StatusCode::SERVICE_UNAVAILABLE,
            [(header::RETRY_AFTER, "2")],
            Json(json!({"error":"media_preparing"})),
        )
            .into_response());
    };
    if asset.ends_with(".m3u8") {
        let manifest = cache::read_manifest(&state, &prepared).await?;
        return Ok(manifest_response(&manifest, &ticket.ticket, &method));
    }
    file_response(
        &prepared.path,
        &headers,
        method,
        FileBinding::Generated(&prepared),
        &state,
    )
    .await
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn range_semantics() {
        assert_eq!(byte_range(Some("bytes=0-9"), 100), ByteRange::Partial(0, 9));
        assert_eq!(
            byte_range(Some("bytes=-10"), 100),
            ByteRange::Partial(90, 99)
        );
        assert_eq!(
            byte_range(Some("bytes=90-"), 100),
            ByteRange::Partial(90, 99)
        );
        assert_eq!(
            byte_range(Some("bytes=100-"), 100),
            ByteRange::Unsatisfiable
        );
        assert_eq!(byte_range(Some("bytes=-0"), 100), ByteRange::Unsatisfiable);
        assert_eq!(byte_range(Some("bytes=0-1,4-5"), 100), ByteRange::Full);
    }
    #[test]
    fn planner_preserves_video() {
        let probe = json!({"streams":[{"codec_type":"video","codec_name":"h264","width":1920,"height":1080},{"codec_type":"audio","codec_name":"truehd"}],"format":{"format_name":"matroska","duration":"10"}});
        let caps = Capabilities {
            containers: vec!["mp4".into()],
            video_codecs: vec!["h264".into()],
            audio_codecs: vec!["aac".into()],
            ..Default::default()
        };
        let result = decide(&probe, &caps, Selection::default()).unwrap();
        assert_eq!(result.mode, "audio-transcode");
        assert_eq!(result.video_codec, "h264");
        assert!(
            result
                .reason_codes
                .contains(&"AUDIO_CODEC_UNSUPPORTED".into())
        );
    }
    #[test]
    fn software_output_fits_full_hd() {
        let wide = OutputLimits {
            width: 3840,
            height: 1600,
            video_bitrate: 20_000_000,
            audio_bitrate: 192_000,
            audio_channels: 2,
        }
        .bounded(1920, 1080);
        assert_eq!(
            (
                wide.width,
                wide.height,
                wide.video_bitrate,
                wide.audio_bitrate
            ),
            (1920, 800, 4_000_000, 192_000)
        );
        let small = OutputLimits {
            width: 1280,
            height: 720,
            video_bitrate: 4_000_000,
            audio_bitrate: 128_000,
            audio_channels: 2,
        }
        .bounded(1920, 1080);
        assert_eq!((small.width, small.height), (1280, 720));
    }
}
