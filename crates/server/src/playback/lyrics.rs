use super::{Source, authorized_source};
use crate::{
    AppState, auth,
    error::{ApiError, ApiResult},
    media::lyrics::{MAX_BYTES, parse},
    music::models::Lyrics,
};
use axum::{
    Json,
    extract::{Path as AxumPath, State},
    http::{HeaderMap, StatusCode, header},
    response::{IntoResponse, Response},
};
use sha2::{Digest, Sha256};
use std::path::{Path, PathBuf};
use tokio::io::AsyncReadExt;
use uuid::Uuid;

async fn source_path(state: &AppState, source: &Source, root: &Path) -> ApiResult<PathBuf> {
    let path = crate::catalog::roots::resolve_library(&state.config, Path::new(&source.path))
        .await
        .map_err(|_| ApiError(StatusCode::NOT_FOUND, "unavailable"))?;
    if !path.starts_with(root) {
        return Err(ApiError(StatusCode::NOT_FOUND, "unavailable"));
    }
    let snapshot = crate::media::file_revision::capture(&path).await?;
    if snapshot.size != source.size || snapshot.revision != source.file_revision {
        return Err(ApiError(StatusCode::CONFLICT, "source_changed"));
    }
    Ok(path)
}

async fn sidecar(path: &Path, root: &Path) -> ApiResult<Option<Vec<u8>>> {
    let metadata = match tokio::fs::symlink_metadata(path).await {
        Ok(value) => value,
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => return Ok(None),
        Err(_) => return Err(ApiError(StatusCode::NOT_FOUND, "unavailable")),
    };
    if !metadata.is_file() || metadata.file_type().is_symlink() || !path.starts_with(root) {
        return Err(ApiError(StatusCode::NOT_FOUND, "unavailable"));
    }
    let mut options = tokio::fs::OpenOptions::new();
    options.read(true);
    #[cfg(unix)]
    options.custom_flags(libc::O_NOFOLLOW | libc::O_NONBLOCK);
    #[cfg(windows)]
    options.custom_flags(0x0020_0000);
    let file = options.open(path).await?;
    let before = crate::media::file_revision::from_file(&file).await?;
    if before.size == 0 || before.size > MAX_BYTES as i64 {
        return Err(ApiError(StatusCode::UNPROCESSABLE_ENTITY, "invalid_lyrics"));
    }
    let mut bytes = Vec::new();
    let mut limited = file.take(MAX_BYTES as u64 + 1);
    limited.read_to_end(&mut bytes).await?;
    let after = crate::media::file_revision::from_file(&limited.into_inner()).await?;
    if before != after || bytes.len() as i64 != after.size {
        return Err(ApiError(StatusCode::CONFLICT, "lyrics_changed"));
    }
    Ok(Some(bytes))
}

async fn content(path: &Path, root: &Path, source: &Source) -> ApiResult<Option<(Vec<u8>, bool)>> {
    for (extension, timed) in [("lrc", true), ("LRC", true), ("txt", false), ("TXT", false)] {
        if let Some(bytes) = sidecar(&path.with_extension(extension), root).await? {
            return Ok(Some((bytes, timed)));
        }
    }
    let tags = source.probe["format"]["tags"].as_object();
    let value = tags.into_iter().flatten().find_map(|(key, value)| {
        let key = key.to_ascii_lowercase();
        if key == "lyrics" || key == "unsyncedlyrics" || key.starts_with("lyrics-") {
            value
                .as_str()
                .filter(|text| !text.trim().is_empty())
                .map(|text| (text, key != "unsyncedlyrics"))
        } else {
            None
        }
    });
    let Some((value, may_be_timed)) = value else {
        return Ok(None);
    };
    if value.len() > MAX_BYTES {
        return Err(ApiError(StatusCode::UNPROCESSABLE_ENTITY, "invalid_lyrics"));
    }
    let timed = may_be_timed
        && value.lines().any(|line| {
            line.trim()
                .strip_prefix('[')
                .and_then(|line| line.split_once(']'))
                .is_some_and(|(tag, _)| {
                    tag.contains(':') && tag.as_bytes().first().is_some_and(u8::is_ascii_digit)
                })
        });
    Ok(Some((value.as_bytes().to_vec(), timed)))
}

#[utoipa::path(method(get, head), path="/api/v1/playback/sessions/{id}/lyrics", operation_id="playback_lyrics", tag="music", params(("id"=Uuid,Path)), responses((status=200,body=Option<Lyrics>),(status="default",body=crate::api::models::Error)), security(("bearer"=[]),("cookie"=[])))]
pub async fn get(
    State(state): State<AppState>,
    AxumPath(id): AxumPath<Uuid>,
    headers: HeaderMap,
) -> ApiResult<Response> {
    let identity = auth::authenticate(&state, &headers).await?;
    let (library, file): (Uuid, String) = sqlx::query_as("SELECT l.id,f.path FROM playback_sessions p JOIN media_files f ON f.id=p.file_id JOIN items i ON i.id=f.item_id JOIN libraries l ON l.id=i.library_id WHERE p.id=$1 AND p.session_id=$2 AND p.profile_id=$3 AND i.kind='music' AND NOT l.protected")
        .bind(id).bind(identity.session_id).bind(identity.profile_id).fetch_optional(&state.db).await?
        .ok_or(ApiError(StatusCode::NOT_FOUND,"unavailable"))?;
    let folders =
        crate::catalog::folders::of_library(&mut *state.db.acquire().await?, library).await?;
    let root = crate::catalog::folders::containing(&folders, Path::new(&file))
        .ok_or(ApiError(StatusCode::NOT_FOUND, "unavailable"))?
        .path
        .clone();
    let root = crate::catalog::roots::resolve_library(&state.config, Path::new(&root))
        .await
        .map_err(|_| ApiError(StatusCode::NOT_FOUND, "unavailable"))?;
    let source = authorized_source(&state, id, None).await?;
    let path = source_path(&state, &source, &root).await?;
    let selected = if let Some((bytes, timed)) = content(&path, &root, &source).await? {
        let lines = parse(&bytes, timed)
            .map_err(|_| ApiError(StatusCode::UNPROCESSABLE_ENTITY, "invalid_lyrics"))?;
        Some(Lyrics {
            file_id: source.id,
            source_fingerprint: source.fingerprint.clone(),
            fingerprint: hex::encode(Sha256::digest(&bytes)),
            timed,
            lines,
        })
    } else {
        None
    };
    authorized_source(&state, id, None).await?;
    source_path(&state, &source, &root).await?;
    Ok((
        [(header::CACHE_CONTROL, "private, no-store")],
        Json(selected),
    )
        .into_response())
}
