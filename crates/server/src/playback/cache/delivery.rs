use super::{ARTIFACT_COLUMNS, Artifact, CachedAsset, admission, storage};
use crate::{
    AppState,
    error::{ApiError, ApiResult},
    jobs,
    media::file_revision,
};
use axum::http::StatusCode;
use std::path::PathBuf;
use tokio::io::AsyncReadExt;
use uuid::Uuid;

pub(in crate::playback) struct Asset {
    pub(in crate::playback) path: PathBuf,
    expected: CachedAsset,
    artifact: Artifact,
}

#[derive(sqlx::FromRow)]
struct AssetRecord {
    #[sqlx(flatten)]
    artifact: Artifact,
    expected: Option<sqlx::types::Json<CachedAsset>>,
}

pub(in crate::playback) async fn asset(
    state: &AppState,
    session: Uuid,
    name: &str,
) -> ApiResult<Option<Asset>> {
    if !storage::asset_name(name) {
        return Err(ApiError(StatusCode::NOT_FOUND, "unavailable"));
    }
    let record:Option<AssetRecord>=sqlx::query_as(sqlx::AssertSqlSafe(format!("SELECT {ARTIFACT_COLUMNS},CASE WHEN ca.name IS NULL THEN NULL ELSE jsonb_build_object('size',ca.size,'revision',ca.file_revision) END AS expected FROM playback_artifacts c LEFT JOIN playback_assets ca ON ca.artifact_id=c.id AND ca.name=$2 WHERE c.id=(SELECT CASE WHEN $2='subtitles.vtt' THEN subtitle_artifact_id ELSE artifact_id END FROM playback_sessions WHERE id=$1)"))).bind(session).bind(name).fetch_optional(&state.db).await?;
    let record = record.ok_or(ApiError(StatusCode::NOT_FOUND, "unavailable"))?;
    let artifact = record.artifact;
    if artifact.state == "failed" {
        return Err(ApiError(
            StatusCode::UNPROCESSABLE_ENTITY,
            match artifact.error_code.as_deref() {
                Some("cache_budget_exceeded") => "playback_cache_full",
                Some("encoder_version_mismatch") => "encoder_version_mismatch",
                Some("transcoding_disabled") => "transcoding_disabled",
                _ => "media_preparation_failed",
            },
        ));
    }
    if !matches!(artifact.state.as_str(), "ready" | "building") {
        return Ok(None);
    }
    let path = storage::directory(state, &artifact).join(name);
    if artifact.state == "building" && name == "init.mp4" {
        let manifest = storage::directory(state, &artifact).join("index.m3u8");
        let published = if let Ok(path) = jobs::safe_path(&state.config.data_root, &manifest).await
        {
            file_revision::capture(&path)
                .await
                .is_ok_and(|snapshot| snapshot.size > 0)
        } else {
            false
        };
        if !published {
            return Ok(None);
        }
    }
    if let Ok(path) = jobs::safe_path(&state.config.data_root, &path).await
        && let Ok(snapshot) = file_revision::capture(&path).await
    {
        let valid = snapshot.size > 0
            && (artifact.state == "building"
                || record.expected.as_ref().is_some_and(|expected| {
                    expected.size == snapshot.size && expected.revision == snapshot.revision
                }));
        if valid {
            sqlx::query("UPDATE playback_artifacts SET accessed_at=now() WHERE id=$1 AND accessed_at<now()-interval '30 seconds'").bind(artifact.id).execute(&state.db).await?;
            return Ok(Some(Asset {
                path,
                expected: CachedAsset {
                    size: snapshot.size,
                    revision: snapshot.revision,
                },
                artifact,
            }));
        }
    }
    if artifact.state == "ready" {
        if record.expected.is_none() {
            return Err(ApiError(StatusCode::NOT_FOUND, "unavailable"));
        }
        admission::regenerate(state, &artifact).await?;
    }
    Ok(None)
}

pub(in crate::playback) async fn open(
    state: &AppState,
    asset: &Asset,
) -> ApiResult<(tokio::fs::File, file_revision::Snapshot)> {
    if let Ok((file, snapshot)) = file_revision::open(&asset.path).await
        && snapshot.size == asset.expected.size
        && snapshot.revision == asset.expected.revision
    {
        return Ok((file, snapshot));
    }
    if asset.artifact.state == "ready" {
        admission::regenerate(state, &asset.artifact).await?;
    }
    Err(ApiError(StatusCode::SERVICE_UNAVAILABLE, "media_preparing"))
}

pub(in crate::playback) async fn read_manifest(
    state: &AppState,
    asset: &Asset,
) -> ApiResult<String> {
    let (file, snapshot) = open(state, asset).await?;
    let mut limited = file.take(8 * 1024 * 1024 + 1);
    let mut bytes = Vec::new();
    limited.read_to_end(&mut bytes).await?;
    if bytes.len() <= 8 * 1024 * 1024
        && file_revision::from_file(&limited.into_inner()).await? == snapshot
        && let Ok(text) = String::from_utf8(bytes)
    {
        return Ok(text);
    }
    if asset.artifact.state == "ready" {
        admission::regenerate(state, &asset.artifact).await?;
    }
    Err(ApiError(StatusCode::SERVICE_UNAVAILABLE, "media_preparing"))
}

pub(in crate::playback) fn prepared_seconds(manifest: &str) -> f64 {
    manifest
        .lines()
        .filter_map(|line| line.strip_prefix("#EXTINF:"))
        .filter_map(|value| value.split(',').next()?.trim().parse::<f64>().ok())
        .filter(|value| value.is_finite() && *value >= 0.)
        .sum()
}
