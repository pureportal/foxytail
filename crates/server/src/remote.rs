use crate::{
    AppState, auth,
    error::{ApiError, ApiResult},
};
use axum::{
    Json,
    extract::{Path, Query, State},
    http::{Extensions, HeaderMap, StatusCode},
};
use chrono::{DateTime, Utc};
use models::{
    PlaybackCommand, ReceiverPlayback, ReceiverPresence, ReceiverReport, RemoteCommands,
    RemoteReceiver,
};
use pureportal_api::cursor::Page;
use serde_json::{Value, json};
use std::{
    net::IpAddr,
    time::{Duration, Instant},
};
use uuid::Uuid;

pub mod models;
pub(crate) mod network;

const RECEIVE_WINDOW: Duration = Duration::from_secs(15);
const RECEIVE_INTERVAL: Duration = Duration::from_millis(500);
const COMMANDS_PER_MINUTE: i64 = 240;
const AVAILABLE_RECEIVER: &str = "r.last_seen>clock_timestamp()-interval '40 seconds' AND s.device AND NOT s.revoked AND NOT s.locked AND s.expires_at>clock_timestamp() AND s.id<>$1 AND ($3 OR s.account_id=$2 OR EXISTS(SELECT 1 FROM shared_device_viewers v WHERE v.session_id=s.id AND v.account_id=$2))";

#[utoipa::path(
    get,
    path = "/remote-receivers",
    operation_id = "list_playback_devices",
    tag = "remote",
    summary = "List devices that can play",
    description = "Lists the household's TVs, phones and computers that are open and can be controlled remotely right now, with what each one is playing. Use one with `control_playback`.",
    params(crate::api::Pagination),
    responses((status = 200, description = "OK", body = Page<RemoteReceiver>)),
    extensions(("x-pureportal" = json!({"mcp": "tool", "area": "playback", "synonyms": ["tv", "cast", "devices", "players", "where to play"]})))
)]
pub async fn receivers(
    State(state): State<AppState>,
    headers: HeaderMap,
    extensions: Extensions,
    Query(page): Query<crate::api::Pagination>,
) -> ApiResult<Json<Page<RemoteReceiver>>> {
    let identity = auth::authenticate(&state, &headers).await?;
    let caller = network::client_address(&headers, &extensions);
    let query = format!(
        "SELECT r.session_id AS id,r.name,r.address,CASE WHEN NOT r.playback_protected OR $4 THEN r.playback END AS playback,r.playback_at,clock_timestamp() AS server_time FROM remote_receivers r JOIN sessions s ON s.id=r.session_id WHERE {AVAILABLE_RECEIVER}"
    );
    let rows: Vec<ReceiverRow> = sqlx::query_as(sqlx::AssertSqlSafe(query))
        .bind(identity.session_id)
        .bind(identity.account_id)
        .bind(identity.admin)
        .bind(identity.unlocked)
        .fetch_all(&state.db)
        .await?;
    let mut receivers: Vec<RemoteReceiver> = rows
        .into_iter()
        .map(|row| RemoteReceiver {
            id: row.id,
            name: row.name,
            local: caller
                .zip(
                    row.address
                        .and_then(|address| address.parse::<IpAddr>().ok()),
                )
                .is_some_and(|(caller, receiver)| network::same_network(caller, receiver)),
            playback: row
                .playback
                .map(|playback| playback.0.after(row.server_time - row.playback_at)),
        })
        .collect();
    receivers.sort_by_cached_key(|receiver| (!receiver.local, receiver.name.to_lowercase()));
    Ok(Json(page.apply(receivers, |receiver| receiver.id)?))
}

#[derive(sqlx::FromRow)]
struct ReceiverRow {
    id: Uuid,
    name: String,
    address: Option<String>,
    playback: Option<sqlx::types::Json<ReceiverPlayback>>,
    playback_at: DateTime<Utc>,
    server_time: DateTime<Utc>,
}

#[utoipa::path(
    post,
    path = "/remote-receivers/{id}/commands",
    operation_id = "control_playback",
    tag = "remote",
    summary = "Play or control playback on a device",
    description = "Sends a command to a device from `list_playback_devices`: play a movie, a series, a book, a list of tracks or any library title, or pause, resume, seek, skip, change the volume, the episode, the audio or the subtitles, or stop playback. Find titles with `search_library`.",
    params(("id" = Uuid, Path)),
    request_body = PlaybackCommand,
    responses((status = 200, description = "OK", body = PlaybackCommand)),
    extensions(("x-pureportal" = json!({"mcp": "tool", "area": "playback", "synonyms": ["play", "cast", "pause", "stop", "seek", "volume", "next episode", "subtitles"]})))
)]
pub async fn send(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(id): Path<Uuid>,
    Json(PlaybackCommand { command }): Json<PlaybackCommand>,
) -> ApiResult<Json<PlaybackCommand>> {
    let identity = auth::authenticate(&state, &headers).await?;
    command.validate()?;
    auth::throttle(
        &state,
        &format!("remote_send:{}", identity.session_id),
        COMMANDS_PER_MINUTE,
    )
    .await?;
    let payload = serde_json::to_value(&command)
        .map_err(|_| ApiError(StatusCode::BAD_REQUEST, "invalid_remote_command"))?;
    let mut tx = state.db.begin().await?;
    sqlx::query(
        "DELETE FROM remote_commands WHERE receiver_id=$1 AND created_at<clock_timestamp()-interval '30 seconds'",
    )
    .bind(id)
    .execute(&mut *tx)
    .await?;
    let query = format!(
        "INSERT INTO remote_commands(receiver_id,sender_session_id,command) SELECT r.session_id,$1,$5 FROM remote_receivers r JOIN sessions s ON s.id=r.session_id WHERE r.session_id=$4 AND {AVAILABLE_RECEIVER}"
    );
    let queued = sqlx::query(sqlx::AssertSqlSafe(query))
        .bind(identity.session_id)
        .bind(identity.account_id)
        .bind(identity.admin)
        .bind(id)
        .bind(payload)
        .execute(&mut *tx)
        .await?
        .rows_affected();
    if queued == 0 {
        return Err(ApiError(StatusCode::NOT_FOUND, "receiver_unavailable"));
    }
    tx.commit().await?;
    Ok(Json(PlaybackCommand { command }))
}

#[utoipa::path(
    post,
    path = "/remote-receivers",
    operation_id = "receive_remote_commands",
    tag = "remote",
    summary = "Wait for remote commands",
    description = "Announces the calling device as a remote playback receiver and returns the commands sent to it.",
    request_body = ReceiverPresence,
    responses((status = 200, description = "OK", body = RemoteCommands)),
    extensions(("x-pureportal" = json!({"mcp": "excluded", "area": "playback", "reason": "Called by the playing device itself"})))
)]
pub async fn receive(
    State(state): State<AppState>,
    headers: HeaderMap,
    extensions: Extensions,
    Json(presence): Json<ReceiverPresence>,
) -> ApiResult<Json<RemoteCommands>> {
    let identity = auth::authenticate(&state, &headers).await?;
    let name = models::validate_name(&presence.name)?;
    let address = network::client_address(&headers, &extensions).map(|address| address.to_string());
    let registered = sqlx::query(
        "INSERT INTO remote_receivers(session_id,name,address,last_seen) SELECT s.id,$2,$3,clock_timestamp() FROM sessions s WHERE s.id=$1 AND s.device ON CONFLICT(session_id) DO UPDATE SET name=excluded.name,address=excluded.address,last_seen=excluded.last_seen",
    )
    .bind(identity.session_id)
    .bind(name)
    .bind(address)
    .execute(&state.db)
    .await?
    .rows_affected();
    if registered == 0 {
        return Err(ApiError(StatusCode::FORBIDDEN, "device_required"));
    }
    let deadline = Instant::now() + RECEIVE_WINDOW;
    loop {
        let commands: Vec<Value> = sqlx::query_scalar(
            "WITH taken AS (DELETE FROM remote_commands WHERE receiver_id=$1 RETURNING id,command,created_at) SELECT command FROM taken WHERE created_at>clock_timestamp()-interval '30 seconds' ORDER BY id",
        )
        .bind(identity.session_id)
        .fetch_all(&state.db)
        .await?;
        if !commands.is_empty() || Instant::now() >= deadline {
            return crate::api::response(json!({ "commands": commands }));
        }
        tokio::time::sleep(RECEIVE_INTERVAL).await;
    }
}

#[utoipa::path(
    put,
    path = "/remote-receivers/playback",
    operation_id = "report_remote_playback",
    tag = "remote",
    summary = "Report what is playing",
    description = "Tells other devices what the calling device is playing, so they can control it.",
    request_body = ReceiverReport,
    responses((status = 200, description = "OK", body = ReceiverReport)),
    extensions(("x-pureportal" = json!({"mcp": "excluded", "area": "playback", "reason": "Called by the playing device itself"})))
)]
pub async fn report(
    State(state): State<AppState>,
    headers: HeaderMap,
    Json(report): Json<ReceiverReport>,
) -> ApiResult<Json<ReceiverReport>> {
    let identity = auth::authenticate(&state, &headers).await?;
    let playback = report.playback.as_ref();
    if let Some(playback) = playback {
        playback.validate()?;
    }
    let item = playback.map(|playback| playback.item_id);
    let reported = sqlx::query("UPDATE remote_receivers SET playback=$2,playback_at=clock_timestamp(),playback_protected=EXISTS(SELECT 1 FROM items i JOIN libraries l ON l.id=i.library_id WHERE i.id=$3 AND l.protected) WHERE session_id=$1")
        .bind(identity.session_id)
        .bind(playback.map(sqlx::types::Json))
        .bind(item)
        .execute(&state.db)
        .await?
        .rows_affected();
    if reported == 0 {
        return Err(ApiError(StatusCode::NOT_FOUND, "receiver_unavailable"));
    }
    Ok(Json(report))
}
