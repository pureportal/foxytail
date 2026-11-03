use super::authorized_source;
use crate::{
    AppState,
    error::{ApiError, ApiResult},
};
use axum::{
    extract::{Path as AxumPath, Query, State},
    http::{StatusCode, header},
    response::{IntoResponse, Response},
};
use serde::Deserialize;
use std::{path::Path, process::Stdio, time::Duration};
use tokio::sync::Semaphore;
use uuid::Uuid;

const FRAME_WIDTH: u32 = 320;
const FRAME_TIMEOUT: Duration = Duration::from_secs(10);
static FRAME_SLOTS: Semaphore = Semaphore::const_new(2);

#[derive(Deserialize)]
pub struct PreviewQuery {
    ticket: String,
    at: f64,
}

#[utoipa::path(get, path = "/api/v1/playback/sessions/{id}/preview.jpg", operation_id = "playback_preview", tag = "playback", params(("id" = Uuid, Path), ("ticket" = String, Query), ("at" = f64, Query)), responses((status = 200, body = String, content_type = "image/jpeg"), (status = 503), (status = "default", body = crate::api::models::Error)), security(("ticket" = [])))]
pub async fn serve(
    State(state): State<AppState>,
    AxumPath(id): AxumPath<Uuid>,
    Query(query): Query<PreviewQuery>,
) -> ApiResult<Response> {
    if !query.at.is_finite() || query.at < 0. {
        return Err(ApiError(
            StatusCode::BAD_REQUEST,
            "invalid_preview_position",
        ));
    }
    let source = authorized_source(&state, id, Some(&query.ticket)).await?;
    let track: Option<i32> = sqlx::query_scalar(
        "SELECT (plan->>'video_track')::integer FROM playback_sessions WHERE id=$1",
    )
    .bind(id)
    .fetch_one(&state.db)
    .await?;
    let track = track.ok_or(ApiError(StatusCode::NOT_FOUND, "unavailable"))?;
    let path = crate::catalog::roots::resolve_library(&state.config, Path::new(&source.path))
        .await
        .map_err(|_| ApiError(StatusCode::NOT_FOUND, "unavailable"))?;
    let Ok(_slot) = FRAME_SLOTS.try_acquire() else {
        return Ok((
            StatusCode::SERVICE_UNAVAILABLE,
            [(header::RETRY_AFTER, "1")],
        )
            .into_response());
    };
    let frame = extract(&state, &path, track, query.at)
        .await
        .map_err(|error| {
            tracing::warn!(error_code = "preview_frame_failed", %error, "Preview frame failed");
            ApiError(StatusCode::NOT_FOUND, "unavailable")
        })?;
    Ok((
        [
            (header::CONTENT_TYPE, "image/jpeg"),
            (header::CACHE_CONTROL, "no-store"),
        ],
        frame,
    )
        .into_response())
}

async fn extract(state: &AppState, path: &Path, track: i32, at: f64) -> anyhow::Result<Vec<u8>> {
    let output = tokio::time::timeout(
        FRAME_TIMEOUT,
        tokio::process::Command::new(&state.config.ffmpeg)
            .kill_on_drop(true)
            .args(["-hide_banner", "-loglevel", "error", "-nostdin"])
            .args(["-threads", "2"])
            .args(crate::media::input::ARGUMENTS)
            .args(["-skip_frame", "nokey", "-noaccurate_seek"])
            .args(["-ss", &format!("{at:.3}")])
            .arg("-i")
            .arg(path)
            .arg("-map")
            .arg(format!("0:{track}"))
            .args(["-map_metadata", "-1", "-an", "-sn", "-frames:v", "1"])
            .args(["-vf", &format!("scale={FRAME_WIDTH}:-2")])
            .args(["-pix_fmt", "yuvj420p", "-c:v", "mjpeg", "-q:v", "6"])
            .args(["-threads", "2", "-f", "image2pipe", "pipe:1"])
            .stdin(Stdio::null())
            .output(),
    )
    .await??;
    anyhow::ensure!(output.status.success(), "Frame extraction failed");
    anyhow::ensure!(
        output.stdout.starts_with(b"\xff\xd8"),
        "No frame at position"
    );
    Ok(output.stdout)
}
