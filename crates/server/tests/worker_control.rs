#[path = "support/locks.rs"]
mod locks;

use futures_util::FutureExt;
use media_server::{config::Config, jobs};
use serde_json::json;
use std::time::Duration;
use uuid::Uuid;

#[tokio::test]
#[ignore = "Uses configured PostgreSQL/Redis and an isolated schema"]
async fn blocked_control_queries_release_worker_capacity_before_the_database_lock_is_released() {
    dotenvy::dotenv().ok();
    let root = tempfile::tempdir().unwrap();
    let mut config = Config::load().unwrap();
    config.schema = format!("test_{}", Uuid::new_v4().simple());
    config.data_root = tokio::fs::canonicalize(root.path()).await.unwrap();
    let schema = config.schema.clone();
    eprintln!("Worker control fixture schema: {schema}");
    let state = media_server::connect(config, true).await.unwrap();
    let mut worker = None;
    let outcome = std::panic::AssertUnwindSafe(async {
        let mut hold = state.db.begin().await.unwrap();
        sqlx::query("LOCK TABLE jobs IN ACCESS EXCLUSIVE MODE")
            .execute(&mut *hold)
            .await
            .unwrap();
        let holder: i32 = sqlx::query_scalar("SELECT pg_backend_pid()")
            .fetch_one(&mut *hold)
            .await
            .unwrap();
        for workload in jobs::Workload::ALL {
            for _ in 0..2 {
                let worker_state = state.clone();
                worker = Some(tokio::spawn(async move {
                    jobs::run_one(&worker_state, workload).await
                }));
                locks::blocked_by(&state.db, holder).await;
                let joined = tokio::time::timeout(Duration::from_secs(8), worker.as_mut().unwrap())
                    .await
                    .expect("A blocked control query retained worker capacity");
                worker = None;
                let result = joined.unwrap();
                assert!(
                    result.is_err(),
                    "A blocked control query must report its failure"
                );
            }
        }
        hold.rollback().await.unwrap();

        let expired = jobs::enqueue(&state, "unknown_job", json!({}), Uuid::new_v4().to_string())
            .await.unwrap();
        sqlx::query("UPDATE jobs SET state='running',attempts=5,lease_owner=$2,lease_until=clock_timestamp()-interval '1 second' WHERE id=$1")
            .bind(expired).bind(Uuid::new_v4()).execute(&state.db).await.unwrap();
        let queued = jobs::enqueue(&state, "unknown_job", json!({}), Uuid::new_v4().to_string())
            .await.unwrap();
        let mut held = state.db.begin().await.unwrap();
        sqlx::query("SELECT id FROM jobs WHERE id=$1 FOR UPDATE")
            .bind(expired).fetch_one(&mut *held).await.unwrap();
        jobs::run_one(&state, jobs::Workload::Recovery).await.unwrap();
        let worked = tokio::time::timeout(Duration::from_secs(8), jobs::run_one(&state, jobs::Workload::Library))
            .await.expect("A locked expired job blocked queued work").unwrap();
        assert!(worked);
        let attempts: i32 = sqlx::query_scalar("SELECT attempts FROM jobs WHERE id=$1")
            .bind(queued).fetch_one(&state.db).await.unwrap();
        assert_eq!(attempts, 1);
        let unchanged: String = sqlx::query_scalar("SELECT state FROM jobs WHERE id=$1")
            .bind(expired).fetch_one(&mut *held).await.unwrap();
        assert_eq!(unchanged, "running");
        held.rollback().await.unwrap();
        jobs::run_one(&state, jobs::Workload::Recovery).await.unwrap();
        let recovered: String = sqlx::query_scalar("SELECT state FROM jobs WHERE id=$1")
            .bind(expired).fetch_one(&state.db).await.unwrap();
        assert_eq!(recovered, "failed");
    })
    .catch_unwind()
    .await;
    if let Some(worker) = worker {
        worker.abort();
        let _ = worker.await;
    }
    sqlx::query(sqlx::AssertSqlSafe(format!("DROP SCHEMA {schema} CASCADE")))
        .execute(&state.db)
        .await
        .unwrap();
    state.db.close().await;
    if let Err(panic) = outcome {
        std::panic::resume_unwind(panic);
    }
}
