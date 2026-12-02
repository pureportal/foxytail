#[path = "support/job_dispatch.rs"]
mod job_dispatch;

use axum::{Form, Json, extract::State, routing::post};
use futures_util::FutureExt;
use media_server::{
    AppState,
    auth::{self, AccountInput},
    config::Config,
    jobs, security,
};
use serde_json::{Value, json};
use std::{collections::HashMap, sync::Arc};
use tokio::sync::RwLock;
use uuid::Uuid;

async fn service(
    State(reply): State<Arc<RwLock<Value>>>,
    Form(parameters): Form<HashMap<String, String>>,
) -> Json<Value> {
    let mode = parameters.get("mode").unwrap();
    assert!(matches!(mode.as_str(), "queue" | "history"));
    Json(json!({mode:reply.read().await[mode].clone()}))
}

async fn request_state(state: &AppState, id: Uuid) -> (String, Option<String>) {
    sqlx::query_as("SELECT status,reason FROM requests WHERE id=$1")
        .bind(id)
        .fetch_one(&state.db)
        .await
        .unwrap()
}

#[tokio::test]
#[ignore = "Uses configured PostgreSQL/Redis and a controlled SABnzbd protocol boundary"]
async fn failed_automatic_downloads_search_again_until_the_retry_limit() {
    dotenvy::dotenv().ok();
    let mut config = Config::load().unwrap();
    config.schema = format!("download_retry_{}", Uuid::new_v4().simple());
    let schema = config.schema.clone();
    let directory = tempfile::tempdir().unwrap();
    config.data_root = directory.path().to_owned();
    let state = media_server::connect(config, true).await.unwrap();
    let replies = Arc::new(RwLock::new(
        json!({"queue":{"slots":[]},"history":{"slots":[]}}),
    ));
    let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
    let base_url = format!("http://{}", listener.local_addr().unwrap());
    let router = axum::Router::new()
        .route("/api", post(service))
        .with_state(replies.clone());
    let server = tokio::spawn(async move {
        axum::serve(listener, router).await.unwrap();
    });
    let api_listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
    let api_origin = format!("http://{}", api_listener.local_addr().unwrap());
    let api_router = media_server::router(state.clone());
    let api_server = tokio::spawn(async move {
        axum::serve(api_listener, api_router).await.unwrap();
    });
    let outcome = std::panic::AssertUnwindSafe(async {
        let account = auth::insert_account(
            &state,
            AccountInput { name: None, child: false, birth_year: None, rating_offset: 0,
                username: "requester".into(),
                password: "Long fixture password".into(),
                adult: true,
                admin: true,
            },
        )
        .await
        .unwrap();
        let profile: Uuid = sqlx::query_scalar("SELECT id FROM profiles WHERE account_id=$1")
            .bind(account)
            .fetch_one(&state.db)
            .await
            .unwrap();
        let indexer = Uuid::new_v4();
        let downloader = Uuid::new_v4();
        let library = Uuid::new_v4();
        let secret = security::encrypt("fixture-key", &state.config.master_key).unwrap();
        sqlx::query("INSERT INTO integrations(id,kind,name,base_url,encrypted_secret,priority) VALUES($1,'newznab','Indexer','https://indexer.invalid',$3,1),($2,'sabnzbd','Downloader',$4,$3,NULL)")
            .bind(indexer).bind(downloader).bind(&secret).bind(&base_url).execute(&state.db).await.unwrap();
        sqlx::query("WITH library AS (INSERT INTO libraries(id,name) VALUES($1,'Movies') RETURNING id) INSERT INTO library_folders(id,library_id,kind,path,section,root) SELECT gen_random_uuid(),id,'movie',$2,'movies/tv',$2 FROM library")
            .bind(library).bind(directory.path().join("movies").to_string_lossy().to_string()).execute(&state.db).await.unwrap();
        let request = Uuid::new_v4();
        let generation = Uuid::new_v4();
        sqlx::query("INSERT INTO requests(id,profile_id,kind,title,status) VALUES($1,$2,'movie','Retried movie','submitted')")
            .bind(request).bind(profile).execute(&state.db).await.unwrap();
        sqlx::query("INSERT INTO request_interests(request_id,profile_id) VALUES($1,$2)")
            .bind(request).bind(profile).execute(&state.db).await.unwrap();
        sqlx::query("INSERT INTO request_search_monitors(request_id,generation,profile_id,indexer_id,policy,enabled,interval_seconds,next_search_at,automatic_downloader_id,automatic_library_id,automatic_category) VALUES($1,$2,$3,$4,'{}',true,3600,now()+interval '1 hour',$5,$6,'movies')")
            .bind(request).bind(generation).bind(profile).bind(indexer).bind(downloader).bind(library).execute(&state.db).await.unwrap();
        let search = Uuid::new_v4();
        sqlx::query("INSERT INTO release_searches(id,request_id,indexer_id,profile_id,policy,total) VALUES($1,$2,$3,$4,'{}',6)")
            .bind(search).bind(request).bind(indexer).bind(profile).execute(&state.db).await.unwrap();
        let reconcile = jobs::enqueue(&state, "reconcile", json!({"integration_id":downloader}), format!("reconcile:{downloader}")).await.unwrap();
        let fail = |automatic: bool| {
            let state = &state;
            let replies = &replies;
            async move {
                let candidate = Uuid::new_v4();
                let guid = format!("guid-{candidate}");
                sqlx::query("INSERT INTO release_candidates(id,search_id,guid,release,assessment) VALUES($1,$2,$3,'{}','{}')")
                    .bind(candidate).bind(search).bind(&guid).execute(&state.db).await.unwrap();
                let acquisition = Uuid::new_v4();
                let nzo = Uuid::new_v4().to_string();
                sqlx::query("INSERT INTO acquisitions(id,request_id,integration_id,fingerprint,download_id,status,release_id,library_id) VALUES($1,$2,$3,$4,$5,'downloading',$6,$7)")
                    .bind(acquisition).bind(request).bind(downloader).bind(format!("fingerprint-{acquisition}")).bind(&nzo).bind(candidate).bind(library).execute(&state.db).await.unwrap();
                if automatic {
                    sqlx::query("INSERT INTO automatic_acquisitions(id,request_id,generation,profile_id,indexer_id,release_id,guid_hash,downloader_id,downloader_signature,library_id,category,state,acquisition_id) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,'movies','dispatched',$11)")
                        .bind(Uuid::new_v4()).bind(request).bind(generation).bind(profile).bind(indexer).bind(candidate).bind(security::digest(&guid)).bind(downloader).bind("0".repeat(64)).bind(library).bind(acquisition).execute(&state.db).await.unwrap();
                }
                sqlx::query("UPDATE requests SET status='downloading',reason='download_active' WHERE id=$1")
                    .bind(request).execute(&state.db).await.unwrap();
                *replies.write().await = json!({"queue":{"slots":[]},"history":{"slots":[{"download_id":nzo,"status":"Failed","loaded":false,"percentage":"0","filename":format!("foxytail-{acquisition}"),"name":format!("foxytail-{acquisition}"),"storage":null}]}});
                sqlx::query("UPDATE jobs SET available_at=now() WHERE id=$1").bind(reconcile).execute(&state.db).await.unwrap();
                assert!(job_dispatch::run_next(state).await.unwrap());
                let acquisition_status: String = sqlx::query_scalar("SELECT status FROM acquisitions WHERE id=$1")
                    .bind(acquisition).fetch_one(&state.db).await.unwrap();
                assert_eq!(acquisition_status, "needs_attention");
                let search_due: bool = sqlx::query_scalar("SELECT next_search_at<=clock_timestamp() FROM request_search_monitors WHERE request_id=$1")
                    .bind(request).fetch_one(&state.db).await.unwrap();
                let queued: bool = sqlx::query_scalar("SELECT EXISTS(SELECT 1 FROM jobs WHERE kind='release_search' AND idempotency_key=$1 AND state='queued' AND available_at<=clock_timestamp())")
                    .bind(format!("release_search:{request}")).fetch_one(&state.db).await.unwrap();
                sqlx::query("DELETE FROM jobs WHERE kind='release_search'").execute(&state.db).await.unwrap();
                sqlx::query("UPDATE request_search_monitors SET next_search_at=now()+interval '1 hour' WHERE request_id=$1")
                    .bind(request).execute(&state.db).await.unwrap();
                (request_state(state, request).await, search_due && queued)
            }
        };
        let retry = (("monitoring".to_owned(), Some("download_retry".to_owned())), true);
        let stop = (("needs_attention".to_owned(), Some("download_failed".to_owned())), false);
        for _ in 0..3 {
            assert_eq!(fail(true).await, retry);
        }
        assert_eq!(fail(true).await, stop);
        let client = reqwest::Client::new();
        let login = client
            .post(format!("{api_origin}/api/v1/auth/login"))
            .json(&json!({"username":"requester","password":"Long fixture password"}))
            .send()
            .await
            .unwrap();
        assert_eq!(login.status(), 200);
        let cookie = login.headers()["set-cookie"].to_str().unwrap().split(';').next().unwrap().to_owned();
        let csrf = login.json::<Value>().await.unwrap()["csrf"].as_str().unwrap().to_owned();
        let resumed = client
            .patch(format!("{api_origin}/api/v1/requests/{request}"))
            .header("Cookie", &cookie)
            .header("X-CSRF-Token", &csrf)
            .json(&json!({"status":"monitoring"}))
            .send()
            .await
            .unwrap();
        assert_eq!(resumed.status(), 204);
        let detail: Value = client
            .get(format!("{api_origin}/api/v1/requests/{request}"))
            .header("Cookie", &cookie)
            .send()
            .await
            .unwrap()
            .json()
            .await
            .unwrap();
        assert_eq!(detail["request"]["status"], "monitoring");
        assert_eq!(detail["request"]["activity"]["searching"], true, "{detail}");
        let queued: bool = sqlx::query_scalar("SELECT EXISTS(SELECT 1 FROM jobs WHERE kind='release_search' AND idempotency_key=$1 AND state='queued' AND available_at<=clock_timestamp())")
            .bind(format!("release_search:{request}")).fetch_one(&state.db).await.unwrap();
        assert!(queued, "Resuming searches right away");
        sqlx::query("DELETE FROM jobs WHERE kind='release_search'").execute(&state.db).await.unwrap();
        sqlx::query("UPDATE request_search_monitors SET next_search_at=now()+interval '1 hour' WHERE request_id=$1")
            .bind(request).execute(&state.db).await.unwrap();
        assert_eq!(fail(true).await, retry, "Resuming after attention starts a new retry budget");
        assert_eq!(fail(false).await, stop, "Manually chosen releases wait for a decision");
        sqlx::query("UPDATE request_search_monitors SET automatic_downloader_id=NULL,automatic_library_id=NULL,automatic_category=NULL WHERE request_id=$1")
            .bind(request).execute(&state.db).await.unwrap();
        assert_eq!(fail(true).await, stop, "Requests without automatic downloads wait for a decision");
    })
    .catch_unwind()
    .await;
    server.abort();
    api_server.abort();
    sqlx::query(sqlx::AssertSqlSafe(format!("DROP SCHEMA {schema} CASCADE")))
        .execute(&state.db)
        .await
        .unwrap();
    state.db.close().await;
    if let Err(panic) = outcome {
        std::panic::resume_unwind(panic);
    }
}
