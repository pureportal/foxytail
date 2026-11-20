use crate::AppState;
use anyhow::{Context, Result, ensure};
use serde_json::Value;
use std::{
    future::Future,
    time::{Duration, Instant},
};
use uuid::Uuid;

const CONTROL_TIMEOUT: Duration = Duration::from_secs(5);
const LEASE: Duration = Duration::from_secs(60);
const HEARTBEAT: Duration = Duration::from_secs(15);

async fn control_query<T>(query: impl Future<Output = Result<T, sqlx::Error>>) -> Result<T> {
    tokio::time::timeout(CONTROL_TIMEOUT, query)
        .await
        .context("Worker control query timed out")?
        .map_err(Into::into)
}

mod execution;
mod recovery;
mod retry;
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
    if workload.unbounded() {
        return run_with_capacity(state, workload, capacity).await;
    }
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

struct ClaimedJob {
    id: Uuid,
    kind: String,
    payload: Value,
    attempts: i32,
    owner: Uuid,
    lease_until: Instant,
}

async fn run_with_capacity(
    state: &AppState,
    workload: Workload,
    capacity: &mut sqlx::PgConnection,
) -> Result<bool> {
    if workload == Workload::Recovery {
        return recovery::run(capacity).await;
    }
    let Some(job) = claim(workload, capacity).await? else {
        return Ok(false);
    };
    execute_claimed(state, job, capacity).await?;
    Ok(true)
}

async fn claim(
    workload: Workload,
    capacity: &mut sqlx::PgConnection,
) -> Result<Option<ClaimedJob>> {
    let owner = Uuid::new_v4();
    let claimed_at = Instant::now();
    let claim = format!(
        "UPDATE jobs SET state='running',lease_owner=$1,lease_until=now()+make_interval(secs=>$3),attempts=LEAST(attempts+1,10),reschedule_requested=false WHERE id=(SELECT id FROM jobs WHERE ((state='queued' AND available_at<=now()) OR (state='running' AND lease_until<now())) AND (attempts<5 OR kind NOT IN ({})) AND workload=$2 ORDER BY available_at,created_at,id FOR UPDATE SKIP LOCKED LIMIT 1) RETURNING id,kind,payload,attempts",
        retry::terminal_list()
    );
    let job: Option<(Uuid, String, Value, i32)> = control_query(
        sqlx::query_as(sqlx::AssertSqlSafe(claim))
            .bind(owner)
            .bind(workload.value())
            .bind(LEASE.as_secs_f64())
            .fetch_optional(&mut *capacity),
    )
    .await?;
    Ok(job.map(|(id, kind, payload, attempts)| ClaimedJob {
        id,
        kind,
        payload,
        attempts,
        owner,
        lease_until: claimed_at + LEASE,
    }))
}

async fn execute_claimed(
    state: &AppState,
    job: ClaimedJob,
    capacity: &mut sqlx::PgConnection,
) -> Result<()> {
    let ClaimedJob {
        id,
        kind,
        payload,
        attempts,
        owner,
        mut lease_until,
    } = job;
    let outcome = {
        let operation = execution::execute(state, &kind, &payload, owner);
        tokio::pin!(operation);
        let mut heartbeat = tokio::time::interval(HEARTBEAT);
        heartbeat.set_missed_tick_behavior(tokio::time::MissedTickBehavior::Delay);
        loop {
            tokio::select! {
                result = &mut operation => break result,
                _ = heartbeat.tick() => {
                    let renewal_started = Instant::now();
                    let renewed = control_query(sqlx::query("UPDATE jobs SET lease_until=now()+make_interval(secs=>$3) WHERE id=$1 AND lease_owner=$2 AND state='running' AND lease_until>now()")
                        .bind(id).bind(owner).bind(LEASE.as_secs_f64()).execute(&mut *capacity)).await;
                    match renewed {
                        Ok(result) if result.rows_affected() == 1 => lease_until = renewal_started + LEASE,
                        Ok(_) => break Err(anyhow::anyhow!("Job lease lost")),
                        Err(error) if Instant::now() + HEARTBEAT + CONTROL_TIMEOUT >= lease_until => {
                            break Err(error.context("Job lease could not be renewed"));
                        }
                        Err(_) => {
                            tracing::warn!(job_id=%id,kind=%kind,error_code="job_lease_renewal_delayed","Worker job lease renewal delayed");
                        }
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
    let next_state = if repeat.is_some() || !success && !retry::gives_up(&kind, attempts) {
        "queued"
    } else if success {
        "done"
    } else {
        "failed"
    };
    let delay = repeat
        .map(|duration| duration.as_secs_f64())
        .unwrap_or_else(|| retry::delay_seconds(attempts));
    control_query(sqlx::query("UPDATE jobs SET state=CASE WHEN reschedule_requested THEN 'queued' ELSE $1 END,lease_until=NULL,lease_owner=NULL,error_code=CASE WHEN reschedule_requested THEN NULL ELSE $2 END,available_at=CASE WHEN reschedule_requested THEN now() ELSE now()+make_interval(secs=>$3) END,attempts=CASE WHEN $6 OR reschedule_requested THEN 0 ELSE attempts END,reschedule_requested=false WHERE id=$4 AND lease_owner=$5")
        .bind(next_state).bind(if success{None}else{Some("job_failed")}).bind(delay).bind(id).bind(owner).bind(success).execute(&mut *capacity)).await?;
    Ok(())
}

async fn run_detached(state: AppState, job: ClaimedJob, mut capacity: sqlx::PgConnection) {
    let (id, kind) = (job.id, job.kind.clone());
    if execute_claimed(&state, job, &mut capacity).await.is_err() {
        tracing::warn!(job_id=%id,kind=%kind,error_code="job_finalize_failed","Worker job could not be finalized");
    }
}

async fn dispatch(
    state: &AppState,
    workload: Workload,
    connection: &mut Option<sqlx::PgConnection>,
) -> Result<bool> {
    if !workload.unbounded() {
        return run_using_connection(
            state,
            workload,
            connection
                .as_mut()
                .context("Worker control connection unavailable")?,
        )
        .await;
    }
    let capacity = connection
        .as_mut()
        .context("Worker control connection unavailable")?;
    let Some(job) = claim(workload, capacity).await? else {
        return Ok(false);
    };
    let capacity = connection
        .take()
        .context("Worker control connection unavailable")?;
    tokio::spawn(run_detached(state.clone(), job, capacity));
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
            dispatch(state, workload, &mut connection).await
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
