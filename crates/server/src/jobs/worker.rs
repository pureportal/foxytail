use crate::AppState;
use anyhow::{Context, Result, ensure};
use serde_json::Value;
use std::{future::Future, time::Duration};
use uuid::Uuid;

const CONTROL_TIMEOUT: Duration = Duration::from_secs(5);

async fn control_query<T>(query: impl Future<Output = Result<T, sqlx::Error>>) -> Result<T> {
    tokio::time::timeout(CONTROL_TIMEOUT, query)
        .await
        .context("Worker control query timed out")?
        .map_err(Into::into)
}

mod execution;
mod recovery;
mod workload;
pub use workload::Workload;

async fn connect(state: &AppState) -> Result<sqlx::PgConnection> {
    let mut connection = control_query(state.db.acquire()).await?.detach();
    control_query(
        sqlx::raw_sql("SET lock_timeout='2s'; SET statement_timeout='4s'").execute(&mut connection),
    )
    .await?;
    Ok(connection)
}

pub async fn run_one(state: &AppState, workload: Workload) -> Result<bool> {
    let mut capacity = connect(state).await?;
    run_using_connection(state, workload, &mut capacity).await
}

async fn run_using_connection(
    state: &AppState,
    workload: Workload,
    capacity: &mut sqlx::PgConnection,
) -> Result<bool> {
    let slot = format!("foxytail:{}:{workload:?}", state.config.schema);
    let acquired: bool = control_query(
        sqlx::query_scalar("SELECT pg_try_advisory_lock(hashtextextended($1,0))")
            .bind(&slot)
            .fetch_one(&mut *capacity),
    )
    .await?;
    if !acquired {
        return Ok(false);
    }
    let outcome = run_with_capacity(state, workload, capacity).await;
    let cleanup = control_query(
        sqlx::query_scalar::<_, bool>("SELECT pg_advisory_unlock(hashtextextended($1,0))")
            .bind(slot)
            .fetch_one(&mut *capacity),
    )
    .await
    .and_then(|released| {
        ensure!(released, "Worker capacity lease was not held");
        Ok(())
    });
    match (outcome, cleanup) {
        (Ok(worked), Ok(())) => Ok(worked),
        (Err(error), Ok(())) | (Ok(_), Err(error)) => Err(error),
        (Err(error), Err(cleanup)) => {
            Err(error.context(format!("Worker capacity cleanup failed: {cleanup}")))
        }
    }
}

async fn run_with_capacity(
    state: &AppState,
    workload: Workload,
    capacity: &mut sqlx::PgConnection,
) -> Result<bool> {
    if workload == Workload::Recovery {
        return recovery::run(capacity).await;
    }
    let owner = Uuid::new_v4();
    let job:Option<(Uuid,String,Value,i32)>=control_query(sqlx::query_as("UPDATE jobs SET state='running',lease_owner=$1,lease_until=now()+interval '60 seconds',attempts=LEAST(attempts+1,10),reschedule_requested=false WHERE id=(SELECT id FROM jobs WHERE ((state='queued' AND available_at<=now()) OR (state='running' AND lease_until<now())) AND (attempts<5 OR kind IN ('reconcile','release_history_maintenance','title_details','artwork_refresh')) AND workload=$2 ORDER BY available_at,created_at,id FOR UPDATE SKIP LOCKED LIMIT 1) RETURNING id,kind,payload,attempts").bind(owner).bind(workload.value()).fetch_optional(&mut *capacity)).await?;
    let Some((id, kind, payload, attempts)) = job else {
        return Ok(false);
    };
    let outcome = {
        let operation = execution::execute(state, &kind, &payload, owner);
        tokio::pin!(operation);
        let mut heartbeat = tokio::time::interval(Duration::from_secs(15));
        heartbeat.set_missed_tick_behavior(tokio::time::MissedTickBehavior::Delay);
        loop {
            tokio::select! {
                result = &mut operation => break result,
                _ = heartbeat.tick() => {
                    let renewed = control_query(sqlx::query("UPDATE jobs SET lease_until=now()+interval '60 seconds' WHERE id=$1 AND lease_owner=$2 AND state='running' AND lease_until>now()")
                        .bind(id).bind(owner).execute(&mut *capacity)).await;
                    if !renewed.is_ok_and(|result| result.rows_affected() == 1) {
                        break Err(anyhow::anyhow!("Job lease lost"));
                    }
                }
            }
        }
    };
    let success = outcome.is_ok();
    if !success {
        tracing::warn!(job_id=%id,kind=%kind,error_code="job_failed","Worker job failed");
    }
    let repeat = outcome.as_ref().ok().and_then(|duration| *duration);
    let next_state = if repeat.is_some()
        || !success
            && (attempts < 5
                || matches!(
                    kind.as_str(),
                    "reconcile"
                        | "release_history_maintenance"
                        | "title_details"
                        | "artwork_refresh"
                )) {
        "queued"
    } else if success {
        "done"
    } else {
        "failed"
    };
    let delay = repeat
        .map(|duration| duration.as_secs_f64())
        .unwrap_or_else(|| {
            if kind == "title_details" && attempts >= 5 {
                return 3600.0;
            }
            (2u64.pow(attempts.min(5) as u32) * 10).min(300) as f64
                + (Uuid::new_v4().as_u128() % 11) as f64
        });
    control_query(sqlx::query("UPDATE jobs SET state=CASE WHEN reschedule_requested THEN 'queued' ELSE $1 END,lease_until=NULL,lease_owner=NULL,error_code=CASE WHEN reschedule_requested THEN NULL ELSE $2 END,available_at=CASE WHEN reschedule_requested THEN now() ELSE now()+make_interval(secs=>$3) END,attempts=CASE WHEN $6 OR reschedule_requested THEN 0 ELSE attempts END,reschedule_requested=false WHERE id=$4 AND lease_owner=$5")
        .bind(next_state).bind(if success{None}else{Some("job_failed")}).bind(delay).bind(id).bind(owner).bind(success).execute(&mut *capacity)).await?;
    Ok(true)
}
pub(super) async fn run_workload(state: &AppState, workload: Workload) -> Result<()> {
    let mut failures = 0u32;
    let mut connection = None;
    loop {
        let result = async {
            if connection.is_none() {
                connection = Some(connect(state).await?);
            }
            run_using_connection(
                state,
                workload,
                connection
                    .as_mut()
                    .context("Worker control connection unavailable")?,
            )
            .await
        }
        .await;
        match result {
            Ok(worked) => {
                failures = 0;
                if !worked {
                    tokio::time::sleep(Duration::from_secs(1)).await;
                }
            }
            Err(_) => {
                connection = None;
                failures = (failures + 1).min(6);
                tracing::warn!(
                    ?workload,
                    error_code = "worker_dependency_unavailable",
                    "Worker retry scheduled"
                );
                tokio::time::sleep(Duration::from_secs((1u64 << failures).min(60))).await;
            }
        }
    }
}
