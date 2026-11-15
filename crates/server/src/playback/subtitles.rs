use super::cache::{self, Generation};
use super::{FileBinding, Ticket, authorized_source, file_response};
use crate::{
    AppState,
    error::{ApiError, ApiResult},
    jobs,
};
use axum::{
    Json,
    extract::{Path as AxumPath, Query, State},
    http::{HeaderMap, Method, StatusCode, header},
    response::{IntoResponse, Response},
};
use serde_json::json;
use std::{path::Path, time::Duration};
use tokio::io::AsyncReadExt;
use uuid::Uuid;

const MAX_SUBTITLE_BYTES: u64 = 8 * 1024 * 1024;
const EXTRACTION_LIMIT: Duration = Duration::from_secs(30 * 60);
const UNAVAILABLE_TRACK: &[u8] = b"WEBVTT\n";

#[utoipa::path(method(get, head), path = "/api/v1/playback/sessions/{id}/subtitles.vtt", operation_id = "playback_subtitles", tag = "playback", params(("id" = Uuid, Path), ("ticket" = String, Query), ("Range" = Option<String>, Header)), responses((status = 200, body = String, content_type = "text/vtt"), (status = 206, body = String, content_type = "text/vtt"), (status = 503), (status = "default", body = crate::api::models::Error)), security(("ticket" = [])))]
pub async fn serve(
    State(state): State<AppState>,
    AxumPath(id): AxumPath<Uuid>,
    Query(ticket): Query<Ticket>,
    headers: HeaderMap,
    method: Method,
) -> ApiResult<Response> {
    let source = authorized_source(&state, id, Some(&ticket.ticket)).await?;
    crate::media::subtitles::session_source(&state, id, source.id, Path::new(&source.path))
        .await
        .map_err(|_| ApiError(StatusCode::NOT_FOUND, "unavailable"))?;
    let selected: bool = sqlx::query_scalar(
        "SELECT (plan->>'subtitle_track' IS NOT NULL AND plan->>'subtitle_burn_in' IS DISTINCT FROM 'true' AND plan->>'subtitle_embedded' IS DISTINCT FROM 'true') OR subtitle_file_id IS NOT NULL FROM playback_sessions WHERE id=$1",
    )
    .bind(id)
    .fetch_one(&state.db)
    .await?;
    if !selected {
        return Err(ApiError(StatusCode::NOT_FOUND, "unavailable"));
    }
    let Some(prepared) = cache::asset(&state, id, "subtitles.vtt").await? else {
        return Ok((
            StatusCode::SERVICE_UNAVAILABLE,
            [(header::RETRY_AFTER, "1")],
            Json(json!({"error":"media_preparing"})),
        )
            .into_response());
    };
    let mut response = file_response(
        &prepared.path,
        &headers,
        method,
        FileBinding::Generated(&prepared),
        &state,
    )
    .await?;
    response.headers_mut().insert(
        header::CONTENT_TYPE,
        "text/vtt; charset=utf-8".parse().unwrap(),
    );
    Ok(response)
}

pub(super) async fn extract(
    state: &AppState,
    generation: &Generation,
    source: &Path,
    index: u32,
    offset_ms: i32,
    directory: &Path,
) -> anyhow::Result<()> {
    let directory = jobs::safe_path(&state.config.data_root, directory).await?;
    let bytes = match extracted_track(state, generation, source, index, offset_ms).await {
        Ok(bytes) => bytes,
        Err(error) => {
            cache::verify(state, generation).await?;
            tracing::warn!(error_code = "subtitle_extraction_failed", cause = %error, "Subtitle unavailable");
            UNAVAILABLE_TRACK.to_vec()
        }
    };
    let temporary = directory.join(format!("{}.vtt.tmp", Uuid::new_v4()));
    tokio::fs::write(&temporary, &bytes).await?;
    tokio::fs::rename(&temporary, directory.join("subtitles.vtt")).await?;
    Ok(())
}

async fn extracted_track(
    state: &AppState,
    generation: &Generation,
    source: &Path,
    index: u32,
    offset_ms: i32,
) -> anyhow::Result<Vec<u8>> {
    let bytes = if crate::media::subtitles::codec(source) == Some("webvtt") {
        tokio::time::timeout(Duration::from_secs(60), async {
            let mut bytes = Vec::new();
            let (file, snapshot) = crate::media::file_revision::open(source).await?;
            let mut limited = file.take(MAX_SUBTITLE_BYTES + 1);
            limited.read_to_end(&mut bytes).await?;
            anyhow::ensure!(
                crate::media::file_revision::from_file(&limited.into_inner()).await? == snapshot,
                "Subtitle source changed"
            );
            anyhow::ensure!(
                bytes.len() as u64 <= MAX_SUBTITLE_BYTES,
                "Subtitle output exceeds limit"
            );
            Ok::<_, anyhow::Error>(bytes)
        })
        .await??
    } else {
        ffmpeg_output(state, generation, source, index).await?
    };
    cache::verify(state, generation).await?;
    let media = &generation.source;
    crate::media::subtitles::session_source(
        state,
        generation.session,
        media.id,
        Path::new(&media.path),
    )
    .await?;
    let bytes = crate::media::subtitles::webvtt::shift(&bytes, offset_ms)?;
    anyhow::ensure!(
        bytes.len() as u64 <= MAX_SUBTITLE_BYTES,
        "Subtitle output exceeds limit"
    );
    Ok(bytes)
}

async fn ffmpeg_output(
    state: &AppState,
    generation: &Generation,
    source: &Path,
    index: u32,
) -> anyhow::Result<Vec<u8>> {
    let mut child = tokio::process::Command::new(&state.config.ffmpeg)
        .kill_on_drop(true)
        .args(["-hide_banner", "-loglevel", "error", "-nostdin"])
        .args(crate::media::input::ARGUMENTS)
        .arg("-i")
        .arg(source)
        .arg("-map")
        .arg(format!("0:{index}"))
        .args(["-vn", "-an", "-dn"])
        .args(["-c:s", "webvtt", "-f", "webvtt", "pipe:1"])
        .stdout(std::process::Stdio::piped())
        .stderr(std::process::Stdio::null())
        .spawn()?;
    let stdout = child
        .stdout
        .take()
        .ok_or_else(|| anyhow::anyhow!("Subtitle output unavailable"))?;
    let operation = async {
        let mut bytes = Vec::new();
        stdout
            .take(MAX_SUBTITLE_BYTES + 1)
            .read_to_end(&mut bytes)
            .await?;
        anyhow::ensure!(
            bytes.len() as u64 <= MAX_SUBTITLE_BYTES,
            "Subtitle output exceeds limit"
        );
        anyhow::ensure!(child.wait().await?.success(), "Subtitle extraction failed");
        anyhow::ensure!(bytes.starts_with(b"WEBVTT"), "Invalid subtitle output");
        Ok::<_, anyhow::Error>(bytes)
    };
    tokio::pin!(operation);
    let deadline = tokio::time::sleep(EXTRACTION_LIMIT);
    tokio::pin!(deadline);
    let verification = async {
        loop {
            tokio::time::sleep(Duration::from_secs(1)).await;
            if let Err(error) = cache::verify(state, generation).await {
                break error;
            }
        }
    };
    tokio::select! {
        output = &mut operation => output,
        _ = &mut deadline => Err(anyhow::anyhow!("Subtitle extraction timed out")),
        error = verification => Err(error)
    }
}
