use super::{models::*, store::*};
use crate::{
    AppState, auth,
    error::{ApiError, ApiResult},
};
use axum::{
    Json,
    extract::State,
    http::{HeaderMap, StatusCode},
};
use serde_json::json;
use uuid::Uuid;

#[derive(sqlx::FromRow)]
struct Planned {
    id: Uuid,
    occurrence_id: Uuid,
    resume_at: Option<chrono::DateTime<chrono::Utc>>,
}

#[utoipa::path(
    get,
    path = "/video-queues/current",
    operation_id = "get_video_queue",
    tag = "queues",
    summary = "Get the video queue",
    description = "Returns the caller's queue of episodes and videos.",
    responses((status = 200, description = "OK", body = VideoQueue)),
    extensions(("x-pureportal" = json!({"mcp": "excluded", "area": "playback", "reason": "Streams and sessions are for the caller's own player"})))
)]
pub async fn get(State(state): State<AppState>, headers: HeaderMap) -> ApiResult<Json<VideoQueue>> {
    let identity = auth::authenticate(&state, &headers).await?;
    let mut tx = state.db.begin().await?;
    let value = visible(&state, &mut tx, &identity).await?;
    tx.commit().await?;
    crate::api::response(value)
}

#[utoipa::path(
    put,
    path = "/video-queues/current",
    operation_id = "set_video_queue",
    tag = "queues",
    summary = "Replace the video queue",
    description = "Replaces the caller's queue of episodes and videos.",
    request_body=VideoQueueInput,
    responses((status = 200, description = "OK", body = VideoQueue)),
    extensions(("x-pureportal" = json!({"mcp": "excluded", "area": "playback", "reason": "Streams and sessions are for the caller's own player"})))
)]
pub async fn set(
    State(state): State<AppState>,
    headers: HeaderMap,
    Json(input): Json<VideoQueueInput>,
) -> ApiResult<Json<VideoQueue>> {
    let identity = auth::authenticate(&state, &headers).await?;
    let series = super::super::catalog::authorize(&state, &identity, input.series_id).await?;
    let selected = super::super::catalog::selection(
        &state,
        &identity,
        &series,
        input.order,
        input.order_id,
        input.order_revision,
    )
    .await?;
    let library = series["library_id"]
        .as_str()
        .unwrap()
        .parse::<Uuid>()
        .unwrap();
    let mut tx = state.db.begin().await?;
    let identity = lock(&mut tx, &identity).await?;
    super::super::catalog::authorize(&state, &identity, input.series_id).await?;
    if let Some(order) = selected.order_id {
        let revision: Option<i64> =
            sqlx::query_scalar("SELECT revision FROM tv_orders WHERE id=$1 FOR SHARE")
                .bind(order)
                .fetch_optional(&mut *tx)
                .await?;
        if revision != selected.revision {
            return Err(ApiError(StatusCode::CONFLICT, "episode_order_changed"));
        }
    }
    let previous = load(&mut tx, identity.profile_id).await?;
    let revision = previous.as_ref().map(|q| q.revision).unwrap_or(0);
    if revision != input.revision {
        return Err(ApiError(StatusCode::CONFLICT, "video_queue_changed"));
    }
    let planned = if input.shuffle {
        format!(
            "SELECT id,occurrence_id,NULL::timestamptz AS resume_at FROM (SELECT DISTINCT ON(item_id) id,occurrence_id FROM (SELECT e.id,e.occurrence_id,e.ordinal,{PLAYABLE_ITEM} AS item_id FROM ordered e WHERE NOT e.special OR e.id=$9) playable WHERE item_id IS NOT NULL ORDER BY item_id,(id=$9) DESC NULLS LAST,ordinal) entries ORDER BY (id=$9) DESC NULLS LAST,random() LIMIT 10001"
        )
    } else {
        format!(
            "SELECT id,occurrence_id,resume_at FROM (SELECT DISTINCT ON(COALESCE(item_id,id)) id,occurrence_id,resume_at,ordinal FROM (SELECT e.id,e.occurrence_id,e.resume_at,e.ordinal,{PLAYABLE_ITEM} AS item_id FROM ordered e WHERE (NOT e.watched AND NOT e.special) OR e.id=$9) wanted ORDER BY COALESCE(item_id,id),(id=$9) DESC NULLS LAST,ordinal) entries ORDER BY ordinal LIMIT 10001"
        )
    };
    let sql = format!("{} {planned}", super::super::catalog::ordered());
    let entries: Vec<Planned> = sqlx::query_as(sqlx::AssertSqlSafe(sql))
        .bind(identity.age_limit)
        .bind(identity.profile_id)
        .bind(identity.unlocked)
        .bind(input.series_id)
        .bind(None::<i32>)
        .bind(selected.basis.value())
        .bind(selected.order_id)
        .bind(selected.revision)
        .bind(input.start_episode_id)
        .fetch_all(&mut *tx)
        .await?;
    if entries.len() > 10000 {
        return Err(ApiError(StatusCode::CONFLICT, "video_queue_limit"));
    }
    super::super::catalog::confirm_revision(&state, &selected).await?;
    let position = match input.start_episode_id {
        Some(start) => entries
            .iter()
            .position(|e| e.id == start)
            .ok_or(ApiError(StatusCode::NOT_FOUND, "unavailable"))?,
        None => entries
            .iter()
            .enumerate()
            .filter_map(|(i, e)| e.resume_at.map(|time| (i, time)))
            .max_by_key(|(i, time)| (*time, std::cmp::Reverse(*i)))
            .map(|(i, _)| i)
            .unwrap_or(0),
    } as i32;
    if let Some(previous) = previous {
        cancel(&mut tx, &previous).await?;
    }
    sqlx::query("DELETE FROM tv_playback_queues WHERE profile_id=$1")
        .bind(identity.profile_id)
        .execute(&mut *tx)
        .await?;
    let id = Uuid::new_v4();
    let (order_id, order_revision) = if input.shuffle {
        (None, None)
    } else {
        (selected.order_id, selected.revision)
    };
    sqlx::query("INSERT INTO tv_playback_queues(profile_id,id,library_id,series_id,basis,order_id,order_revision,revision,completed,position,shuffled) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)").bind(identity.profile_id).bind(id).bind(library).bind(input.series_id).bind(selected.basis.value()).bind(order_id).bind(order_revision).bind(revision+1).bind(entries.is_empty()).bind(position).bind(input.shuffle).execute(&mut *tx).await?;
    let positions: Vec<_> = (0..entries.len() as i32).collect();
    let episodes: Vec<_> = entries.iter().map(|e| e.id).collect();
    let occurrences: Vec<_> = entries.iter().map(|e| e.occurrence_id).collect();
    sqlx::query("INSERT INTO tv_playback_queue_entries(queue_id,library_id,series_id,position,episode_id,occurrence_id) SELECT $1,$2,$3,u.position,u.episode_id,u.occurrence_id FROM UNNEST($4::integer[],$5::uuid[],$6::uuid[]) u(position,episode_id,occurrence_id)").bind(id).bind(library).bind(input.series_id).bind(positions).bind(episodes).bind(occurrences).execute(&mut *tx).await?;
    let value = visible(&state, &mut tx, &identity).await?;
    tx.commit().await?;
    crate::api::response(value)
}

#[utoipa::path(
    post,
    path = "/video-queues/claim",
    operation_id = "claim_video_queue",
    tag = "queues",
    summary = "Continue the video queue on this device",
    description = "Moves playback of the caller's video queue to this device.",
    request_body=VideoQueueClaim,
    responses((status = 200, description = "OK", body = VideoQueuePlayback)),
    extensions(("x-pureportal" = json!({"mcp": "excluded", "area": "playback", "reason": "Streams and sessions are for the caller's own player"})))
)]
pub async fn claim(
    State(state): State<AppState>,
    headers: HeaderMap,
    Json(input): Json<VideoQueueClaim>,
) -> ApiResult<Json<VideoQueuePlayback>> {
    let identity = auth::authenticate(&state, &headers).await?;
    let mut tx = state.db.begin().await?;
    let identity = lock(&mut tx, &identity).await?;
    let queue = load(&mut tx, identity.profile_id)
        .await?
        .ok_or(ApiError(StatusCode::NOT_FOUND, "unavailable"))?;
    if queue.id != input.queue_id || queue.revision != input.revision {
        return Err(ApiError(StatusCode::CONFLICT, "video_queue_changed"));
    }
    super::super::catalog::authorize(&state, &identity, queue.series_id).await?;
    if !check_order(&mut tx, &queue).await? {
        return Err(ApiError(StatusCode::CONFLICT, "video_queue_order_changed"));
    }
    let item = candidate(&mut tx, &queue, identity.profile_id, queue.position)
        .await?
        .and_then(|(_, item, _)| item);
    if queue.completed || item.is_none() {
        return Err(ApiError(StatusCode::CONFLICT, "video_queue_blocked"));
    }
    let available: bool = sqlx::query_scalar("SELECT available FROM libraries WHERE id=$1")
        .bind(queue.library_id)
        .fetch_one(&mut *tx)
        .await?;
    if !available {
        return Err(ApiError(StatusCode::CONFLICT, "video_queue_blocked"));
    }
    cancel(&mut tx, &queue).await?;
    let lease = Uuid::new_v4();
    sqlx::query("UPDATE tv_playback_queues SET lease_id=$2,owner_session=$3,playback_session=NULL,item_id=$4,fingerprint=NULL,revision=revision+1 WHERE profile_id=$1").bind(identity.profile_id).bind(lease).bind(identity.session_id).bind(item).execute(&mut *tx).await?;
    let value = visible(&state, &mut tx, &identity).await?;
    tx.commit().await?;
    crate::api::response(json!({"queue":value,"lease_id":lease,"item_id":item}))
}

#[utoipa::path(
    post,
    path = "/video-queues/attach",
    operation_id = "attach_video_queue",
    tag = "queues",
    summary = "Attach a playback session to the video queue",
    description = "Links a running playback session to the caller's video queue.",
    request_body=VideoQueueAttachment,
    responses((status = 200, description = "OK", body = VideoQueue)),
    extensions(("x-pureportal" = json!({"mcp": "excluded", "area": "playback", "reason": "Streams and sessions are for the caller's own player"})))
)]
pub async fn attach(
    State(state): State<AppState>,
    headers: HeaderMap,
    Json(input): Json<VideoQueueAttachment>,
) -> ApiResult<Json<VideoQueue>> {
    let identity = auth::authenticate(&state, &headers).await?;
    let mut tx = state.db.begin().await?;
    let identity = lock(&mut tx, &identity).await?;
    let queue = controlled(&mut tx, &identity, &input.control).await?;
    super::super::catalog::authorize(&state, &identity, queue.series_id).await?;
    if !check_order(&mut tx, &queue).await? {
        return Err(ApiError(StatusCode::CONFLICT, "video_queue_order_changed"));
    }
    let fingerprint:Option<String>=sqlx::query_scalar("SELECT f.fingerprint FROM playback_sessions p JOIN media_files f ON f.id=p.file_id WHERE p.id=$1 AND p.session_id=$2 AND p.profile_id=$3 AND f.item_id=$4 AND NOT p.cancelled AND p.expires_at>now() AND f.available").bind(input.playback_session_id).bind(identity.session_id).bind(identity.profile_id).bind(queue.item_id).fetch_optional(&mut *tx).await?;
    let fingerprint = fingerprint.ok_or(ApiError(
        StatusCode::CONFLICT,
        "video_queue_session_changed",
    ))?;
    sqlx::query("UPDATE tv_playback_queues SET playback_session=$2,fingerprint=$3,revision=revision+1 WHERE profile_id=$1").bind(identity.profile_id).bind(input.playback_session_id).bind(fingerprint).execute(&mut *tx).await?;
    let value = visible(&state, &mut tx, &identity).await?;
    tx.commit().await?;
    crate::api::response(value)
}

#[utoipa::path(
    post,
    path = "/video-queues/navigate",
    operation_id = "navigate_video_queue",
    tag = "queues",
    summary = "Move in the video queue",
    description = "Moves to the next, previous or a given entry of the caller's video queue.",
    request_body=VideoQueueAdvance,
    responses((status = 200, description = "OK", body = VideoQueuePlayback)),
    extensions(("x-pureportal" = json!({"mcp": "excluded", "area": "playback", "reason": "Streams and sessions are for the caller's own player"})))
)]
pub async fn navigate(
    State(state): State<AppState>,
    headers: HeaderMap,
    Json(input): Json<VideoQueueAdvance>,
) -> ApiResult<Json<VideoQueuePlayback>> {
    if !matches!(input.direction, -1 | 1) || (input.completed && input.direction != 1) {
        return Err(ApiError(
            StatusCode::BAD_REQUEST,
            "invalid_video_queue_action",
        ));
    }
    let identity = auth::authenticate(&state, &headers).await?;
    let mut tx = state.db.begin().await?;
    let identity = lock(&mut tx, &identity).await?;
    let queue = controlled(&mut tx, &identity, &input.control).await?;
    super::super::catalog::authorize(&state, &identity, queue.series_id).await?;
    if !check_order(&mut tx, &queue).await? {
        return Err(ApiError(StatusCode::CONFLICT, "video_queue_order_changed"));
    }
    if input.direction == -1 && queue.position == 0 {
        return Err(ApiError(StatusCode::CONFLICT, "video_queue_start"));
    }
    if input.completed {
        super::completion::verify(&state, &mut tx, &identity, &queue).await?;
    }
    cancel(&mut tx, &queue).await?;
    let target = if input.direction == 1 {
        following(&mut tx, &queue, identity.profile_id).await?
    } else {
        queue.position - 1
    };
    let selected: Option<i32> = if input.completed && !queue.shuffled {
        sqlx::query_scalar("SELECT q.position FROM tv_playback_queue_entries q WHERE q.queue_id=$1 AND q.position>=$2 AND NOT EXISTS(SELECT 1 FROM tv_episode_items m JOIN progress p ON p.item_id=m.item_id AND p.profile_id=$3 WHERE m.episode_id=q.episode_id AND p.watched) ORDER BY q.position LIMIT 1").bind(queue.id).bind(target).bind(identity.profile_id).fetch_optional(&mut *tx).await?
    } else {
        Some(target)
    };
    let mut position = selected.unwrap_or(queue.position);
    let next = match selected {
        Some(position) => candidate(&mut tx, &queue, identity.profile_id, position)
            .await?
            .map(|(_, item, _)| item),
        None => None,
    };
    let completed = next.is_none();
    if completed {
        position = queue.position;
    }
    sqlx::query("UPDATE tv_playback_queues SET position=$2,completed=$3,playback_session=NULL,fingerprint=NULL,item_id=$4,revision=revision+1 WHERE profile_id=$1").bind(identity.profile_id).bind(position).bind(completed).bind(next.flatten()).execute(&mut *tx).await?;
    let value = visible(&state, &mut tx, &identity).await?;
    tx.commit().await?;
    crate::api::response(
        json!({"queue":value,"lease_id":input.control.lease_id,"item_id":next.flatten()}),
    )
}
