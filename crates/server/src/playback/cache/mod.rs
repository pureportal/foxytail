mod admission;
mod delivery;
mod engine;
mod generation;
mod maintenance;
mod progress;
pub mod settings;
mod storage;

use super::{SESSION_ACCESS, SESSION_JOINS, Source, authorized_source};
use crate::AppState;
pub(super) use admission::{Admission, CLEANUP, claim, prepared_start, request};
use axum::http::StatusCode;
pub(super) use delivery::{Asset, asset, open, prepared_seconds, read_manifest};
pub(crate) use engine::EncoderIdentity;
pub(crate) use generation::{fail_exhausted, generate};
pub use maintenance::maintain;
use serde::{Deserialize, Serialize};
use uuid::Uuid;

#[derive(Clone, Serialize, Deserialize)]
struct CachedAsset {
    size: i64,
    revision: String,
}

#[derive(Clone, Copy, PartialEq, Eq, sqlx::Type)]
#[sqlx(type_name = "text", rename_all = "snake_case")]
enum ArtifactKind {
    Media,
    Subtitles,
}

impl ArtifactKind {
    fn mode(self, plan: &super::Decision) -> &str {
        match self {
            Self::Media => &plan.mode,
            Self::Subtitles => "subtitles",
        }
    }

    fn workload(self) -> &'static str {
        match self {
            Self::Media => "playback",
            Self::Subtitles => "subtitles",
        }
    }
}

#[derive(sqlx::FromRow)]
pub(super) struct Artifact {
    id: Uuid,
    kind: ArtifactKind,
    generation: Uuid,
    state: String,
    budget_bytes: i64,
    bytes: i64,
    engine_signature: String,
    error_code: Option<String>,
}

const ARTIFACT_COLUMNS: &str =
    "id,kind,generation,state,budget_bytes,bytes,engine_signature,error_code";

struct Allocation {
    used: u64,
    pending: u64,
}

fn generation_permitted(state: &AppState, mode: &str) -> bool {
    mode != "video-transcode"
        || crate::billing::encoder(state).is_some()
        || state.config.cpu_transcode
}

async fn allocation(
    tx: &mut sqlx::Transaction<'_, sqlx::Postgres>,
) -> Result<Allocation, sqlx::Error> {
    let (used,pending):(i64,i64)=sqlx::query_as("SELECT COALESCE(sum(CASE WHEN state IN ('ready','evicting') THEN bytes ELSE GREATEST(bytes,budget_bytes) END),0)::bigint,COALESCE(sum(CASE WHEN state IN ('queued','building','failed') THEN GREATEST(budget_bytes-bytes,0) ELSE 0 END),0)::bigint FROM playback_artifacts").fetch_one(&mut **tx).await?;
    Ok(Allocation {
        used: used as u64,
        pending: pending as u64,
    })
}

pub(super) struct Generation {
    pub(super) id: Uuid,
    pub(super) generation: Uuid,
    pub(super) session: Uuid,
    pub(super) source: Source,
}

pub(super) async fn verify(state: &AppState, generation: &Generation) -> anyhow::Result<()> {
    let current: bool = sqlx::query_scalar("SELECT EXISTS(SELECT 1 FROM playback_artifacts WHERE id=$1 AND generation=$2 AND state='building')")
        .bind(generation.id).bind(generation.generation).fetch_one(&state.db).await?;
    anyhow::ensure!(current, "Playback generation superseded");
    engine::signature(state).await?;
    super::verify_source(state, &generation.source)
        .await
        .map_err(|_| anyhow::anyhow!("Encoding source changed"))?;
    anyhow::ensure!(
        consumer(state, generation.id).await?.is_some(),
        "Playback abandoned"
    );
    Ok(())
}

fn active_consumers() -> String {
    format!(
        "EXISTS(SELECT 1 {SESSION_JOINS} WHERE (ps.artifact_id=c.id OR ps.subtitle_artifact_id=c.id) AND {SESSION_ACCESS})"
    )
}

async fn consumer(state: &AppState, artifact: Uuid) -> anyhow::Result<Option<(Uuid, Source)>> {
    loop {
        let candidates:Vec<Uuid> = sqlx::query_scalar(sqlx::AssertSqlSafe(format!("SELECT ps.id {SESSION_JOINS} WHERE (ps.artifact_id=$1 OR ps.subtitle_artifact_id=$1) AND {SESSION_ACCESS} ORDER BY ps.expires_at DESC,ps.id LIMIT 64"))).bind(artifact).fetch_all(&state.db).await?;
        if candidates.is_empty() {
            return Ok(None);
        }
        let mut invalidated = false;
        for id in candidates {
            match authorized_source(state, id, None).await {
                Ok(source) => return Ok(Some((id, source))),
                Err(error) if error.0 == StatusCode::NOT_FOUND => {}
                Err(error) if error.0 == StatusCode::CONFLICT => {
                    invalidated = true;
                }
                Err(_) => anyhow::bail!("Playback authorization unavailable"),
            }
        }
        if !invalidated {
            return Ok(None);
        }
    }
}

pub async fn verify_encoder(state: AppState) {
    if engine::signature(&state).await.is_err() {
        tracing::warn!(
            error_code = "encoder_unavailable",
            "Encoder verification deferred"
        );
    }
}

pub(crate) async fn run(state: &AppState) -> anyhow::Result<()> {
    verify_encoder(state.clone()).await;
    let mut interval = tokio::time::interval(std::time::Duration::from_secs(5));
    interval.set_missed_tick_behavior(tokio::time::MissedTickBehavior::Delay);
    loop {
        interval.tick().await;
        if maintain(state).await.is_err() {
            tracing::warn!(
                error_code = "cache_maintenance_failed",
                "Playback cache maintenance deferred"
            );
        }
    }
}
