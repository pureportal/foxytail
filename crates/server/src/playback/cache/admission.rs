use super::{
    ARTIFACT_COLUMNS, Artifact, ArtifactKind, active_consumers, delivery, engine, generation,
    storage,
};
use crate::{
    AppState, auth,
    error::{ApiError, ApiResult},
    jobs,
    playback::{Decision, Source},
    security,
};
use axum::http::StatusCode;
use serde_json::json;
use sqlx::{Postgres, Transaction};
use uuid::Uuid;

struct ArtifactRequest {
    kind: ArtifactKind,
    key: String,
    signature: String,
    budget: i64,
    permitted: bool,
}

pub(in crate::playback) struct Request {
    media: Option<ArtifactRequest>,
    subtitles: Option<ArtifactRequest>,
}

#[derive(Default)]
pub(in crate::playback) struct Attachment {
    pub(in crate::playback) media: Option<Uuid>,
    pub(in crate::playback) subtitles: Option<Uuid>,
}

pub(in crate::playback) enum Admission {
    Attached(Attachment),
    Blocked(&'static str),
}

pub(in crate::playback) const CLEANUP: &str = "playback_cache_cleanup";
const SUBTITLE_BUDGET: i64 = 8 * 1024 * 1024;

pub(super) async fn lock(tx: &mut Transaction<'_, Postgres>) -> Result<(), sqlx::Error> {
    sqlx::query(
        "SELECT pg_advisory_xact_lock(hashtextextended(current_schema() || ':playback-cache',0))",
    )
    .execute(&mut **tx)
    .await?;
    Ok(())
}

fn media_budget(source_size: i64, plan: &Decision) -> ApiResult<i64> {
    if !plan.duration.is_finite() || plan.duration <= 0. || plan.duration > 604_800. {
        return Err(ApiError(
            StatusCode::UNPROCESSABLE_ENTITY,
            "invalid_media_duration",
        ));
    }
    let remaining = ((plan.duration - plan.start_position) / plan.duration).clamp(0., 1.);
    let bytes = remaining
        * if plan.mode == "video-transcode" {
            plan.duration * (plan.output.video_bitrate + plan.output.audio_bitrate) as f64 / 8.
                * 1.5
        } else {
            source_size as f64 * 1.25 + plan.duration * plan.output.audio_bitrate as f64 / 8. * 1.5
        }
        + 2_097_152.;
    if !bytes.is_finite() || bytes <= 0. || bytes >= i64::MAX as f64 {
        return Err(ApiError(
            StatusCode::UNPROCESSABLE_ENTITY,
            "invalid_media_duration",
        ));
    }
    Ok(bytes.ceil() as i64)
}

async fn signature(state: &AppState, mode: &str) -> ApiResult<String> {
    engine::profile(state, mode)
        .await
        .map_err(|_| ApiError(StatusCode::SERVICE_UNAVAILABLE, "encoder_unavailable"))
}

pub(in crate::playback) async fn request(
    state: &AppState,
    source: &Source,
    plan: &Decision,
    subtitle_hash: Option<&str>,
) -> ApiResult<Request> {
    let media = if plan.mode == "direct" {
        None
    } else {
        let signature = signature(state, &plan.mode).await?;
        Some(ArtifactRequest {
            kind: ArtifactKind::Media,
            key: media_key(source, plan, &signature, crate::billing::encoder(state)),
            signature,
            budget: media_budget(source.size, plan)?,
            permitted: super::generation_permitted(state, &plan.mode),
        })
    };
    let subtitles = if plan.text_subtitles() {
        let signature = signature(state, ArtifactKind::Subtitles.mode(plan)).await?;
        Some(ArtifactRequest {
            kind: ArtifactKind::Subtitles,
            key: subtitle_key(source, plan, &signature, subtitle_hash),
            signature,
            budget: SUBTITLE_BUDGET,
            permitted: true,
        })
    } else {
        None
    };
    Ok(Request { media, subtitles })
}

fn media_key(source: &Source, plan: &Decision, signature: &str, encoder: Option<&str>) -> String {
    let transform = match plan.mode.as_str() {
        "video-transcode" => json!([
            encoder.unwrap_or(crate::hardware::SOFTWARE_ENCODER),
            plan.output
        ]),
        "audio-transcode" => json!([plan.output.audio_bitrate, plan.output.audio_channels]),
        _ => serde_json::Value::Null,
    };
    security::digest(
        &json!([
            "media",
            generation::SEGMENT_OPTIONS,
            source.library_id,
            source.protected,
            source.fingerprint,
            signature,
            plan.mode,
            plan.video_codec,
            plan.audio_codec,
            plan.audio_conversion,
            plan.dolby_vision_removed(),
            plan.video_track,
            plan.audio_track,
            plan.subtitle_track.filter(|_| plan.subtitle_burn_in),
            plan.start_position,
            transform
        ])
        .to_string(),
    )
}

fn subtitle_key(
    source: &Source,
    plan: &Decision,
    signature: &str,
    subtitle_hash: Option<&str>,
) -> String {
    security::digest(
        &json!([
            "subtitles",
            source.library_id,
            source.protected,
            source.fingerprint,
            signature,
            plan.subtitle_track,
            subtitle_hash,
            plan.subtitle_offset_ms
        ])
        .to_string(),
    )
}

async fn capacity(
    tx: &mut Transaction<'_, Postgres>,
    state: &AppState,
    additional: i64,
    retained: &[Uuid],
) -> ApiResult<Option<&'static str>> {
    let cache = super::settings::load(state).await?;
    let super::Allocation { used, pending } = super::allocation(tx).await?;
    let free = storage::available(state)
        .await
        .map_err(|_| ApiError(StatusCode::SERVICE_UNAVAILABLE, "cache_storage_unavailable"))?;
    let quota = used.saturating_add(additional as u64) > cache.max_bytes;
    let disk = pending
        .saturating_add(additional as u64)
        .saturating_add(cache.min_free_bytes)
        > free;
    if !quota && !disk {
        return Ok(None);
    }
    let evicting: i64 = sqlx::query_scalar(
        "SELECT COALESCE(sum(bytes),0)::bigint FROM playback_artifacts WHERE state='evicting'",
    )
    .fetch_one(&mut **tx)
    .await?;
    let candidates:Vec<(Uuid,i64)>=sqlx::query_as(sqlx::AssertSqlSafe(format!("SELECT c.id,CASE WHEN c.state='ready' THEN c.bytes ELSE GREATEST(c.bytes,c.budget_bytes) END FROM playback_artifacts c WHERE c.state IN ('ready','failed','queued') AND c.id<>ALL($1) AND NOT {} ORDER BY c.accessed_at,c.id LIMIT 64 FOR UPDATE OF c",active_consumers()))).bind(retained).fetch_all(&mut **tx).await?;
    let needed = used
        .saturating_add(additional as u64)
        .saturating_sub(cache.max_bytes)
        .max(
            pending
                .saturating_add(additional as u64)
                .saturating_add(cache.min_free_bytes)
                .saturating_sub(free),
        );
    let mut reclaimed = evicting as u64;
    for (id, bytes) in candidates {
        if reclaimed >= needed {
            break;
        }
        sqlx::query("UPDATE playback_artifacts SET state='evicting' WHERE id=$1")
            .bind(id)
            .execute(&mut **tx)
            .await?;
        reclaimed = reclaimed.saturating_add(bytes as u64);
    }
    Ok(Some(if reclaimed > 0 {
        CLEANUP
    } else {
        "playback_cache_full"
    }))
}

pub(in crate::playback) async fn prepared_start(
    state: &AppState,
    owner: &auth::Identity,
    source: &Source,
    plan: &Decision,
    target: f64,
) -> ApiResult<Option<f64>> {
    let signature = signature(state, &plan.mode).await?;
    let key_from = |start: f64| {
        let mut candidate = plan.clone();
        candidate.start_position = start;
        media_key(
            source,
            &candidate,
            &signature,
            crate::billing::encoder(state),
        )
    };
    let complete: bool = sqlx::query_scalar(
        "SELECT EXISTS(SELECT 1 FROM playback_artifacts WHERE cache_key=$1 AND state='ready')",
    )
    .bind(key_from(0.))
    .fetch_one(&state.db)
    .await?;
    if complete {
        return Ok(Some(0.));
    }
    let continued: Vec<(Uuid, f64, String, String)> = sqlx::query_as("SELECT ps.id,(ps.plan->>'start_position')::float8,c.cache_key,c.state FROM playback_sessions ps JOIN playback_artifacts c ON c.id=ps.artifact_id WHERE ps.session_id=$1 AND ps.profile_id=$2 AND ps.file_id=$3 AND NOT ps.cancelled AND ps.expires_at>now() AND c.state IN ('ready','building') AND (ps.plan->>'start_position')::float8<=$4 ORDER BY 2 DESC,ps.id LIMIT 8")
        .bind(owner.session_id)
        .bind(owner.profile_id)
        .bind(source.id)
        .bind(target)
        .fetch_all(&state.db)
        .await?;
    for (session, start, key, status) in continued {
        if key != key_from(start) {
            continue;
        }
        if status == "ready" {
            return Ok(Some(start));
        }
        let prepared = match delivery::asset(state, session, "index.m3u8").await {
            Ok(Some(asset)) => delivery::read_manifest(state, &asset)
                .await
                .map(|manifest| delivery::prepared_seconds(&manifest))
                .unwrap_or(0.),
            _ => 0.,
        };
        if start + prepared >= target {
            return Ok(Some(start));
        }
    }
    Ok(None)
}

pub(in crate::playback) async fn claim(
    tx: &mut Transaction<'_, Postgres>,
    state: &AppState,
    source: &Source,
    request: &Request,
) -> ApiResult<Admission> {
    let mut attached = Attachment::default();
    if request.media.is_none() && request.subtitles.is_none() {
        return Ok(Admission::Attached(attached));
    }
    lock(tx).await?;
    storage::validate(state, tx).await?;
    for artifact in [&request.media, &request.subtitles].into_iter().flatten() {
        let kind = artifact.kind;
        let retained: Vec<Uuid> = attached
            .media
            .into_iter()
            .chain(attached.subtitles)
            .collect();
        let id = match claim_artifact(tx, state, source, artifact, &retained).await? {
            Ok(id) => id,
            Err(code) => return Ok(Admission::Blocked(code)),
        };
        match kind {
            ArtifactKind::Media => attached.media = Some(id),
            ArtifactKind::Subtitles => attached.subtitles = Some(id),
        }
    }
    Ok(Admission::Attached(attached))
}

async fn claim_artifact(
    tx: &mut Transaction<'_, Postgres>,
    state: &AppState,
    source: &Source,
    request: &ArtifactRequest,
    retained: &[Uuid],
) -> ApiResult<Result<Uuid, &'static str>> {
    let cache = super::settings::load(state).await?;
    let existing: Option<Artifact> = sqlx::query_as(sqlx::AssertSqlSafe(format!(
        "SELECT {ARTIFACT_COLUMNS} FROM playback_artifacts WHERE cache_key=$1 FOR UPDATE"
    )))
    .bind(&request.key)
    .fetch_optional(&mut **tx)
    .await?;
    if let Some(artifact) = existing {
        if artifact.state == "evicting" {
            return Ok(Err(CLEANUP));
        }
        sqlx::query("UPDATE playback_artifacts SET accessed_at=now() WHERE id=$1")
            .bind(artifact.id)
            .execute(&mut **tx)
            .await?;
        if artifact.state == "failed" {
            if !request.permitted {
                return Ok(Err("transcoding_disabled"));
            }
            if artifact.budget_bytes as u64 > cache.max_bytes {
                return Ok(Err("playback_cache_full"));
            }
            sqlx::query("UPDATE playback_artifacts SET state='queued',error_code=NULL WHERE id=$1")
                .bind(artifact.id)
                .execute(&mut **tx)
                .await?;
            enqueue(tx, &artifact, source.library_id).await?;
        }
        return Ok(Ok(artifact.id));
    }
    if !request.permitted {
        return Ok(Err("transcoding_disabled"));
    }
    if request.budget as u64 > cache.max_bytes {
        return Ok(Err("playback_cache_full"));
    }
    let pending: i64 = sqlx::query_scalar(
        "SELECT count(*) FROM playback_artifacts WHERE state IN ('queued','building','failed')",
    )
    .fetch_one(&mut **tx)
    .await?;
    if pending >= 64 {
        return Ok(Err("playback_capacity_full"));
    }
    if let Some(code) = capacity(tx, state, request.budget, retained).await? {
        return Ok(Err(code));
    }
    let artifact: Artifact = sqlx::query_as(sqlx::AssertSqlSafe(format!("INSERT INTO playback_artifacts(id,kind,library_id,cache_key,engine_signature,generation,budget_bytes) VALUES($1,$2,$3,$4,$5,$6,$7) RETURNING {ARTIFACT_COLUMNS}"))).bind(Uuid::new_v4()).bind(request.kind).bind(source.library_id).bind(&request.key).bind(&request.signature).bind(Uuid::new_v4()).bind(request.budget).fetch_one(&mut **tx).await?;
    enqueue(tx, &artifact, source.library_id).await?;
    Ok(Ok(artifact.id))
}

async fn enqueue(
    tx: &mut Transaction<'_, Postgres>,
    artifact: &Artifact,
    library: Uuid,
) -> Result<(), sqlx::Error> {
    jobs::enqueue_in(
        tx,
        "transcode",
        json!({"artifact_id":artifact.id,"library_id":library,"workload":artifact.kind.workload()}),
        format!("artifact:{}", artifact.id),
    )
    .await?;
    Ok(())
}

pub(super) async fn regenerate(state: &AppState, artifact: &Artifact) -> ApiResult<()> {
    let mut tx = state.db.begin().await?;
    lock(&mut tx).await?;
    let current: Option<String> = sqlx::query_scalar(
        "SELECT state FROM playback_artifacts WHERE id=$1 AND generation=$2 FOR UPDATE",
    )
    .bind(artifact.id)
    .bind(artifact.generation)
    .fetch_optional(&mut *tx)
    .await?;
    if current.as_deref() != Some("ready") {
        return Ok(());
    }
    if artifact.kind == ArtifactKind::Media {
        let mode: String = sqlx::query_scalar(
            "SELECT plan->>'mode' FROM playback_sessions WHERE artifact_id=$1 LIMIT 1",
        )
        .bind(artifact.id)
        .fetch_one(&mut *tx)
        .await?;
        if !super::generation_permitted(state, &mode) {
            return Err(ApiError(
                StatusCode::SERVICE_UNAVAILABLE,
                "transcoding_disabled",
            ));
        }
    }
    let additional = artifact.budget_bytes.saturating_sub(artifact.bytes).max(0);
    if let Some(code) = capacity(&mut tx, state, additional, &[artifact.id]).await? {
        tx.commit().await?;
        return Err(ApiError(StatusCode::SERVICE_UNAVAILABLE, code));
    }
    let library:Uuid=sqlx::query_scalar("UPDATE playback_artifacts SET state='queued',error_code=NULL WHERE id=$1 RETURNING library_id").bind(artifact.id).fetch_one(&mut *tx).await?;
    enqueue(&mut tx, artifact, library).await?;
    tx.commit().await?;
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::playback::{Capabilities, Selection, decide};

    fn source_and_plan() -> (Source, Decision) {
        let probe = json!({"format":{"format_name":"matroska","duration":"10"},"streams":[{"index":0,"codec_type":"video","codec_name":"h264","width":640,"height":360},{"index":1,"codec_type":"audio","codec_name":"aac"}]});
        let plan = decide(
            &probe,
            &Capabilities {
                containers: vec!["mp4".into()],
                video_codecs: vec!["h264".into()],
                audio_codecs: vec!["aac".into()],
                ..Default::default()
            },
            Selection::default(),
        )
        .unwrap();
        (
            Source {
                id: Uuid::new_v4(),
                path: "source.mkv".into(),
                probe,
                size: 100_000,
                fingerprint: security::digest("source"),
                file_revision: security::digest("revision"),
                library_id: Uuid::new_v4(),
                protected: false,
            },
            plan,
        )
    }

    #[test]
    fn media_keys_bind_content_scope_tracks_and_actual_transforms() {
        let (mut source, mut plan) = source_and_plan();
        let initial = media_key(&source, &plan, "engine", None);
        source.id = Uuid::new_v4();
        source.path = "identical-copy.mkv".into();
        source.file_revision = security::digest("replacement");
        assert_eq!(initial, media_key(&source, &plan, "engine", None));
        plan.output.width = 120;
        plan.output.video_bitrate = 100_000;
        assert_eq!(
            initial,
            media_key(&source, &plan, "engine", Some("h264_qsv"))
        );
        assert_ne!(initial, media_key(&source, &plan, "updated-engine", None));
        source.protected = true;
        assert_ne!(initial, media_key(&source, &plan, "engine", None));
        source.protected = false;
        source.library_id = Uuid::new_v4();
        assert_ne!(initial, media_key(&source, &plan, "engine", None));
        let scoped = media_key(&source, &plan, "engine", None);
        source.fingerprint = security::digest("changed-source");
        assert_ne!(scoped, media_key(&source, &plan, "engine", None));
        let content = media_key(&source, &plan, "engine", None);
        plan.audio_track = Some(2);
        assert_ne!(content, media_key(&source, &plan, "engine", None));
        let whole = media_key(&source, &plan, "engine", None);
        plan.start_position = 600.;
        assert_ne!(whole, media_key(&source, &plan, "engine", None));
        plan.start_position = 0.;
        let copied = media_key(&source, &plan, "engine", None);
        plan.audio_conversion = !plan.audio_conversion;
        assert_ne!(copied, media_key(&source, &plan, "engine", None));
        plan.audio_conversion = !plan.audio_conversion;
        plan.reason_codes.push("DOLBY_VISION_REMOVED".into());
        assert_ne!(copied, media_key(&source, &plan, "engine", None));
        plan.reason_codes.clear();
        plan.mode = "audio-transcode".into();
        let mixed = media_key(&source, &plan, "engine", None);
        plan.output.audio_channels = 6;
        assert_ne!(mixed, media_key(&source, &plan, "engine", None));
        plan.mode = "video-transcode".into();
        let encoded = media_key(&source, &plan, "engine", None);
        assert_ne!(
            encoded,
            media_key(&source, &plan, "engine", Some("h264_qsv"))
        );
        plan.output.width += 2;
        assert_ne!(encoded, media_key(&source, &plan, "engine", None));
    }

    #[test]
    fn text_subtitles_stay_out_of_media_keys_and_burned_in_tracks_stay_in() {
        let (source, mut plan) = source_and_plan();
        plan.mode = "video-transcode".into();
        let plain = media_key(&source, &plan, "engine", None);
        plan.subtitle_track = Some(3);
        plan.subtitle_offset_ms = 1000;
        assert_eq!(plain, media_key(&source, &plan, "engine", None));
        plan.subtitle_track = None;
        plan.subtitle_file_id = Some(Uuid::new_v4());
        assert_eq!(plain, media_key(&source, &plan, "engine", None));
        plan.subtitle_file_id = None;
        plan.subtitle_track = Some(3);
        plan.subtitle_burn_in = true;
        let burned = media_key(&source, &plan, "engine", None);
        assert_ne!(plain, burned);
        plan.subtitle_track = Some(4);
        assert_ne!(burned, media_key(&source, &plan, "engine", None));
    }

    #[test]
    fn subtitle_keys_bind_selected_caption_and_ignore_media_choices() {
        let (mut source, mut plan) = source_and_plan();
        plan.subtitle_track = Some(3);
        let track = subtitle_key(&source, &plan, "engine", None);
        plan.mode = "video-transcode".into();
        plan.audio_track = Some(2);
        plan.start_position = 600.;
        plan.output.width = 120;
        assert_eq!(track, subtitle_key(&source, &plan, "engine", None));
        plan.subtitle_track = Some(4);
        assert_ne!(track, subtitle_key(&source, &plan, "engine", None));
        plan.subtitle_track = Some(3);
        plan.subtitle_offset_ms = 1000;
        assert_ne!(track, subtitle_key(&source, &plan, "engine", None));
        plan.subtitle_offset_ms = 0;
        plan.subtitle_track = None;
        let caption = subtitle_key(&source, &plan, "engine", Some("caption-a"));
        assert_ne!(
            caption,
            subtitle_key(&source, &plan, "engine", Some("caption-b"))
        );
        assert_ne!(
            caption,
            subtitle_key(&source, &plan, "updated-engine", Some("caption-a"))
        );
        source.protected = true;
        assert_ne!(
            caption,
            subtitle_key(&source, &plan, "engine", Some("caption-a"))
        );
        source.protected = false;
        source.fingerprint = security::digest("changed-source");
        assert_ne!(
            caption,
            subtitle_key(&source, &plan, "engine", Some("caption-a"))
        );
        assert_ne!(
            media_key(&source, &plan, "engine", None),
            subtitle_key(&source, &plan, "engine", None)
        );
    }

    #[test]
    fn media_reservations_shrink_with_start_and_reject_unknown_durations() {
        let (_, mut plan) = source_and_plan();
        assert!(media_budget(100_000, &plan).unwrap() > 100_000);
        let whole = media_budget(100_000_000, &plan).unwrap();
        plan.start_position = plan.duration / 2.;
        assert!(media_budget(100_000_000, &plan).unwrap() < whole);
        plan.start_position = 0.;
        plan.mode = "video-transcode".into();
        for duration in [0., -1., f64::NAN, f64::INFINITY, 604_801.] {
            plan.duration = duration;
            assert_eq!(
                media_budget(100_000, &plan).unwrap_err().1,
                "invalid_media_duration"
            );
        }
    }
}
