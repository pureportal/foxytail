use super::models::*;
use crate::{
    AppState, auth,
    error::{ApiError, ApiResult},
};
use axum::http::StatusCode;
use serde_json::{Value, json};
use sqlx::{Postgres, Transaction};
use uuid::Uuid;

pub(super) const PLAYABLE_ITEM: &str = "(SELECT m.item_id FROM tv_episode_items m JOIN items i ON i.id=m.item_id LEFT JOIN progress p ON p.item_id=i.id AND p.profile_id=$2 WHERE m.episode_id=e.id AND EXISTS(SELECT 1 FROM media_files f WHERE f.item_id=i.id AND f.available AND EXISTS(SELECT 1 FROM jsonb_array_elements(f.probe->'streams') s WHERE s->>'codec_type'='video' AND COALESCE(s->'disposition'->>'attached_pic','0')='0')) ORDER BY CASE WHEN p.position>0 AND NOT p.watched THEN p.updated_at END DESC NULLS LAST,i.title,i.id LIMIT 1)";

#[derive(sqlx::FromRow)]
pub(super) struct StoredQueue {
    pub id: Uuid,
    pub library_id: Uuid,
    pub series_id: Uuid,
    pub order_id: Option<Uuid>,
    pub order_revision: Option<i64>,
    pub revision: i64,
    pub position: i32,
    pub completed: bool,
    pub shuffled: bool,
    pub lease_id: Option<Uuid>,
    pub owner_session: Option<Uuid>,
    pub playback_session: Option<Uuid>,
    pub item_id: Option<Uuid>,
    pub fingerprint: Option<String>,
}
pub(super) async fn load(
    tx: &mut Transaction<'_, Postgres>,
    profile: Uuid,
) -> ApiResult<Option<StoredQueue>> {
    Ok(sqlx::query_as("SELECT id,library_id,series_id,order_id,order_revision,revision,position,completed,shuffled,lease_id,owner_session,playback_session,item_id,fingerprint FROM tv_playback_queues WHERE profile_id=$1 FOR UPDATE").bind(profile).fetch_optional(&mut **tx).await?)
}
pub(super) async fn lock(
    tx: &mut Transaction<'_, Postgres>,
    identity: &auth::Identity,
) -> ApiResult<auth::Identity> {
    sqlx::query("SELECT pg_advisory_xact_lock(hashtextextended(current_schema() || ':video-queue:' || $1,0))").bind(identity.profile_id.to_string()).execute(&mut **tx).await?;
    auth::session_identity(tx, identity.session_id, identity.profile_id).await
}
pub(super) async fn controlled(
    tx: &mut Transaction<'_, Postgres>,
    identity: &auth::Identity,
    control: &VideoQueueControl,
) -> ApiResult<StoredQueue> {
    let queue = load(tx, identity.profile_id)
        .await?
        .ok_or(ApiError(StatusCode::NOT_FOUND, "unavailable"))?;
    if queue.id != control.queue_id
        || queue.revision != control.revision
        || queue.lease_id != Some(control.lease_id)
        || queue.owner_session != Some(identity.session_id)
    {
        return Err(ApiError(StatusCode::CONFLICT, "video_queue_changed"));
    }
    Ok(queue)
}
pub(super) async fn check_order(
    tx: &mut Transaction<'_, Postgres>,
    queue: &StoredQueue,
) -> ApiResult<bool> {
    if let Some(id) = queue.order_id {
        let revision: Option<i64> =
            sqlx::query_scalar("SELECT revision FROM tv_orders WHERE id=$1 FOR SHARE")
                .bind(id)
                .fetch_optional(&mut **tx)
                .await?;
        return Ok(revision == queue.order_revision);
    }
    Ok(true)
}
pub(super) async fn candidate(
    tx: &mut Transaction<'_, Postgres>,
    queue: &StoredQueue,
    profile: Uuid,
    position: i32,
) -> ApiResult<Option<(Uuid, Option<Uuid>, bool)>> {
    let sql = format!(
        "SELECT e.id,{PLAYABLE_ITEM},EXISTS(SELECT 1 FROM tv_episode_items m JOIN progress p ON p.item_id=m.item_id AND p.profile_id=$2 WHERE m.episode_id=e.id AND p.watched) FROM tv_playback_queue_entries q JOIN tv_episodes e ON e.id=q.episode_id WHERE q.queue_id=$1 AND q.position=$3"
    );
    Ok(sqlx::query_as(sqlx::AssertSqlSafe(sql))
        .bind(queue.id)
        .bind(profile)
        .bind(position)
        .fetch_optional(&mut **tx)
        .await?)
}
pub(super) async fn following(
    tx: &mut Transaction<'_, Postgres>,
    queue: &StoredQueue,
    profile: Uuid,
) -> ApiResult<i32> {
    let target = queue.position + 1;
    if !queue.shuffled {
        return Ok(target);
    }
    let sql = format!(
        "SELECT q.position FROM tv_playback_queue_entries q JOIN tv_episodes e ON e.id=q.episode_id WHERE q.queue_id=$1 AND q.position>=$3 AND {PLAYABLE_ITEM} IS NOT NULL ORDER BY q.position LIMIT 1"
    );
    let playable: Option<i32> = sqlx::query_scalar(sqlx::AssertSqlSafe(sql))
        .bind(queue.id)
        .bind(profile)
        .bind(target)
        .fetch_optional(&mut **tx)
        .await?;
    Ok(playable.unwrap_or(target))
}
pub(super) async fn cancel(
    tx: &mut Transaction<'_, Postgres>,
    queue: &StoredQueue,
) -> ApiResult<()> {
    if let Some(id) = queue.playback_session {
        sqlx::query("UPDATE playback_sessions SET cancelled=true WHERE id=$1")
            .bind(id)
            .execute(&mut **tx)
            .await?;
    }
    Ok(())
}
async fn entry(
    tx: &mut Transaction<'_, Postgres>,
    episode: Uuid,
    item: Option<Uuid>,
) -> ApiResult<Value> {
    Ok(sqlx::query_scalar("SELECT jsonb_build_object('episode_id',e.id,'season',n.number,'number',e.number,'absolute_number',e.absolute_number,'title',(SELECT title FROM tv_episode_expectations WHERE episode_id=e.id ORDER BY CASE WHEN source_key='user' THEN 0 ELSE 1 END,source_key LIMIT 1),'air_date',(SELECT air_date FROM tv_episode_expectations WHERE episode_id=e.id ORDER BY CASE WHEN source_key='user' THEN 0 ELSE 1 END,source_key LIMIT 1),'item_id',$2::uuid) FROM tv_episodes e LEFT JOIN tv_seasons n ON n.id=e.season_id WHERE e.id=$1").bind(episode).bind(item).fetch_one(&mut **tx).await?)
}
pub(super) async fn visible(
    state: &AppState,
    tx: &mut Transaction<'_, Postgres>,
    identity: &auth::Identity,
) -> ApiResult<Value> {
    let stored = load(tx, identity.profile_id).await?;
    let revision = stored.as_ref().map(|q| q.revision).unwrap_or(0);
    let empty = || json!({"id":null,"revision":revision,"series":null,"position":0,"total":0,"status":"idle","reason":null,"current":null,"next":null});
    let Some(queue) = stored else {
        return Ok(empty());
    };
    let series = match super::super::catalog::authorize(state, identity, queue.series_id).await {
        Ok(series) => series,
        Err(ApiError(status, _)) if status == StatusCode::NOT_FOUND => return Ok(empty()),
        Err(error) => return Err(error),
    };
    let total: i64 =
        sqlx::query_scalar("SELECT count(*) FROM tv_playback_queue_entries WHERE queue_id=$1")
            .bind(queue.id)
            .fetch_one(&mut **tx)
            .await?;
    let valid_order = check_order(tx, &queue).await?;
    let current = match candidate(tx, &queue, identity.profile_id, queue.position).await? {
        Some((episode, item, _)) => Some(entry(tx, episode, item).await?),
        None => None,
    };
    let following = following(tx, &queue, identity.profile_id).await?;
    let next = match candidate(tx, &queue, identity.profile_id, following).await? {
        Some((episode, Some(item), _)) if !queue.completed => {
            Some(entry(tx, episode, Some(item)).await?)
        }
        _ => None,
    };
    let library_available: bool = sqlx::query_scalar("SELECT available FROM libraries WHERE id=$1")
        .bind(queue.library_id)
        .fetch_one(&mut **tx)
        .await?;
    let active:bool=sqlx::query_scalar("SELECT EXISTS(SELECT 1 FROM playback_sessions p JOIN sessions s ON s.id=p.session_id WHERE p.id=$1 AND NOT p.cancelled AND p.expires_at>now() AND NOT s.revoked AND s.expires_at>now())").bind(queue.playback_session).fetch_one(&mut **tx).await?;
    let reason = if !valid_order {
        Some("order_changed")
    } else if !library_available {
        Some("library_unavailable")
    } else if current.as_ref().is_none_or(|v| v["item_id"].is_null()) {
        Some("episode_unavailable")
    } else {
        None
    };
    let status = if queue.completed {
        "complete"
    } else if reason.is_some() {
        "blocked"
    } else if active {
        "playing"
    } else {
        "ready"
    };
    Ok(
        json!({"id":queue.id,"revision":queue.revision,"series":series,"position":queue.position,"total":total,"status":status,"reason":reason,"current":if queue.completed{None}else{current},"next":next}),
    )
}
