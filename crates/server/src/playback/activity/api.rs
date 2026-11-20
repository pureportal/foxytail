use super::{ClientTelemetry, load};
use crate::{AppState, auth, error::ApiResult};
use axum::{
    Json,
    extract::{Query, State},
    http::HeaderMap,
};
use chrono::{DateTime, Utc};
use serde::{Deserialize, Serialize};
use serde_json::Value;
use uuid::Uuid;

const LIVE: &str = "(h.ended_at IS NULL AND h.updated_at>now()-interval '5 minutes' AND EXISTS(SELECT 1 FROM playback_sessions live WHERE live.id=h.playback_session_id AND NOT live.cancelled AND live.expires_at>now()))";
const HISTORY_PAGE: i64 = 50;

#[derive(Serialize, Deserialize, utoipa::ToSchema)]
pub struct PlaybackRecord {
    pub id: Uuid,
    pub item_id: Option<Uuid>,
    pub title: String,
    pub context: Option<String>,
    pub kind: String,
    pub device_name: String,
    pub user_agent: Option<String>,
    pub viewers: Vec<String>,
    pub mode: String,
    pub started_at: DateTime<Utc>,
    pub updated_at: DateTime<Utc>,
    pub ended_at: Option<DateTime<Utc>>,
    pub live: bool,
    pub start_position: f64,
    pub position: f64,
    pub duration: Option<f64>,
    pub completed: bool,
    pub stalls: i32,
    pub stall_seconds: f64,
    pub frames: i64,
    pub dropped_frames: i64,
}

#[derive(Serialize, Deserialize, utoipa::ToSchema)]
pub struct StreamOutput {
    pub delivery: String,
    pub reason_codes: Vec<String>,
    pub video_codec: String,
    pub audio_codec: String,
    pub width: u64,
    pub height: u64,
    pub video_bitrate: u64,
}

#[derive(Serialize, Deserialize, utoipa::ToSchema)]
pub struct StreamEncoding {
    pub state: String,
    pub speed: Option<f64>,
    pub fps: Option<f64>,
    pub encoded_until: Option<f64>,
    pub updated_at: Option<DateTime<Utc>>,
}

#[derive(Serialize, Deserialize, utoipa::ToSchema)]
pub struct ActiveStream {
    pub record: PlaybackRecord,
    pub output: StreamOutput,
    pub encoding: Option<StreamEncoding>,
    pub telemetry: Option<ClientTelemetry>,
    pub telemetry_at: Option<DateTime<Utc>>,
}

#[derive(Serialize, utoipa::ToSchema)]
pub struct ActivityOverview {
    pub server: load::ServerLoad,
    pub streams: Vec<ActiveStream>,
}

fn record_sql() -> String {
    format!(
        "jsonb_build_object('id',h.id,'item_id',h.item_id,'title',h.title,'context',h.context,'kind',h.kind,'device_name',h.device_name,'user_agent',h.user_agent,'viewers',ARRAY(SELECT p.name FROM unnest(h.viewers) WITH ORDINALITY v(account,ordinal) JOIN profiles p ON p.account_id=v.account ORDER BY v.ordinal),'mode',h.mode,'started_at',h.started_at,'updated_at',h.updated_at,'ended_at',CASE WHEN {LIVE} THEN NULL ELSE COALESCE(h.ended_at,h.updated_at) END,'live',{LIVE},'start_position',h.start_position,'position',h.position,'duration',h.duration,'completed',h.completed,'stalls',h.stalls,'stall_seconds',h.stall_seconds,'frames',h.frames,'dropped_frames',h.dropped_frames)"
    )
}

#[utoipa::path(get, path = "/api/v1/activity/streams", operation_id = "activity_streams", tag = "activity", responses((status = 200, body = ActivityOverview), (status = "default", body = crate::api::models::Error)), security(("bearer" = []), ("cookie" = [])))]
pub async fn streams(
    State(state): State<AppState>,
    headers: HeaderMap,
) -> ApiResult<Json<ActivityOverview>> {
    let identity = auth::authenticate(&state, &headers).await?;
    identity.require_personal()?;
    identity.require_admin()?;
    let query = format!(
        "SELECT jsonb_build_object('record',{record},'output',jsonb_build_object('delivery',ps.plan->>'delivery','reason_codes',COALESCE(ps.plan->'reason_codes','[]'::jsonb),'video_codec',ps.plan->>'video_codec','audio_codec',ps.plan->>'audio_codec','width',(ps.plan->'output'->>'width')::bigint,'height',(ps.plan->'output'->>'height')::bigint,'video_bitrate',(ps.plan->'output'->>'video_bitrate')::bigint),'encoding',CASE WHEN a.id IS NOT NULL THEN jsonb_build_object('state',a.state,'speed',a.encode_speed,'fps',a.encode_fps,'encoded_until',COALESCE((ps.plan->>'start_position')::float8,0)+a.encoded_seconds,'updated_at',a.encode_progress_at) END,'telemetry',h.telemetry,'telemetry_at',h.telemetry_at) FROM playback_history h JOIN playback_sessions ps ON ps.id=h.playback_session_id LEFT JOIN playback_artifacts a ON a.id=ps.artifact_id WHERE {LIVE} ORDER BY h.started_at DESC,h.id",
        record = record_sql()
    );
    let (rows, server) = tokio::join!(
        sqlx::query_scalar::<_, Value>(sqlx::AssertSqlSafe(query)).fetch_all(&state.db),
        load::sample()
    );
    let streams = crate::api::response::<Vec<ActiveStream>>(Value::Array(rows?))?.0;
    Ok(Json(ActivityOverview { server, streams }))
}

#[derive(Deserialize, utoipa::IntoParams)]
#[into_params(parameter_in = Query)]
pub struct HistoryQuery {
    before: Option<DateTime<Utc>>,
    account: Option<Uuid>,
}

#[utoipa::path(get, path = "/api/v1/activity/history", operation_id = "activity_history", tag = "activity", params(HistoryQuery), responses((status = 200, body = Vec<PlaybackRecord>), (status = "default", body = crate::api::models::Error)), security(("bearer" = []), ("cookie" = [])))]
pub async fn history(
    State(state): State<AppState>,
    headers: HeaderMap,
    Query(input): Query<HistoryQuery>,
) -> ApiResult<Json<Vec<PlaybackRecord>>> {
    let identity = auth::authenticate(&state, &headers).await?;
    identity.require_personal()?;
    identity.require_admin()?;
    let query = format!(
        "SELECT {} FROM playback_history h WHERE ($1::timestamptz IS NULL OR h.started_at<$1) AND ($2::uuid IS NULL OR $2=ANY(h.viewers)) ORDER BY h.started_at DESC,h.id DESC LIMIT $3",
        record_sql()
    );
    let rows: Vec<Value> = sqlx::query_scalar(sqlx::AssertSqlSafe(query))
        .bind(input.before)
        .bind(input.account)
        .bind(HISTORY_PAGE)
        .fetch_all(&state.db)
        .await?;
    crate::api::response(Value::Array(rows))
}
