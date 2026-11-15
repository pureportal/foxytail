#[path = "support/job_dispatch.rs"]
mod job_dispatch;

use axum::{
    Json, Router,
    extract::{Form, State},
    routing::post,
};
use futures_util::FutureExt;
use media_server::{
    auth::{self, AccountInput},
    config::Config,
    jobs, security,
};
use serde_json::{Value, json};
use std::{
    collections::HashMap,
    sync::{
        Arc,
        atomic::{AtomicUsize, Ordering},
    },
    time::Duration,
};
use tokio::sync::{Notify, Semaphore};
use uuid::Uuid;

#[derive(Clone)]
struct Downloader {
    called: Arc<Notify>,
    released: Arc<Semaphore>,
    calls: Arc<AtomicUsize>,
    nzo: Uuid,
}

async fn download(
    State(state): State<Downloader>,
    Form(form): Form<HashMap<String, String>>,
) -> Json<Value> {
    if state.calls.fetch_add(1, Ordering::SeqCst) == 0 {
        state.called.notify_one();
        state.released.acquire().await.unwrap().forget();
    }
    let collection = form["mode"].as_str();
    let slots = if collection == "queue" {
        json!([{"download_id":state.nzo,"status":"Downloading","percentage":"50"}])
    } else {
        json!([])
    };
    Json(json!({collection:{"slots":slots}}))
}

#[tokio::test]
#[ignore = "Uses configured PostgreSQL and Redis with an isolated schema and downloader boundary"]
async fn an_enqueue_during_execution_survives_the_workers_completion_update() {
    dotenvy::dotenv().ok();
    let mut config = Config::load().unwrap();
    config.schema = format!("test_{}", Uuid::new_v4().simple());
    let schema = config.schema.clone();
    let state = media_server::connect(config, true).await.unwrap();
    let downloader = Downloader {
        called: Arc::new(Notify::new()),
        released: Arc::new(Semaphore::new(0)),
        calls: Arc::new(AtomicUsize::new(0)),
        nzo: Uuid::new_v4(),
    };
    let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
    let origin = format!("http://{}", listener.local_addr().unwrap());
    let app = Router::new()
        .route("/api", post(download))
        .with_state(downloader.clone());
    let server = tokio::spawn(async move {
        axum::serve(listener, app).await.unwrap();
    });
    let mut worker = None;
    let outcome = std::panic::AssertUnwindSafe(async {
        auth::insert_account(&state, AccountInput { name: None, child: false, birth_year: None, rating_offset: 0, username:"admin".into(),password:"Job scheduling test password".into(),adult:true,admin:true }).await.unwrap();
        let profile: Uuid = sqlx::query_scalar("SELECT id FROM profiles LIMIT 1").fetch_one(&state.db).await.unwrap();
        let request = Uuid::new_v4();
        let integration = Uuid::new_v4();
        sqlx::query("INSERT INTO requests(id,profile_id,kind,title,status) VALUES($1,$2,'movie','Job fixture','submitted')").bind(request).bind(profile).execute(&state.db).await.unwrap();
        sqlx::query("INSERT INTO integrations(id,kind,name,base_url,encrypted_secret) VALUES($1,'sabnzbd','Job fixture',$2,$3)").bind(integration).bind(origin).bind(security::encrypt("test-only-key", &state.config.master_key).unwrap()).execute(&state.db).await.unwrap();
        sqlx::query("INSERT INTO acquisitions(id,request_id,integration_id,fingerprint,download_id,status) VALUES($1,$2,$3,'job-fixture',$4,'submitted')").bind(Uuid::new_v4()).bind(request).bind(integration).bind(downloader.nzo.to_string()).execute(&state.db).await.unwrap();
        let key = format!("reconcile:{integration}");
        let job = jobs::enqueue(&state, "reconcile", json!({"integration_id":integration}), key.clone()).await.unwrap();
        let worker_state = state.clone();
        worker = Some(tokio::spawn(async move { job_dispatch::run_next(&worker_state).await.unwrap() }));
        tokio::time::timeout(Duration::from_secs(10), downloader.called.notified()).await.unwrap();
        assert!(!job_dispatch::run_next(&state).await.unwrap());
        assert_eq!(jobs::enqueue(&state, "reconcile", json!({"integration_id":integration}), key).await.unwrap(), job);
        assert!(sqlx::query_scalar::<_, bool>("SELECT reschedule_requested FROM jobs WHERE id=$1").bind(job).fetch_one(&state.db).await.unwrap());
        downloader.released.add_permits(1);
        assert!(tokio::time::timeout(Duration::from_secs(10), worker.as_mut().unwrap()).await.unwrap().as_ref().unwrap());
        let (status, due, requested): (String, bool, bool) = sqlx::query_as("SELECT state,available_at<=clock_timestamp(),reschedule_requested FROM jobs WHERE id=$1").bind(job).fetch_one(&state.db).await.unwrap();
        assert_eq!(status, "queued");
        assert!(due);
        assert!(!requested);
        assert!(job_dispatch::run_next(&state).await.unwrap());
        assert!(!job_dispatch::run_next(&state).await.unwrap());
        assert_eq!(downloader.calls.load(Ordering::SeqCst), 4);
    }).catch_unwind().await;
    if let Some(worker) = worker {
        worker.abort();
    }
    server.abort();
    sqlx::query(sqlx::AssertSqlSafe(format!("DROP SCHEMA {schema} CASCADE")))
        .execute(&state.db)
        .await
        .unwrap();
    state.db.close().await;
    if let Err(panic) = outcome {
        std::panic::resume_unwind(panic);
    }
}

#[tokio::test]
#[ignore = "Uses configured PostgreSQL/Redis to check connection-bound worker capacity"]
async fn completed_failed_and_empty_jobs_release_capacity_before_returning() {
    dotenvy::dotenv().ok();
    let mut config = Config::load().unwrap();
    config.schema = format!("capacity_{}", Uuid::new_v4().simple());
    let schema = config.schema.clone();
    let state = media_server::connect(config, true).await.unwrap();
    let outcome = std::panic::AssertUnwindSafe(async {
        let mut observer = state.db.acquire().await.unwrap();
        for lane in jobs::Workload::ALL {
            let kinds = match lane {
                jobs::Workload::Playback | jobs::Workload::Subtitles | jobs::Workload::Recovery => {
                    vec![None]
                }
                jobs::Workload::Control => vec![None, Some("reconcile")],
                jobs::Workload::Provider => vec![None, Some("provider_operation")],
                jobs::Workload::Artwork => vec![None, Some("artwork_repair")],
                jobs::Workload::Library => vec![None, Some("unknown_job")],
                jobs::Workload::Maintenance => vec![None, Some("release_history_maintenance")],
                jobs::Workload::Assistant => vec![None, Some("ai_import_review")],
            };
            for kind in kinds {
                for _ in 0..5 {
                    if let Some(kind) = kind {
                        jobs::enqueue(
                            &state,
                            kind,
                            json!({"operation_id": Uuid::new_v4()}),
                            Uuid::new_v4().to_string(),
                        )
                        .await
                        .unwrap();
                    }
                    assert_eq!(jobs::run_one(&state, lane).await.unwrap(), kind.is_some());
                    let slot = format!("foxytail:{schema}:{lane:?}");
                    let free: bool =
                        sqlx::query_scalar("SELECT pg_try_advisory_lock(hashtextextended($1,0))")
                            .bind(&slot)
                            .fetch_one(&mut *observer)
                            .await
                            .unwrap();
                    assert!(free, "Capacity remained held after {kind:?} in {lane:?}");
                    assert!(
                        sqlx::query_scalar::<_, bool>(
                            "SELECT pg_advisory_unlock(hashtextextended($1,0))"
                        )
                        .bind(&slot)
                        .fetch_one(&mut *observer)
                        .await
                        .unwrap()
                    );
                    sqlx::query("UPDATE jobs SET state='done'")
                        .execute(&state.db)
                        .await
                        .unwrap();
                }
            }
        }
    })
    .catch_unwind()
    .await;
    sqlx::query(sqlx::AssertSqlSafe(format!("DROP SCHEMA {schema} CASCADE")))
        .execute(&state.db)
        .await
        .unwrap();
    state.db.close().await;
    if let Err(panic) = outcome {
        std::panic::resume_unwind(panic);
    }
}
