use super::{ClientTelemetry, load};
use crate::{AppState, auth, error::ApiResult};
use axum::{
    Json,
    extract::{Query, State},
    http::HeaderMap,
};
use chrono::{DateTime, Utc};
use pureportal_api::cursor::{Page, page_of};
use serde::{Deserialize, Serialize};
use serde_json::Value;
use uuid::Uuid;

const LIVE: &str = "(h.ended_at IS NULL AND h.updated_at>now()-interval '5 minutes' AND EXISTS(SELECT 1 FROM playback_sessions live WHERE live.id=h.playback_session_id AND NOT live.cancelled AND live.expires_at>now()))";

#[derive(Serialize, Deserialize, utoipa::ToSchema)]
#[schema(rename_all = "camelCase")]
pub struct PlaybackRecord {
    pub id: Uuid,
    pub item_id: Option<Uuid>,
    pub title: String,
    pub context: Option<String>,
    pub kind: String,
    pub device_name: String,
    #[schema(schema_with = crate::api::untrusted_optional_text)]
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
    pub stall_ms: f64,
    pub frames: i64,
    pub dropped_frames: i64,
}

#[derive(Serialize, Deserialize, utoipa::ToSchema)]
#[schema(rename_all = "camelCase")]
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
#[schema(rename_all = "camelCase")]
pub struct StreamEncoding {
    pub state: String,
    pub speed: Option<f64>,
    pub fps: Option<f64>,
    pub encoded_until: Option<f64>,
    pub updated_at: Option<DateTime<Utc>>,
}

#[derive(Serialize, Deserialize, utoipa::ToSchema)]
#[schema(rename_all = "camelCase")]
pub struct ActiveStream {
    pub record: PlaybackRecord,
    pub output: StreamOutput,
    pub encoding: Option<StreamEncoding>,
    pub telemetry: Option<ClientTelemetry>,
    pub telemetry_at: Option<DateTime<Utc>>,
}

#[derive(Serialize, utoipa::ToSchema)]
#[schema(rename_all = "camelCase")]
pub struct ActivityOverview {
    pub server: load::ServerLoad,
    pub streams: Vec<ActiveStream>,
}

fn record_sql() -> String {
    format!(
        "jsonb_build_object('id',h.id,'item_id',h.item_id,'title',h.title,'context',h.context,'kind',h.kind,'device_name',h.device_name,'user_agent',h.user_agent,'viewers',ARRAY(SELECT p.name FROM unnest(h.viewers) WITH ORDINALITY v(account,ordinal) JOIN profiles p ON p.account_id=v.account ORDER BY v.ordinal),'mode',h.mode,'started_at',h.started_at,'updated_at',h.updated_at,'ended_at',CASE WHEN {LIVE} THEN NULL ELSE COALESCE(h.ended_at,h.updated_at) END,'live',{LIVE},'start_position',h.start_position,'position',h.position,'duration',h.duration,'completed',h.completed,'stalls',h.stalls,'stall_ms',h.stall_seconds*1000,'frames',h.frames,'dropped_frames',h.dropped_frames)"
    )
}

#[utoipa::path(
    get,
    path = "/streams",
    operation_id = "get_active_streams",
    tag = "activity",
    summary = "See who is watching",
    description = "Shows the playback sessions running now: who plays what on which device, and the server's load. Administrators only.",
    responses((status = 200, description = "OK", body = ActivityOverview)),
    extensions(("x-pureportal" = json!({"mcp": "catalog", "area": "playback", "synonyms": ["now playing", "sessions", "activity"]})))
)]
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
#[into_params(rename_all = "camelCase", parameter_in = Query)]
pub struct HistoryQuery {
    account: Option<Uuid>,
}

#[utoipa::path(
    get,
    path = "/plays",
    operation_id = "list_plays",
    tag = "activity",
    summary = "List playback history",
    description = "Lists what the household played, newest first, with profile, device and duration. Administrators only.",
    params(HistoryQuery, crate::api::Pagination),
    responses((status = 200, description = "OK", body = Page<PlaybackRecord>)),
    extensions(("x-pureportal" = json!({"mcp": "catalog", "area": "playback", "synonyms": ["history", "watched recently", "statistics"]})))
)]
pub async fn history(
    State(state): State<AppState>,
    headers: HeaderMap,
    Query(input): Query<HistoryQuery>,
    Query(page): Query<crate::api::Pagination>,
) -> ApiResult<Json<Page<PlaybackRecord>>> {
    let identity = auth::authenticate(&state, &headers).await?;
    identity.require_personal()?;
    identity.require_admin()?;
    let query = format!(
        "SELECT {} FROM playback_history h WHERE ($1::timestamptz IS NULL OR (h.started_at,h.id)<($1,$4)) AND ($2::uuid IS NULL OR $2=ANY(h.viewers)) ORDER BY h.started_at DESC,h.id DESC LIMIT $3",
        record_sql()
    );
    let limit = crate::api::limit(page.limit)?;
    let after: Option<(DateTime<Utc>, Uuid)> = crate::api::cursor(page.cursor.as_deref())?;
    let rows: Vec<Value> = sqlx::query_scalar(sqlx::AssertSqlSafe(query))
        .bind(after.map(|(started_at, _)| started_at))
        .bind(input.account)
        .bind(limit as i64 + 1)
        .bind(after.map(|(_, id)| id))
        .fetch_all(&state.db)
        .await?;
    let Json(records): Json<Vec<PlaybackRecord>> = crate::api::response(Value::Array(rows))?;
    Ok(Json(page_of(records, limit, |record| {
        (record.started_at, record.id)
    })))
}
