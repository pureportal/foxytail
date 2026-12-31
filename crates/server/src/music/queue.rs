use crate::{
    AppState,
    api::models::MusicQueue,
    auth::{self, Identity},
    catalog::ACCESS,
    error::{ApiError, ApiResult},
};
use axum::{
    Json,
    extract::State,
    http::{HeaderMap, StatusCode},
};
use serde::{Deserialize, Serialize};
use sqlx::{PgConnection, Postgres, Transaction};
use uuid::Uuid;
mod navigation;
pub mod tracks;
use navigation::apply;

#[derive(Deserialize, utoipa::ToSchema)]
#[schema(rename_all = "camelCase")]
#[serde(deny_unknown_fields)]
pub struct QueueInput {
    revision: i64,
    #[schema(max_items = 10000)]
    items: Vec<Uuid>,
    position: i32,
    #[schema(max_length = 20)]
    repeat_mode: String,
    shuffle: bool,
}

#[derive(Deserialize, utoipa::ToSchema)]
#[serde(tag = "type", rename_all = "snake_case", deny_unknown_fields)]
pub enum Navigation {
    Advance {
        direction: i32,
        ended: bool,
    },
    Select {
        position: i32,
    },
    Repeat {
        #[schema(max_length = 20)]
        mode: String,
    },
    Shuffle {
        enabled: bool,
    },
}

#[derive(Deserialize, utoipa::ToSchema)]
#[schema(rename_all = "camelCase")]
#[serde(deny_unknown_fields)]
pub struct NavigateInput {
    revision: i64,
    action: Navigation,
}

#[derive(Serialize, utoipa::ToSchema)]
#[schema(rename_all = "camelCase")]
pub struct NavigationResult {
    pub queue: MusicQueue,
    #[schema(required = true)]
    pub item_id: Option<Uuid>,
}

async fn visible(connection: &mut PgConnection, identity: &Identity) -> ApiResult<MusicQueue> {
    let sql = format!(
        "SELECT jsonb_build_object('revision',q.revision,'items',coalesce(tracks.items,'[]'::jsonb),'position',least(tracks.before,greatest(tracks.total-1,0)),'repeat_mode',q.repeat_mode,'shuffle',q.shuffle,'updated_at',q.updated_at) FROM music_queues q CROSS JOIN LATERAL (SELECT jsonb_agg(track ORDER BY ordinal) items,count(*) FILTER(WHERE ordinal-1<q.position) before,count(*) total FROM unnest(q.items) WITH ORDINALITY AS entries(track,ordinal) JOIN items i ON i.id=track JOIN libraries l ON l.id=i.library_id WHERE {ACCESS} AND i.kind='music' AND NOT l.protected) tracks WHERE q.profile_id=$2"
    );
    let queue: Option<serde_json::Value> = sqlx::query_scalar(sqlx::AssertSqlSafe(sql))
        .bind(identity.age_limit)
        .bind(identity.profile_id)
        .bind(identity.unlocked)
        .fetch_optional(connection)
        .await?;
    match queue {
        Some(queue) => serde_json::from_value(queue)
            .map_err(|_| ApiError(StatusCode::INTERNAL_SERVER_ERROR, "invalid_queue")),
        None => Ok(MusicQueue {
            revision: 0,
            items: Vec::new(),
            position: 0,
            repeat_mode: "off".into(),
            shuffle: false,
            updated_at: None,
        }),
    }
}

async fn current(
    tx: &mut Transaction<'_, Postgres>,
    identity: &Identity,
    revision: i64,
) -> ApiResult<(Identity, MusicQueue)> {
    sqlx::query("SELECT pg_advisory_xact_lock(hashtextextended($1,0))")
        .bind(format!("music_queue:{}", identity.profile_id))
        .execute(&mut **tx)
        .await?;
    let fresh = auth::session_identity(tx, identity.session_id, identity.profile_id).await?;
    let queue = visible(tx, &fresh).await?;
    if revision < 0 || queue.revision != revision {
        return Err(ApiError(StatusCode::CONFLICT, "queue_changed"));
    }
    Ok((fresh, queue))
}

async fn save(
    tx: &mut Transaction<'_, Postgres>,
    identity: &Identity,
    queue: &MusicQueue,
) -> ApiResult<MusicQueue> {
    super::validate_tracks_in(tx, identity, &queue.items).await?;
    sqlx::query("INSERT INTO music_queues(profile_id,items,position,repeat_mode,shuffle,revision) VALUES($1,$2,$3,$4,$5,1) ON CONFLICT(profile_id) DO UPDATE SET items=$2,position=$3,repeat_mode=$4,shuffle=$5,revision=music_queues.revision+1,updated_at=now()")
        .bind(identity.profile_id).bind(&queue.items).bind(queue.position).bind(&queue.repeat_mode).bind(queue.shuffle).execute(&mut **tx).await?;
    visible(tx, identity).await
}

#[utoipa::path(
    get,
    path = "/music-queues/current",
    operation_id = "get_music_queue",
    tag = "queues",
    summary = "Get the music queue",
    description = "Returns the caller's music queue and the position in it.",
    responses((status = 200, description = "OK", body = MusicQueue)),
    extensions(("x-pureportal" = json!({"mcp": "excluded", "area": "playback", "reason": "Streams and sessions are for the caller's own player"})))
)]
pub async fn get(State(state): State<AppState>, headers: HeaderMap) -> ApiResult<Json<MusicQueue>> {
    let identity = auth::authenticate(&state, &headers).await?;
    let mut connection = state.db.acquire().await?;
    Ok(Json(visible(&mut connection, &identity).await?))
}

#[utoipa::path(
    put,
    path = "/music-queues/current",
    operation_id = "set_music_queue",
    tag = "queues",
    summary = "Replace the music queue",
    description = "Replaces the caller's music queue.",
    request_body=QueueInput,
    responses((status = 200, description = "OK", body = MusicQueue)),
    extensions(("x-pureportal" = json!({"mcp": "excluded", "area": "playback", "reason": "Streams and sessions are for the caller's own player"})))
)]
pub async fn set(
    State(state): State<AppState>,
    headers: HeaderMap,
    Json(input): Json<QueueInput>,
) -> ApiResult<Json<MusicQueue>> {
    let identity = auth::authenticate(&state, &headers).await?;
    if input.items.len() > 10000
        || input.position < 0
        || (input.items.is_empty() && input.position != 0)
        || (!input.items.is_empty() && input.position as usize >= input.items.len())
        || !matches!(input.repeat_mode.as_str(), "off" | "all" | "one")
    {
        return Err(ApiError(StatusCode::BAD_REQUEST, "invalid_queue"));
    }
    let mut tx = state.db.begin().await?;
    let (identity, _) = current(&mut tx, &identity, input.revision).await?;
    let queue = MusicQueue {
        revision: input.revision,
        items: input.items,
        position: input.position,
        repeat_mode: input.repeat_mode,
        shuffle: input.shuffle,
        updated_at: None,
    };
    let queue = save(&mut tx, &identity, &queue).await?;
    tx.commit().await?;
    Ok(Json(queue))
}

#[utoipa::path(
    post,
    path = "/music-queues/navigate",
    operation_id = "navigate_music_queue",
    tag = "queues",
    summary = "Move in the music queue",
    description = "Moves to the next, previous or a given track of the caller's music queue.",
    request_body=NavigateInput,
    responses((status = 200, description = "OK", body = NavigationResult)),
    extensions(("x-pureportal" = json!({"mcp": "excluded", "area": "playback", "reason": "Streams and sessions are for the caller's own player"})))
)]
pub async fn navigate(
    State(state): State<AppState>,
    headers: HeaderMap,
    Json(input): Json<NavigateInput>,
) -> ApiResult<Json<NavigationResult>> {
    let identity = auth::authenticate(&state, &headers).await?;
    let mut tx = state.db.begin().await?;
    let (identity, mut queue) = current(&mut tx, &identity, input.revision).await?;
    let item_id = apply(&mut queue, &input.action, &mut rand::rng())?;
    let queue = save(&mut tx, &identity, &queue).await?;
    tx.commit().await?;
    Ok(Json(NavigationResult { queue, item_id }))
}
