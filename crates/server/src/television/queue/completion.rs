use super::store::StoredQueue;
use crate::{
    AppState,
    auth::Identity,
    error::{ApiError, ApiResult},
};
use axum::http::StatusCode;
use serde_json::Value;
use sqlx::{Postgres, Transaction};
use std::path::Path;

#[derive(sqlx::FromRow)]
struct Evidence {
    position: f64,
    duration: f64,
    event_seq: i64,
    fingerprint: String,
    probe: Value,
    path: String,
    size: i64,
    file_revision: String,
}

pub(super) async fn verify(
    state: &AppState,
    tx: &mut Transaction<'_, Postgres>,
    identity: &Identity,
    queue: &StoredQueue,
) -> ApiResult<()> {
    let error = || ApiError(StatusCode::CONFLICT, "video_completion_unverified");
    let evidence: Option<Evidence> = sqlx::query_as("SELECT g.position,g.duration,p.event_seq,f.fingerprint,f.probe,f.path,f.size,f.file_revision FROM playback_sessions p JOIN media_files f ON f.id=p.file_id JOIN libraries l ON l.id=$5 JOIN progress g ON g.item_id=f.item_id AND g.profile_id=p.profile_id JOIN tv_episode_items m ON m.item_id=f.item_id JOIN tv_playback_queue_entries q ON q.episode_id=m.episode_id AND q.queue_id=$6 AND q.position=$7 WHERE p.id=$1 AND p.session_id=$2 AND p.profile_id=$3 AND f.item_id=$4 AND NOT p.cancelled AND p.expires_at>now() AND p.progress_revision=g.revision AND f.available AND l.available FOR UPDATE OF p,g")
        .bind(queue.playback_session).bind(identity.session_id).bind(identity.profile_id).bind(queue.item_id).bind(queue.library_id).bind(queue.id).bind(queue.position).fetch_optional(&mut **tx).await?;
    let evidence = evidence.ok_or_else(error)?;
    let actual = evidence.probe["format"]["duration"]
        .as_str()
        .and_then(|s| s.parse::<f64>().ok())
        .filter(|d| d.is_finite() && *d > 0.0)
        .ok_or_else(error)?;
    if evidence.event_seq < 1
        || !evidence.duration.is_finite()
        || !evidence.position.is_finite()
        || evidence.position < actual * 0.98
        || (evidence.duration - actual).abs() > actual.mul_add(0.02, 1.0)
        || Some(evidence.fingerprint) != queue.fingerprint
    {
        return Err(error());
    }
    let path = crate::catalog::roots::resolve_library(&state.config, Path::new(&evidence.path))
        .await
        .map_err(|_| error())?;
    let snapshot = crate::media::file_revision::capture(&path)
        .await
        .map_err(|_| error())?;
    if snapshot.size != evidence.size || snapshot.revision != evidence.file_revision {
        return Err(error());
    }
    sqlx::query("UPDATE progress SET watched=true,revision=revision+1,updated_at=now() WHERE profile_id=$1 AND item_id=$2")
        .bind(identity.profile_id).bind(queue.item_id).execute(&mut **tx).await?;
    Ok(())
}
