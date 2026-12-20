pub mod api;
mod load;

use crate::{
    auth::Identity,
    error::{ApiError, ApiResult},
};
use axum::http::StatusCode;
use serde::{Deserialize, Serialize};
use sqlx::{PgConnection, PgExecutor};
use uuid::Uuid;

const CONTINUATION_MINUTES: i32 = 30;

#[derive(Deserialize, Serialize, utoipa::ToSchema)]
#[schema(rename_all = "camelCase")]
#[serde(deny_unknown_fields)]
pub struct ClientTelemetry {
    #[serde(default)]
    pub paused: bool,
    #[serde(default)]
    pub stalls: u32,
    #[serde(default)]
    pub stall_ms: f64,
    #[serde(default)]
    pub frames: u64,
    #[serde(default)]
    pub dropped_frames: u64,
    #[serde(default)]
    pub buffer_limited_stalls: u32,
    pub buffer_ms: Option<f64>,
    pub bandwidth: Option<f64>,
    pub bitrate: Option<f64>,
    pub width: Option<u32>,
    pub height: Option<u32>,
    #[schema(max_length = 40)]
    pub decoder: Option<String>,
    #[schema(max_length = 40)]
    pub player: Option<String>,
    pub startup_ms: Option<f64>,
    pub latency_ms: Option<f64>,
    pub cpu: Option<f64>,
}

impl ClientTelemetry {
    pub(crate) fn validate(&self) -> ApiResult<()> {
        let measures = [
            Some(self.stall_ms),
            self.buffer_ms,
            self.bandwidth,
            self.bitrate,
            self.startup_ms,
            self.latency_ms,
        ];
        let labels = [self.decoder.as_deref(), self.player.as_deref()];
        let valid = measures
            .into_iter()
            .flatten()
            .all(|value| value.is_finite() && (0.0..1e12).contains(&value))
            && self
                .cpu
                .is_none_or(|cpu| cpu.is_finite() && (0.0..=1.0).contains(&cpu))
            && self.stalls <= 10_000
            && self.dropped_frames <= 10_000_000
            && self.frames <= 10_000_000
            && [self.width, self.height]
                .into_iter()
                .flatten()
                .all(|size| size <= 16_384)
            && labels.into_iter().flatten().all(|label| {
                !label.is_empty()
                    && label.len() <= 40
                    && label.bytes().all(|c| {
                        c.is_ascii_alphanumeric() || matches!(c, b'_' | b'-' | b'.' | b' ')
                    })
            });
        if !valid {
            return Err(ApiError(StatusCode::BAD_REQUEST, "invalid_telemetry"));
        }
        Ok(())
    }
}

pub(crate) async fn started(
    connection: &mut PgConnection,
    playback: Uuid,
    identity: &Identity,
    item: Uuid,
    mode: &str,
    start_position: f64,
    duration: f64,
) -> ApiResult<()> {
    let continued = sqlx::query("UPDATE playback_history SET playback_session_id=$1,mode=$5,ended_at=NULL,updated_at=now() WHERE id=(SELECT id FROM playback_history WHERE session_id=$2 AND profile_id=$3 AND item_id=$4 AND updated_at>now()-make_interval(mins=>$6) ORDER BY updated_at DESC LIMIT 1 FOR UPDATE)")
        .bind(playback)
        .bind(identity.session_id)
        .bind(identity.profile_id)
        .bind(item)
        .bind(mode)
        .bind(CONTINUATION_MINUTES)
        .execute(&mut *connection)
        .await?
        .rows_affected();
    if continued > 0 {
        return Ok(());
    }
    sqlx::query("INSERT INTO playback_history(id,playback_session_id,session_id,device_name,user_agent,profile_id,viewers,item_id,title,context,kind,mode,start_position,position,duration) SELECT gen_random_uuid(),$1,s.id,s.device_name,s.user_agent,$3,ARRAY[s.account_id]||ARRAY(SELECT sp.account_id FROM session_party sp WHERE sp.session_id=s.id AND sp.account_id<>s.account_id ORDER BY sp.account_id),i.id,i.title,(SELECT ser.title||' · '||CASE WHEN se.number IS NULL THEN 'Episode '||e.absolute_number ELSE 'S'||lpad(se.number::text,2,'0')||'E'||lpad(e.number::text,2,'0') END FROM tv_episode_items m JOIN tv_episodes e ON e.id=m.episode_id JOIN tv_series ser ON ser.id=e.series_id LEFT JOIN tv_seasons se ON se.id=e.season_id WHERE m.item_id=i.id LIMIT 1),i.kind,$5,$6,$6,$7 FROM sessions s,items i WHERE s.id=$2 AND i.id=$4")
        .bind(playback)
        .bind(identity.session_id)
        .bind(identity.profile_id)
        .bind(item)
        .bind(mode)
        .bind(start_position)
        .bind(duration)
        .execute(&mut *connection)
        .await?;
    Ok(())
}

pub(crate) async fn progressed(
    connection: &mut PgConnection,
    playback: Uuid,
    position: f64,
    duration: f64,
    completed: bool,
    telemetry: Option<&ClientTelemetry>,
) -> ApiResult<()> {
    let snapshot = telemetry
        .map(serde_json::to_value)
        .transpose()
        .map_err(|_| ApiError(StatusCode::BAD_REQUEST, "invalid_telemetry"))?;
    let (stalls, stall_seconds, frames, dropped) = telemetry.map_or((0, 0., 0, 0), |report| {
        (
            report.stalls as i32,
            report.stall_ms / 1000.,
            report.frames as i64,
            report.dropped_frames as i64,
        )
    });
    sqlx::query("UPDATE playback_history SET position=$2,duration=$3,completed=completed OR $4,updated_at=now(),stalls=stalls+$5,stall_seconds=stall_seconds+$6,frames=frames+$7,dropped_frames=dropped_frames+$8,telemetry=CASE WHEN $9::jsonb IS NULL THEN telemetry ELSE COALESCE(telemetry,'{}'::jsonb)||jsonb_strip_nulls($9) END,telemetry_at=CASE WHEN $9::jsonb IS NULL THEN telemetry_at ELSE now() END WHERE playback_session_id=$1")
        .bind(playback)
        .bind(position)
        .bind(duration)
        .bind(completed)
        .bind(stalls)
        .bind(stall_seconds)
        .bind(frames)
        .bind(dropped)
        .bind(snapshot)
        .execute(connection)
        .await?;
    Ok(())
}

pub(crate) async fn ended<'e>(
    executor: impl PgExecutor<'e>,
    playback: Uuid,
    session: Uuid,
) -> ApiResult<()> {
    sqlx::query("UPDATE playback_history h SET ended_at=now() FROM playback_sessions p WHERE p.id=$1 AND p.session_id=$2 AND h.playback_session_id=p.id AND h.ended_at IS NULL")
        .bind(playback)
        .bind(session)
        .execute(executor)
        .await?;
    Ok(())
}
