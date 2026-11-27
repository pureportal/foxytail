use super::{
    ARTIFACT_COLUMNS, Artifact, ArtifactKind, Generation, admission, consumer, engine, progress,
    storage, verify,
};
use crate::{
    AppState,
    playback::{Decision, subtitles},
};
use anyhow::{Result, ensure};
use std::{path::Path, time::Duration};
use tokio::io::AsyncReadExt;
use uuid::Uuid;

pub(super) const SEGMENT_OPTIONS: &str = "use_editlist=0";

pub(crate) async fn generate(state: &AppState, id: Uuid) -> Result<()> {
    let mut owned_generation = None;
    let outcome = prepare_and_build(state, id, &mut owned_generation).await;
    if outcome.is_err()
        && let Some(generation) = owned_generation
    {
        sqlx::query("UPDATE playback_artifacts SET state='failed',error_code=COALESCE(error_code,'media_preparation_failed') WHERE id=$1 AND generation=$2 AND state IN ('queued','building','failed')").bind(id).bind(generation).execute(&state.db).await?;
    }
    outcome
}

pub(crate) async fn fail_exhausted(connection: &mut sqlx::PgConnection) -> Result<()> {
    sqlx::query("UPDATE playback_artifacts a SET state='failed',error_code='media_preparation_failed' FROM jobs j WHERE a.state IN ('queued','building') AND j.idempotency_key='artifact:'||a.id::text AND j.state='failed'")
        .execute(connection)
        .await?;
    Ok(())
}

async fn prepare_and_build(
    state: &AppState,
    id: Uuid,
    owned_generation: &mut Option<Uuid>,
) -> Result<()> {
    engine::signature(state).await?;
    let mut tx = state.db.begin().await?;
    admission::lock(&mut tx).await?;
    let artifact: Option<Artifact> = sqlx::query_as(sqlx::AssertSqlSafe(format!(
        "SELECT {ARTIFACT_COLUMNS} FROM playback_artifacts WHERE id=$1 FOR UPDATE"
    )))
    .bind(id)
    .fetch_optional(&mut *tx)
    .await?;
    let Some(mut artifact) = artifact else {
        return Ok(());
    };
    if matches!(artifact.state.as_str(), "ready" | "evicting") {
        return Ok(());
    }
    *owned_generation = Some(artifact.generation);
    let Some((session, source)) = consumer(state, id).await? else {
        sqlx::query("UPDATE playback_artifacts SET state='failed',error_code='playback_abandoned' WHERE id=$1").bind(id).execute(&mut *tx).await?;
        tx.commit().await?;
        return Ok(());
    };
    let decision: sqlx::types::Json<Decision> =
        sqlx::query_scalar("SELECT plan FROM playback_sessions WHERE id=$1")
            .bind(session)
            .fetch_one(&state.db)
            .await?;
    let mode = artifact.kind.mode(&decision);
    if !super::generation_permitted(state, mode) {
        sqlx::query("UPDATE playback_artifacts SET state='failed',error_code='transcoding_disabled' WHERE id=$1").bind(id).execute(&mut *tx).await?;
        tx.commit().await?;
        anyhow::bail!("Video transcoding disabled");
    }
    if !engine::profile(state, mode)
        .await
        .is_ok_and(|signature| signature == artifact.engine_signature)
    {
        sqlx::query("UPDATE playback_artifacts SET state='failed',error_code='encoder_version_mismatch' WHERE id=$1").bind(id).execute(&mut *tx).await?;
        tx.commit().await?;
        anyhow::bail!("Encoder version mismatch");
    }
    let cache = super::settings::load(state).await?;
    let allocation = super::allocation(&mut tx).await?;
    let free = storage::available(state).await?;
    if artifact.budget_bytes as u64 > cache.max_bytes
        || allocation.used > cache.max_bytes
        || allocation.pending.saturating_add(cache.min_free_bytes) > free
    {
        sqlx::query("UPDATE playback_artifacts SET state='failed',error_code='cache_budget_exceeded' WHERE id=$1").bind(id).execute(&mut *tx).await?;
        tx.commit().await?;
        anyhow::bail!("Cache budget exceeded");
    }
    storage::validate(state, &mut tx)
        .await
        .map_err(|_| anyhow::anyhow!("Cache storage unavailable"))?;
    storage::remove(state, &storage::directory(state, &artifact)).await?;
    artifact.generation = Uuid::new_v4();
    artifact.bytes = 0;
    sqlx::query("DELETE FROM playback_assets WHERE artifact_id=$1")
        .bind(id)
        .execute(&mut *tx)
        .await?;
    sqlx::query("UPDATE playback_artifacts SET state='building',generation=$2,bytes=0,error_code=NULL WHERE id=$1").bind(id).bind(artifact.generation).execute(&mut *tx).await?;
    let directory = storage::prepare(state, &artifact).await?;
    tx.commit().await?;
    *owned_generation = Some(artifact.generation);
    let generation = Generation {
        id,
        generation: artifact.generation,
        session,
        source,
    };
    build(state, &artifact, &generation, &directory, &decision.0).await
}

async fn check_budget(state: &AppState, artifact: &Artifact, directory: &Path) -> Result<()> {
    let cache = super::settings::load(state).await?;
    let bytes = storage::measure(directory).await?;
    let free = storage::available(state).await?;
    let updated = sqlx::query(
        "UPDATE playback_artifacts SET bytes=$3 WHERE id=$1 AND generation=$2 AND state='building'",
    )
    .bind(artifact.id)
    .bind(artifact.generation)
    .bind(i64::try_from(bytes)?)
    .execute(&state.db)
    .await?;
    ensure!(
        updated.rows_affected() == 1,
        "Playback generation superseded"
    );
    if bytes > artifact.budget_bytes as u64
        || bytes > cache.max_bytes
        || free < cache.min_free_bytes
    {
        sqlx::query("UPDATE playback_artifacts SET error_code='cache_budget_exceeded' WHERE id=$1 AND generation=$2").bind(artifact.id).bind(artifact.generation).execute(&state.db).await?;
        anyhow::bail!("Cache budget exceeded");
    }
    Ok(())
}

async fn build(
    state: &AppState,
    artifact: &Artifact,
    generation: &Generation,
    directory: &Path,
    decision: &Decision,
) -> Result<()> {
    tracing::info!(artifact_id=%artifact.id, stage="source_verification", "Preparing playback");
    verify(state, generation).await?;
    let source_path =
        crate::catalog::roots::resolve_library(&state.config, Path::new(&generation.source.path))
            .await?;
    match artifact.kind {
        ArtifactKind::Media => {
            tracing::info!(artifact_id=%artifact.id, stage="encoding", "Preparing playback");
            render(
                state,
                artifact,
                generation,
                decision,
                &source_path,
                directory,
            )
            .await?;
        }
        ArtifactKind::Subtitles => {
            tracing::info!(artifact_id=%artifact.id, stage="subtitles", "Preparing playback");
            captions(state, generation, decision, &source_path, directory).await?;
        }
    }
    verify(state, generation).await?;
    check_budget(state, artifact, directory).await?;
    let (bytes, assets) = storage::inspect(directory).await?;
    match artifact.kind {
        ArtifactKind::Media => {
            let manifest = tokio::fs::read_to_string(directory.join("index.m3u8")).await?;
            ensure!(
                manifest.len() <= 8 * 1024 * 1024
                    && manifest.lines().any(|line| line == "#EXT-X-ENDLIST"),
                "Incomplete media manifest"
            );
            ensure!(
                assets.contains_key("init.mp4")
                    && manifest
                        .lines()
                        .filter(|line| !line.is_empty() && !line.starts_with('#'))
                        .all(|line| assets.contains_key(line)),
                "Incomplete media output"
            );
        }
        ArtifactKind::Subtitles => ensure!(
            assets.contains_key("subtitles.vtt"),
            "Missing subtitle output"
        ),
    }
    let mut tx = state.db.begin().await?;
    admission::lock(&mut tx).await?;
    let current: Option<Uuid> = sqlx::query_scalar("SELECT id FROM playback_artifacts WHERE id=$1 AND generation=$2 AND state='building' FOR UPDATE")
        .bind(artifact.id).bind(artifact.generation).fetch_optional(&mut *tx).await?;
    ensure!(current.is_some(), "Playback generation superseded");
    verify(state, generation).await?;
    let names: Vec<_> = assets.keys().cloned().collect();
    let sizes: Vec<_> = assets.values().map(|asset| asset.size).collect();
    let revisions: Vec<_> = assets
        .values()
        .map(|asset| asset.revision.clone())
        .collect();
    sqlx::query("INSERT INTO playback_assets(artifact_id,name,size,file_revision) SELECT $1,name,size,revision FROM unnest($2::text[],$3::bigint[],$4::text[]) AS asset(name,size,revision)").bind(artifact.id).bind(names).bind(sizes).bind(revisions).execute(&mut *tx).await?;
    let updated = sqlx::query("UPDATE playback_artifacts SET state='ready',bytes=$3,accessed_at=now(),error_code=NULL WHERE id=$1 AND generation=$2 AND state='building'").bind(artifact.id).bind(artifact.generation).bind(i64::try_from(bytes)?).execute(&mut *tx).await?;
    ensure!(
        updated.rows_affected() == 1,
        "Playback generation superseded"
    );
    tx.commit().await?;
    tracing::info!(artifact_id=%artifact.id, stage="ready", "Playback prepared");
    Ok(())
}

async fn captions(
    state: &AppState,
    generation: &Generation,
    decision: &Decision,
    source_path: &Path,
    directory: &Path,
) -> Result<()> {
    if let Some(index) = decision.subtitle_track {
        return subtitles::extract(
            state,
            generation,
            source_path,
            index,
            decision.subtitle_offset_ms,
            directory,
        )
        .await;
    }
    let path = crate::media::subtitles::session_source(
        state,
        generation.session,
        generation.source.id,
        source_path,
    )
    .await?
    .ok_or_else(|| anyhow::anyhow!("Subtitle source unavailable"))?;
    subtitles::extract(
        state,
        generation,
        &path,
        0,
        decision.subtitle_offset_ms,
        directory,
    )
    .await
}

const ENCODER_ERROR_TAIL: usize = 4096;

async fn error_tail(mut stderr: tokio::process::ChildStderr) -> String {
    let mut tail = Vec::new();
    let mut chunk = [0; 1024];
    while let Ok(count) = stderr.read(&mut chunk).await {
        if count == 0 {
            break;
        }
        tail.extend_from_slice(&chunk[..count]);
        if tail.len() > ENCODER_ERROR_TAIL {
            tail.drain(..tail.len() - ENCODER_ERROR_TAIL);
        }
    }
    String::from_utf8_lossy(&tail).into_owned()
}

async fn render(
    state: &AppState,
    artifact: &Artifact,
    generation: &Generation,
    decision: &Decision,
    source_path: &Path,
    dir: &Path,
) -> Result<()> {
    let mut command = tokio::process::Command::new(&state.config.ffmpeg);
    let tone_map = decision
        .reason_codes
        .iter()
        .any(|reason| reason == "HDR_TONE_MAPPING");
    let burn_in = decision
        .subtitle_burn_in
        .then_some(decision.video_track.zip(decision.subtitle_track))
        .flatten();
    let software_filters = tone_map || burn_in.is_some();
    if software_filters && state.config.encoder.as_deref() == Some("h264_vaapi") {
        command.args(["-vaapi_device", "/dev/dri/renderD128"]);
    }
    command
        .current_dir(dir)
        .kill_on_drop(true)
        .args(["-hide_banner", "-loglevel", "error", "-nostdin", "-y"])
        .args(["-progress", "pipe:1", "-stats_period", "2"])
        .args(crate::media::input::ARGUMENTS)
        .args(if decision.mode == "video-transcode" && !software_filters {
            crate::hardware::decode_arguments(
                state
                    .config
                    .encoder
                    .as_deref()
                    .unwrap_or(crate::hardware::SOFTWARE_ENCODER),
            )
        } else {
            &[]
        });
    if decision.start_position > 0. {
        command
            .arg("-ss")
            .arg(format!("{:.3}", decision.start_position));
    }
    command.arg("-i").arg(source_path);
    let encoder = state
        .config
        .encoder
        .as_deref()
        .unwrap_or(crate::hardware::SOFTWARE_ENCODER);
    if let Some((video, subtitle)) = burn_in {
        command
            .arg("-filter_complex")
            .arg(crate::hardware::burn_in_filter(
                encoder,
                &decision.output,
                tone_map,
                video,
                subtitle,
            ))
            .args(["-map", "[video]"]);
    } else if let Some(index) = decision.video_track {
        command.arg("-map").arg(format!("0:{index}"));
    }
    if let Some(index) = decision.audio_track {
        command.arg("-map").arg(format!("0:{index}"));
    }
    command.arg("-sn");
    if decision.mode == "video-transcode" {
        command
            .args(["-c:v", encoder, "-b:v"])
            .arg(decision.output.video_bitrate.to_string())
            .arg("-maxrate")
            .arg(decision.output.video_bitrate.to_string())
            .arg("-bufsize")
            .arg((decision.output.video_bitrate * 2).to_string());
        if burn_in.is_none() {
            command.arg("-vf").arg(if tone_map {
                crate::hardware::tone_map_filter(encoder, &decision.output)
            } else {
                crate::hardware::scale_filter(encoder, &decision.output)
            });
        }
        command.args(["-force_key_frames", "expr:gte(t,n_forced*6)"]);
        if tone_map {
            command.args([
                "-color_primaries",
                "bt709",
                "-color_trc",
                "bt709",
                "-colorspace",
                "bt709",
            ]);
        }
    } else {
        command.args(["-c:v", "copy"]);
        if decision.dolby_vision_removed() {
            command.args(["-bsf:v", "dovi_rpu=strip=1"]);
        }
    }
    if decision.mode != "video-transcode" && decision.start_position > 0. {
        command.args(["-copypriorss", "0"]);
    }
    if decision.audio_conversion {
        command
            .args(["-c:a", &decision.audio_codec, "-b:a"])
            .arg(decision.output.audio_bitrate.to_string())
            .arg("-ac")
            .arg(decision.output.audio_channels.to_string());
    } else {
        command.args(["-c:a", "copy"]);
    }
    command
        .args([
            "-f",
            "hls",
            "-hls_time",
            "6",
            "-hls_playlist_type",
            "event",
            "-hls_segment_type",
            "fmp4",
            "-hls_flags",
            "temp_file",
            "-hls_segment_options",
            SEGMENT_OPTIONS,
            "-hls_fmp4_init_filename",
            "init.mp4",
            "-hls_segment_filename",
        ])
        .arg("segment_%06d.m4s")
        .arg("index.m3u8")
        .stdout(std::process::Stdio::piped())
        .stderr(std::process::Stdio::piped());
    let mut child = command.spawn()?;
    if let Some(output) = child.stdout.take() {
        tokio::spawn(progress::follow(
            state.clone(),
            artifact.id,
            generation.generation,
            output,
        ));
    }
    let encoder_errors = child
        .stderr
        .take()
        .map(|stderr| tokio::spawn(error_tail(stderr)));
    let verification = async {
        loop {
            tokio::time::sleep(Duration::from_secs(1)).await;
            let result = async {
                verify(state, generation).await?;
                check_budget(state, artifact, dir).await
            }
            .await;
            if let Err(error) = result {
                break error;
            }
        }
    };
    tokio::select! {
        status = child.wait() => {
            let status = status?;
            if !status.success() {
                let detail = match encoder_errors {
                    Some(errors) => errors.await.unwrap_or_default(),
                    None => String::new(),
                };
                let detail = detail.replace(&source_path.display().to_string(), "<source>");
                tracing::warn!(artifact_id=%artifact.id, exit_code=?status.code(), detail=%detail, "Encoder failed");
                anyhow::bail!("Encoder failed");
            }
        }
        error = verification => return Err(error),
    }
    Ok(())
}
