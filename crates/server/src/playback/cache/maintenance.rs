use super::{active_consumers, admission, storage};
use crate::{AppState, jobs::Workload};
use anyhow::Result;
use uuid::Uuid;

pub async fn maintain(state: &AppState) -> Result<()> {
    let mut tx = state.db.begin().await?;
    admission::lock(&mut tx).await?;
    storage::validate(state, &mut tx)
        .await
        .map_err(|_| anyhow::anyhow!("Cache storage unavailable"))?;
    let legacy: Vec<Uuid> = sqlx::query_scalar(
        "SELECT directory FROM playback_cache_garbage ORDER BY directory LIMIT 64 FOR UPDATE",
    )
    .fetch_all(&mut *tx)
    .await?;
    for directory in legacy {
        storage::remove(
            state,
            &state
                .config
                .data_root
                .join("cache")
                .join(directory.to_string()),
        )
        .await?;
        sqlx::query("DELETE FROM playback_cache_garbage WHERE directory=$1")
            .bind(directory)
            .execute(&mut *tx)
            .await?;
    }
    let media_lane_free = lane_free(&mut tx, state, Workload::Playback).await?;
    let subtitle_lane_free = lane_free(&mut tx, state, Workload::Subtitles).await?;
    let cache = super::settings::load(state).await?;
    let mut used = super::allocation(&mut tx).await?.used;
    let mut free = storage::available(state).await?;
    let pressure = used > cache.max_bytes || free < cache.min_free_bytes;
    let candidates:Vec<(Uuid,String,i64,i64,bool)>=sqlx::query_as(sqlx::AssertSqlSafe(format!("SELECT c.id,c.state,c.budget_bytes,c.bytes,c.accessed_at<now()-make_interval(secs=>$1) FROM playback_artifacts c WHERE NOT {} AND (c.state<>'building' OR (c.kind='media' AND $2) OR (c.kind='subtitles' AND $4)) AND (c.state<>'ready' OR c.accessed_at<now()-make_interval(secs=>$1) OR $3) ORDER BY c.accessed_at,c.id LIMIT 64 FOR UPDATE OF c",active_consumers()))).bind(cache.retention_seconds as f64).bind(media_lane_free).bind(pressure).bind(subtitle_lane_free).fetch_all(&mut *tx).await?;
    for (id, status, budget, bytes, expired) in candidates {
        if status == "ready" && !expired && used <= cache.max_bytes && free >= cache.min_free_bytes
        {
            continue;
        }
        let path = state
            .config
            .data_root
            .join("cache")
            .join(state.server_id.to_string())
            .join(id.to_string());
        storage::remove(state, &path).await?;
        sqlx::query("DELETE FROM jobs WHERE kind='transcode' AND payload->>'artifact_id'=$1")
            .bind(id.to_string())
            .execute(&mut *tx)
            .await?;
        sqlx::query("DELETE FROM playback_artifacts WHERE id=$1")
            .bind(id)
            .execute(&mut *tx)
            .await?;
        used = used.saturating_sub(if matches!(status.as_str(), "ready" | "evicting") {
            bytes
        } else {
            bytes.max(budget)
        } as u64);
        free = storage::available(state).await?;
    }
    if media_lane_free && subtitle_lane_free {
        let root = state
            .config
            .data_root
            .join("cache")
            .join(state.server_id.to_string());
        if tokio::fs::try_exists(&root).await? {
            let root = crate::jobs::safe_path(&state.config.data_root, &root).await?;
            let known: Vec<Uuid> = sqlx::query_scalar("SELECT id FROM playback_artifacts")
                .fetch_all(&mut *tx)
                .await?;
            let known: std::collections::HashSet<_> = known.into_iter().collect();
            let mut entries = tokio::fs::read_dir(&root).await?;
            let mut removed = 0;
            while let Some(entry) = entries.next_entry().await? {
                if removed >= 64 {
                    break;
                }
                let Some(id) = entry
                    .file_name()
                    .to_str()
                    .and_then(|name| Uuid::parse_str(name).ok())
                else {
                    continue;
                };
                if !known.contains(&id) {
                    storage::remove(state, &entry.path()).await?;
                    removed += 1;
                }
            }
        }
    }
    tx.commit().await?;
    Ok(())
}

async fn lane_free(
    tx: &mut sqlx::Transaction<'_, sqlx::Postgres>,
    state: &AppState,
    workload: Workload,
) -> Result<bool> {
    Ok(
        sqlx::query_scalar("SELECT pg_try_advisory_xact_lock(hashtextextended($1,0))")
            .bind(format!("foxytail:{}:{workload:?}", state.config.schema))
            .fetch_one(&mut **tx)
            .await?,
    )
}
