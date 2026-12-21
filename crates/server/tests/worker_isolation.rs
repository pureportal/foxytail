#[path = "support/locks.rs"]
mod locks;
#[path = "support/pairing.rs"]
#[allow(dead_code)]
mod pairing;

use futures_util::FutureExt;
use media_server::{
    AppState,
    jobs::{self, Workload},
};
use serde_json::json;
use std::time::Duration;
use uuid::Uuid;

async fn control_job(state: &AppState) -> Uuid {
    jobs::enqueue(
        state,
        "download_submit",
        json!({"acquisition_id": Uuid::new_v4()}),
        Uuid::new_v4().to_string(),
    )
    .await
    .unwrap()
}

async fn assert_done(state: &AppState, id: Uuid) {
    let status: String = sqlx::query_scalar("SELECT state FROM jobs WHERE id=$1")
        .bind(id)
        .fetch_one(&state.db)
        .await
        .unwrap();
    assert_eq!(status, "done");
}

#[tokio::test]
#[ignore = "Uses configured PostgreSQL/Redis and an isolated schema"]
async fn blocked_library_work_preserves_control_provider_and_per_workload_capacity() {
    let fixture = pairing::Fixture::new().await;
    eprintln!("Worker isolation schema: {}", fixture.state.config.schema);
    let mut hold = fixture.state.db.begin().await.unwrap();
    let mut worker = None;
    let outcome = std::panic::AssertUnwindSafe(async {
        sqlx::query("LOCK TABLE libraries IN ACCESS EXCLUSIVE MODE").execute(&mut *hold).await.unwrap();
        let holder: i32 = sqlx::query_scalar("SELECT pg_backend_pid()").fetch_one(&mut *hold).await.unwrap();
        let blocked = jobs::enqueue(&fixture.state, "scan", json!({"library_id": Uuid::new_v4()}), Uuid::new_v4().to_string()).await.unwrap();
        let next = jobs::enqueue(&fixture.state, "scan", json!({"library_id": Uuid::new_v4()}), Uuid::new_v4().to_string()).await.unwrap();
        let control = control_job(&fixture.state).await;
        let provider = jobs::enqueue(&fixture.state, "provider_operation", json!({"operation_id": Uuid::new_v4()}), Uuid::new_v4().to_string()).await.unwrap();
        let state = fixture.state.clone();
        worker = Some(tokio::spawn(async move { jobs::run_one(&state, Workload::Library).await }));
        locks::blocked_by(&fixture.state.db, holder).await;
        assert!(!tokio::time::timeout(Duration::from_secs(3), jobs::run_one(&fixture.state, Workload::Library)).await.unwrap().unwrap());
        assert!(tokio::time::timeout(Duration::from_secs(3), jobs::run_one(&fixture.state, Workload::Control)).await.unwrap().unwrap());
        assert!(tokio::time::timeout(Duration::from_secs(3), jobs::run_one(&fixture.state, Workload::Provider)).await.unwrap().unwrap());
        assert_done(&fixture.state, control).await;
        assert_done(&fixture.state, provider).await;
        let (running, queued): (i64, i64) = sqlx::query_as("SELECT count(*) FILTER (WHERE id=$1 AND state='running'),count(*) FILTER (WHERE id=$2 AND state='queued' AND attempts=0) FROM jobs").bind(blocked).bind(next).fetch_one(&fixture.state.db).await.unwrap();
        assert_eq!((running, queued), (1, 1));
    }).catch_unwind().await;
    hold.rollback().await.unwrap();
    if let Some(worker) = worker {
        worker.abort();
        let _ = worker.await;
    }
    fixture.finish(outcome).await;
}

#[tokio::test]
#[ignore = "Uses configured PostgreSQL/Redis and an isolated schema"]
async fn blocked_domain_recovery_does_not_hold_control_capacity() {
    let fixture = pairing::Fixture::new().await;
    eprintln!("Worker recovery schema: {}", fixture.state.config.schema);
    let mut hold = fixture.state.db.begin().await.unwrap();
    let mut worker = None;
    let outcome = std::panic::AssertUnwindSafe(async {
        sqlx::query("LOCK TABLE provider_operations IN ACCESS EXCLUSIVE MODE")
            .execute(&mut *hold)
            .await
            .unwrap();
        let holder: i32 = sqlx::query_scalar("SELECT pg_backend_pid()")
            .fetch_one(&mut *hold)
            .await
            .unwrap();
        let control = control_job(&fixture.state).await;
        let state = fixture.state.clone();
        worker = Some(tokio::spawn(async move {
            jobs::run_one(&state, Workload::Recovery).await
        }));
        let recovering = locks::blocked_by(&fixture.state.db, holder).await;
        assert!(
            !tokio::time::timeout(
                Duration::from_secs(3),
                jobs::run_one(&fixture.state, Workload::Recovery)
            )
            .await
            .unwrap()
            .unwrap()
        );
        assert!(
            tokio::time::timeout(
                Duration::from_secs(3),
                jobs::run_one(&fixture.state, Workload::Control)
            )
            .await
            .unwrap()
            .unwrap()
        );
        assert_done(&fixture.state, control).await;
        let result = tokio::time::timeout(Duration::from_secs(8), worker.as_mut().unwrap())
            .await
            .expect("Domain recovery retained its capacity after the deadline")
            .unwrap();
        assert!(result.is_err());
        worker = None;
        let blockers: Vec<i32> = sqlx::query_scalar("SELECT pg_blocking_pids($1)")
            .bind(recovering)
            .fetch_one(&fixture.state.db)
            .await
            .unwrap();
        assert!(
            blockers.is_empty(),
            "Timed-out recovery left a blocked database statement"
        );
        let mut observer = fixture.state.db.begin().await.unwrap();
        let released: bool =
            sqlx::query_scalar("SELECT pg_try_advisory_xact_lock(hashtextextended($1,0))")
                .bind(format!("foxytail:{}:Recovery", fixture.state.config.schema))
                .fetch_one(&mut *observer)
                .await
                .unwrap();
        assert!(released, "Timed-out recovery retained its capacity lock");
        observer.rollback().await.unwrap();
    })
    .catch_unwind()
    .await;
    hold.rollback().await.unwrap();
    if let Some(worker) = worker {
        worker.abort();
        let _ = worker.await;
    }
    fixture.finish(outcome).await;
}
