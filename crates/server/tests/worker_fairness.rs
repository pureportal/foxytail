#[path = "support/pairing.rs"]
#[allow(dead_code)]
mod pairing;

use futures_util::FutureExt;
use media_server::jobs::{self, Workload};
use pairing::Fixture;
use serde_json::{Value, json};
use std::{panic::AssertUnwindSafe, time::Duration};
use uuid::Uuid;

async fn enqueue(fixture: &Fixture, kind: &str, payload: Value) -> Uuid {
    jobs::enqueue(
        &fixture.state,
        kind,
        payload,
        format!("worker_fairness:{}", Uuid::new_v4()),
    )
    .await
    .unwrap()
}

async fn run_one(fixture: &Fixture, workload: Workload) -> bool {
    tokio::time::timeout(
        Duration::from_secs(10),
        jobs::run_one(&fixture.state, workload),
    )
    .await
    .expect("The worker did not finish within its control-query deadline")
    .expect("The worker could not claim or finalize its job")
}

async fn assert_claimed(fixture: &Fixture, id: Uuid) {
    let (state, attempts, lease_released): (String, i32, bool) = sqlx::query_as(
        "SELECT state,attempts,lease_owner IS NULL AND lease_until IS NULL FROM jobs WHERE id=$1",
    )
    .bind(id)
    .fetch_one(&fixture.state.db)
    .await
    .unwrap();
    assert!(
        state == "done" || (state == "queued" && attempts == 1),
        "Job {id} was not claimed exactly once: state={state}, attempts={attempts}"
    );
    assert!(lease_released, "Job {id} retained its execution lease");
}

async fn assert_unclaimed(fixture: &Fixture, id: Uuid) {
    let record: (String, i32, bool) = sqlx::query_as(
        "SELECT state,attempts,lease_owner IS NULL AND lease_until IS NULL FROM jobs WHERE id=$1",
    )
    .bind(id)
    .fetch_one(&fixture.state.db)
    .await
    .unwrap();
    assert_eq!(
        record,
        ("queued".into(), 0, true),
        "Job {id} was claimed before its turn"
    );
}

#[tokio::test]
#[ignore = "Uses configured PostgreSQL/Redis and an isolated schema"]
async fn a_running_stream_does_not_block_preparing_another_stream() {
    let fixture = Fixture::new().await;
    eprintln!("Worker playback schema: {}", fixture.state.config.schema);
    let mut held_capacity = None;
    let outcome = AssertUnwindSafe(async {
        let transcode = enqueue(
            &fixture,
            "transcode",
            json!({"artifact_id": Uuid::new_v4()}),
        )
        .await;
        held_capacity = Some(fixture.state.db.begin().await.unwrap());
        let acquired: bool =
            sqlx::query_scalar("SELECT pg_try_advisory_xact_lock(hashtextextended($1,0))")
                .bind(format!(
                    "foxytail:{}:{:?}",
                    fixture.state.config.schema,
                    Workload::Playback
                ))
                .fetch_one(&mut **held_capacity.as_mut().unwrap())
                .await
                .unwrap();
        assert!(acquired, "The test could not reserve Playback capacity");
        assert!(run_one(&fixture, Workload::Playback).await);
        assert_claimed(&fixture, transcode).await;
    })
    .catch_unwind()
    .await;
    let cleanup = AssertUnwindSafe(async {
        if let Some(transaction) = held_capacity.take() {
            transaction.rollback().await.unwrap();
        }
    })
    .catch_unwind()
    .await;
    fixture.finish(outcome.and(cleanup)).await;
}

#[tokio::test]
#[ignore = "Uses configured PostgreSQL/Redis and an isolated schema"]
async fn old_download_submissions_keep_fifo_order_during_fresh_reconciliation() {
    let fixture = Fixture::new().await;
    eprintln!("Worker FIFO schema: {}", fixture.state.config.schema);
    let outcome = AssertUnwindSafe(async {
        let mut submissions = Vec::new();
        for _ in 0..3 {
            submissions.push(
                enqueue(
                    &fixture,
                    "download_submit",
                    json!({"acquisition_id": Uuid::new_v4()}),
                )
                .await,
            );
        }
        submissions.sort_unstable();
        sqlx::query(
            "UPDATE jobs SET available_at=now()-interval '10 minutes',created_at=now()-CASE WHEN id=$2 THEN interval '3 minutes' ELSE interval '2 minutes' END WHERE id=ANY($1)",
        )
        .bind(&submissions)
        .bind(submissions[0])
        .execute(&fixture.state.db)
        .await
        .unwrap();

        let mut reconciliations = Vec::new();
        for (index, submission) in submissions.iter().copied().enumerate() {
            reconciliations.push(
                enqueue(
                    &fixture,
                    "reconcile",
                    json!({"integration_id": Uuid::new_v4()}),
                )
                .await,
            );

            assert!(run_one(&fixture, Workload::Control).await);
            assert_claimed(&fixture, submission).await;
            for pending in submissions
                .iter()
                .skip(index + 1)
                .chain(reconciliations.iter())
            {
                assert_unclaimed(&fixture, *pending).await;
            }
            sqlx::query("UPDATE jobs SET available_at=now()+interval '1 hour' WHERE id=$1")
                .bind(submission)
                .execute(&fixture.state.db)
                .await
                .unwrap();
        }
    })
    .catch_unwind()
    .await;
    fixture.finish(outcome).await;
}

#[tokio::test]
#[ignore = "Uses configured PostgreSQL/Redis and an isolated schema"]
async fn generated_job_workloads_cover_all_six_execution_workloads() {
    let fixture = Fixture::new().await;
    eprintln!(
        "Worker classification schema: {}",
        fixture.state.config.schema
    );
    let outcome = AssertUnwindSafe(async {
        let generated: String = sqlx::query_scalar(
            "SELECT is_generated FROM information_schema.columns WHERE table_schema=current_schema() AND table_name='jobs' AND column_name='workload'",
        )
        .fetch_one(&fixture.state.db)
        .await
        .unwrap();
        assert_eq!(generated, "ALWAYS");

        let cases = [
            (
                "transcode",
                json!({"artifact_id": Uuid::new_v4()}),
                "playback",
            ),
            (
                "download_submit",
                json!({"acquisition_id": Uuid::new_v4()}),
                "control",
            ),
            (
                "reconcile",
                json!({"integration_id": Uuid::new_v4()}),
                "control",
            ),
            (
                "provider_operation",
                json!({"operation_id": Uuid::new_v4()}),
                "provider",
            ),
            (
                "artwork_repair",
                json!({"target": Uuid::new_v4()}),
                "artwork",
            ),
            (
                "provider_operation",
                json!({"operation_id": Uuid::new_v4(), "workload": "artwork"}),
                "artwork",
            ),
            ("scan", json!({"library_id": Uuid::new_v4()}), "library"),
            (
                "release_history_maintenance",
                json!({"fairness_test_id": Uuid::new_v4()}),
                "maintenance",
            ),
            ("segment_detection", json!({}), "analysis"),
        ];
        for (kind, payload, expected) in cases {
            let id = enqueue(&fixture, kind, payload.clone()).await;
            let workload: String = sqlx::query_scalar("SELECT workload FROM jobs WHERE id=$1")
                .bind(id)
                .fetch_one(&fixture.state.db)
                .await
                .unwrap();
            assert_eq!(workload, expected, "Incorrect workload for {kind}: {payload}");

            if kind == "provider_operation" && expected == "provider" {
                sqlx::query(
                    "UPDATE jobs SET payload=jsonb_set(payload,'{workload}','\"artwork\"'::jsonb) WHERE id=$1",
                )
                .bind(id)
                .execute(&fixture.state.db)
                .await
                .unwrap();
                let updated: String =
                    sqlx::query_scalar("SELECT workload FROM jobs WHERE id=$1")
                        .bind(id)
                        .fetch_one(&fixture.state.db)
                        .await
                        .unwrap();
                assert_eq!(updated, "artwork");

                sqlx::query("UPDATE jobs SET payload=$2 WHERE id=$1")
                    .bind(id)
                    .bind(payload)
                    .execute(&fixture.state.db)
                    .await
                    .unwrap();
                let restored: String =
                    sqlx::query_scalar("SELECT workload FROM jobs WHERE id=$1")
                        .bind(id)
                        .fetch_one(&fixture.state.db)
                        .await
                        .unwrap();
                assert_eq!(restored, "provider");
            }
        }
    })
    .catch_unwind()
    .await;
    fixture.finish(outcome).await;
}

#[tokio::test]
#[ignore = "Uses configured PostgreSQL/Redis and an isolated schema"]
async fn held_artwork_capacity_does_not_block_provider_jobs() {
    let fixture = Fixture::new().await;
    eprintln!("Worker artwork schema: {}", fixture.state.config.schema);
    let mut held_capacity = None;
    let outcome = AssertUnwindSafe(async {
        let artwork = enqueue(
            &fixture,
            "artwork_repair",
            json!({"target": Uuid::new_v4()}),
        )
        .await;
        let provider = enqueue(
            &fixture,
            "provider_operation",
            json!({"operation_id": Uuid::new_v4()}),
        )
        .await;

        held_capacity = Some(fixture.state.db.begin().await.unwrap());
        let capacity_key = format!(
            "foxytail:{}:{:?}",
            fixture.state.config.schema,
            Workload::Artwork
        );
        let acquired: bool =
            sqlx::query_scalar("SELECT pg_try_advisory_xact_lock(hashtextextended($1,0))")
                .bind(capacity_key)
                .fetch_one(&mut **held_capacity.as_mut().unwrap())
                .await
                .unwrap();
        assert!(acquired, "The test could not reserve Artwork capacity");

        assert!(!run_one(&fixture, Workload::Artwork).await);
        assert_unclaimed(&fixture, artwork).await;
        assert!(run_one(&fixture, Workload::Provider).await);
        assert_claimed(&fixture, provider).await;
        assert_unclaimed(&fixture, artwork).await;

        held_capacity.take().unwrap().rollback().await.unwrap();
        assert!(run_one(&fixture, Workload::Artwork).await);
        assert_claimed(&fixture, artwork).await;
    })
    .catch_unwind()
    .await;
    let cleanup = AssertUnwindSafe(async {
        if let Some(transaction) = held_capacity.take() {
            transaction.rollback().await.unwrap();
        }
    })
    .catch_unwind()
    .await;
    fixture.finish(outcome.and(cleanup)).await;
}
