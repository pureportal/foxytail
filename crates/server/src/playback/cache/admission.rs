use super::{ARTIFACT_COLUMNS, Artifact, active_consumers, engine, storage};
use crate::{
    AppState,
    error::{ApiError, ApiResult},
    jobs,
    playback::{Decision, Source},
    security,
};
use axum::http::StatusCode;
use serde_json::json;
use sqlx::{Postgres, Transaction};
use uuid::Uuid;

pub(in crate::playback) struct Request {
    key: String,
    signature: String,
    budget: i64,
    permitted: bool,
}

pub(in crate::playback) enum Admission {
    Attached(Uuid),
    Blocked(&'static str),
}

pub(super) async fn lock(tx: &mut Transaction<'_, Postgres>) -> Result<(), sqlx::Error> {
    sqlx::query(
        "SELECT pg_advisory_xact_lock(hashtextextended(current_schema() || ':playback-cache',0))",
    )
    .execute(&mut **tx)
    .await?;
    Ok(())
}

fn budget(source_size: i64, plan: &Decision) -> ApiResult<i64> {
    let captions = plan.subtitle_track.is_some() || plan.subtitle_file_id.is_some();
    let bytes = if plan.mode == "direct" {
        0.
    } else {
        if !plan.duration.is_finite() || plan.duration <= 0. || plan.duration > 604_800. {
            return Err(ApiError(
                StatusCode::UNPROCESSABLE_ENTITY,
                "invalid_media_duration",
            ));
        }
        let remaining = ((plan.duration - plan.start_position) / plan.duration).clamp(0., 1.);
        remaining
            * if plan.mode == "video-transcode" {
                plan.duration * (plan.output.video_bitrate + plan.output.audio_bitrate) as f64 / 8.
                    * 1.5
            } else {
                source_size as f64 * 1.25 + plan.duration * 192_000. / 8. * 1.5
            }
            + 2_097_152.
    } + if captions { 8_388_608. } else { 0. };
    if !bytes.is_finite() || bytes <= 0. || bytes >= i64::MAX as f64 {
        return Err(ApiError(
            StatusCode::UNPROCESSABLE_ENTITY,
            "invalid_media_duration",
        ));
    }
    Ok(bytes.ceil() as i64)
}

pub(in crate::playback) async fn request(
    state: &AppState,
    source: &Source,
    plan: &Decision,
    subtitle_hash: Option<&str>,
) -> ApiResult<Request> {
    let signature = engine::profile(state, &plan.mode)
        .await
        .map_err(|_| ApiError(StatusCode::SERVICE_UNAVAILABLE, "encoder_unavailable"))?;
    let key = cache_key(
        source,
        plan,
        &signature,
        state.config.encoder.as_deref(),
        subtitle_hash,
    );
    Ok(Request {
        key,
        signature,
        budget: budget(source.size, plan)?,
        permitted: super::generation_permitted(state, &plan.mode),
    })
}

fn cache_key(
    source: &Source,
    plan: &Decision,
    signature: &str,
    encoder: Option<&str>,
    subtitle_hash: Option<&str>,
) -> String {
    let transform = match plan.mode.as_str() {
        "video-transcode" => json!([
            encoder.unwrap_or(crate::hardware::SOFTWARE_ENCODER),
            plan.output
        ]),
        "audio-transcode" => json!([plan.output.audio_bitrate]),
        _ => serde_json::Value::Null,
    };
    security::digest(
        &json!([
            source.library_id,
            source.protected,
            source.fingerprint,
            signature,
            plan.mode,
            plan.video_codec,
            plan.audio_codec,
            plan.video_track,
            plan.audio_track,
            plan.subtitle_track,
            subtitle_hash,
            plan.subtitle_offset_ms,
            plan.start_position,
            transform
        ])
        .to_string(),
    )
}

async fn capacity(
    tx: &mut Transaction<'_, Postgres>,
    state: &AppState,
    additional: i64,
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
    let candidates:Vec<(Uuid,i64)>=sqlx::query_as(sqlx::AssertSqlSafe(format!("SELECT c.id,CASE WHEN c.state='ready' THEN c.bytes ELSE GREATEST(c.bytes,c.budget_bytes) END FROM playback_artifacts c WHERE c.state IN ('ready','failed','queued') AND NOT {} ORDER BY c.accessed_at,c.id LIMIT 64 FOR UPDATE OF c",active_consumers()))).fetch_all(&mut **tx).await?;
    let needed = used
        .saturating_add(additional as u64)
        .saturating_sub(cache.max_bytes)
        .max(
            pending
                .saturating_add(additional as u64)
                .saturating_add(cache.min_free_bytes)
                .saturating_sub(free),
        );
    let mut reclaimed = 0u64;
    for (id, bytes) in candidates {
        sqlx::query("UPDATE playback_artifacts SET state='evicting' WHERE id=$1")
            .bind(id)
            .execute(&mut **tx)
            .await?;
        reclaimed = reclaimed.saturating_add(bytes as u64);
        if reclaimed >= needed {
            break;
        }
    }
    Ok(Some(if reclaimed > 0 {
        "playback_cache_cleanup"
    } else {
        "playback_cache_full"
    }))
}

pub(in crate::playback) async fn complete_from_start(
    state: &AppState,
    source: &Source,
    plan: &Decision,
    subtitle_hash: Option<&str>,
) -> ApiResult<bool> {
    let signature = engine::profile(state, &plan.mode)
        .await
        .map_err(|_| ApiError(StatusCode::SERVICE_UNAVAILABLE, "encoder_unavailable"))?;
    let mut whole = plan.clone();
    whole.start_position = 0.;
    let key = cache_key(
        source,
        &whole,
        &signature,
        state.config.encoder.as_deref(),
        subtitle_hash,
    );
    Ok(sqlx::query_scalar(
        "SELECT EXISTS(SELECT 1 FROM playback_artifacts WHERE cache_key=$1 AND state='ready')",
    )
    .bind(key)
    .fetch_one(&state.db)
    .await?)
}

pub(in crate::playback) async fn claim(
    tx: &mut Transaction<'_, Postgres>,
    state: &AppState,
    source: &Source,
    request: Request,
) -> ApiResult<Admission> {
    lock(tx).await?;
    let cache = super::settings::load(state).await?;
    storage::validate(state, tx).await?;
    let existing: Option<Artifact> = sqlx::query_as(sqlx::AssertSqlSafe(format!(
        "SELECT {ARTIFACT_COLUMNS} FROM playback_artifacts WHERE cache_key=$1 FOR UPDATE"
    )))
    .bind(&request.key)
    .fetch_optional(&mut **tx)
    .await?;
    if let Some(artifact) = existing {
        if artifact.state == "evicting" {
            return Ok(Admission::Blocked("playback_cache_cleanup"));
        }
        sqlx::query("UPDATE playback_artifacts SET accessed_at=now() WHERE id=$1")
            .bind(artifact.id)
            .execute(&mut **tx)
            .await?;
        if artifact.state == "failed" {
            if !request.permitted {
                return Ok(Admission::Blocked("transcoding_disabled"));
            }
            if artifact.budget_bytes as u64 > cache.max_bytes {
                return Ok(Admission::Blocked("playback_cache_full"));
            }
            sqlx::query("UPDATE playback_artifacts SET state='queued',error_code=NULL WHERE id=$1")
                .bind(artifact.id)
                .execute(&mut **tx)
                .await?;
            enqueue(tx, artifact.id, source.library_id).await?;
        }
        return Ok(Admission::Attached(artifact.id));
    }
    if !request.permitted {
        return Ok(Admission::Blocked("transcoding_disabled"));
    }
    if request.budget as u64 > cache.max_bytes {
        return Ok(Admission::Blocked("playback_cache_full"));
    }
    let pending: i64 = sqlx::query_scalar(
        "SELECT count(*) FROM playback_artifacts WHERE state IN ('queued','building','failed')",
    )
    .fetch_one(&mut **tx)
    .await?;
    if pending >= 64 {
        return Ok(Admission::Blocked("playback_capacity_full"));
    }
    if let Some(code) = capacity(tx, state, request.budget).await? {
        return Ok(Admission::Blocked(code));
    }
    let id = Uuid::new_v4();
    sqlx::query("INSERT INTO playback_artifacts(id,library_id,cache_key,engine_signature,generation,budget_bytes) VALUES($1,$2,$3,$4,$5,$6)").bind(id).bind(source.library_id).bind(request.key).bind(request.signature).bind(Uuid::new_v4()).bind(request.budget).execute(&mut **tx).await?;
    enqueue(tx, id, source.library_id).await?;
    Ok(Admission::Attached(id))
}

async fn enqueue(
    tx: &mut Transaction<'_, Postgres>,
    artifact: Uuid,
    library: Uuid,
) -> Result<(), sqlx::Error> {
    jobs::enqueue_in(
        tx,
        "transcode",
        json!({"artifact_id":artifact,"library_id":library}),
        format!("artifact:{artifact}"),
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
    let additional = artifact.budget_bytes.saturating_sub(artifact.bytes).max(0);
    if let Some(code) = capacity(&mut tx, state, additional).await? {
        tx.commit().await?;
        return Err(ApiError(StatusCode::SERVICE_UNAVAILABLE, code));
    }
    let library:Uuid=sqlx::query_scalar("UPDATE playback_artifacts SET state='queued',error_code=NULL WHERE id=$1 RETURNING library_id").bind(artifact.id).fetch_one(&mut *tx).await?;
    enqueue(&mut tx, artifact.id, library).await?;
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
    fn keys_bind_content_scope_tracks_captions_and_actual_transforms() {
        let (mut source, mut plan) = source_and_plan();
        let initial = cache_key(&source, &plan, "engine", None, None);
        source.id = Uuid::new_v4();
        source.path = "identical-copy.mkv".into();
        source.file_revision = security::digest("replacement");
        assert_eq!(initial, cache_key(&source, &plan, "engine", None, None));
        plan.output.width = 120;
        plan.output.video_bitrate = 100_000;
        assert_eq!(
            initial,
            cache_key(&source, &plan, "engine", Some("h264_qsv"), None)
        );
        assert_ne!(
            initial,
            cache_key(&source, &plan, "updated-engine", None, None)
        );
        source.protected = true;
        assert_ne!(initial, cache_key(&source, &plan, "engine", None, None));
        source.protected = false;
        source.library_id = Uuid::new_v4();
        assert_ne!(initial, cache_key(&source, &plan, "engine", None, None));
        let scoped = cache_key(&source, &plan, "engine", None, None);
        source.fingerprint = security::digest("changed-source");
        assert_ne!(scoped, cache_key(&source, &plan, "engine", None, None));
        let content = cache_key(&source, &plan, "engine", None, None);
        plan.audio_track = Some(2);
        assert_ne!(content, cache_key(&source, &plan, "engine", None, None));
        let caption = cache_key(&source, &plan, "engine", None, Some("caption-a"));
        assert_ne!(
            caption,
            cache_key(&source, &plan, "engine", None, Some("caption-b"))
        );
        plan.subtitle_offset_ms = 1000;
        assert_ne!(
            caption,
            cache_key(&source, &plan, "engine", None, Some("caption-a"))
        );
        let whole = cache_key(&source, &plan, "engine", None, None);
        plan.start_position = 600.;
        assert_ne!(whole, cache_key(&source, &plan, "engine", None, None));
        plan.start_position = 0.;
        plan.mode = "video-transcode".into();
        let encoded = cache_key(&source, &plan, "engine", None, None);
        assert_ne!(
            encoded,
            cache_key(&source, &plan, "engine", Some("h264_qsv"), None)
        );
        plan.output.width += 2;
        assert_ne!(encoded, cache_key(&source, &plan, "engine", None, None));
    }

    #[test]
    fn reservations_bound_media_and_caption_output_and_reject_unknown_durations() {
        let (_, mut plan) = source_and_plan();
        assert!(budget(100_000, &plan).unwrap() > 100_000);
        let whole = budget(100_000_000, &plan).unwrap();
        plan.start_position = plan.duration / 2.;
        assert!(budget(100_000_000, &plan).unwrap() < whole);
        plan.start_position = 0.;
        plan.mode = "direct".into();
        plan.subtitle_track = Some(2);
        assert_eq!(budget(100_000, &plan).unwrap(), 8_388_608);
        plan.mode = "video-transcode".into();
        for duration in [0., -1., f64::NAN, f64::INFINITY, 604_801.] {
            plan.duration = duration;
            assert_eq!(
                budget(100_000, &plan).unwrap_err().1,
                "invalid_media_duration"
            );
        }
    }
}
