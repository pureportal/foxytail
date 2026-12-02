#[path = "support/job_dispatch.rs"]
mod job_dispatch;

use futures_util::FutureExt;
use media_server::{
    AppState,
    auth::{self, AccountInput},
    catalog::schedule::enqueue_due,
    config::Config,
};
use reqwest::{Client, Method, Response};
use serde_json::{Value, json};
use uuid::Uuid;

async fn call(origin: &str, token: &str, method: Method, route: &str, body: Value) -> Response {
    Client::new()
        .request(method, format!("{origin}{route}"))
        .bearer_auth(token)
        .json(&body)
        .send()
        .await
        .unwrap()
}

async fn run_scan(state: &AppState, library: Uuid) {
    let key = format!("scan:{library}");
    loop {
        assert!(job_dispatch::run_next(state).await.unwrap());
        let job: String = sqlx::query_scalar("SELECT state FROM jobs WHERE idempotency_key=$1")
            .bind(&key)
            .fetch_one(&state.db)
            .await
            .unwrap();
        if job != "queued" {
            return;
        }
    }
}

#[tokio::test]
#[ignore = "Uses configured PostgreSQL, Redis and FFmpeg in an isolated schema"]
async fn scheduled_scans_survive_concurrency_busy_jobs_unavailable_roots_and_disabling() {
    dotenvy::dotenv().ok();
    let mut config = Config::load().unwrap();
    config.schema = format!("test_{}", Uuid::new_v4().simple());
    let schema = config.schema.clone();
    let root = tempfile::tempdir().unwrap();
    let media_root = root.path().join("media");
    let media = media_root.join("Music");
    tokio::fs::create_dir_all(&media).await.unwrap();
    config.data_root = root.path().into();
    config.local_http = true;
    let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
    let origin = format!("http://{}", listener.local_addr().unwrap());
    config.public_url = Some(origin.parse().unwrap());
    let state = media_server::connect(config, true).await.unwrap();
    let mut sessions = Vec::new();
    for (username, admin) in [("scheduler", true), ("viewer", false)] {
        let account = auth::insert_account(
            &state,
            AccountInput {
                name: None,
                child: false,
                birth_year: None,
                rating_offset: 0,
                username: username.into(),
                password: Uuid::new_v4().simple().to_string(),
                admin,
                adult: admin,
            },
        )
        .await
        .unwrap();
        let profile = sqlx::query_scalar("SELECT id FROM profiles WHERE account_id=$1")
            .bind(account)
            .fetch_one(&state.db)
            .await
            .unwrap();
        sessions.push(
            auth::new_session(&state, account, profile, "Schedule test", false)
                .await
                .unwrap(),
        );
    }
    let server = tokio::spawn(
        axum::serve(
            listener,
            media_server::router(state.clone()).into_make_service(),
        )
        .into_future(),
    );
    let outcome=std::panic::AssertUnwindSafe(async {
        let token=&sessions[0].0;
        let response=call(&origin,token,Method::POST,"/api/v1/libraries",json!({"name":"Scheduled music","roots":[{"folder":media_root}]})).await;
        assert_eq!(response.status(),200);
        let id:Uuid=response.json::<Value>().await.unwrap()["id"].as_str().unwrap().parse().unwrap();
        let route=format!("/api/v1/libraries/{id}/scan-schedule");
        let initial=call(&origin,token,Method::GET,&route,Value::Null).await.json::<Value>().await.unwrap();
        assert_eq!(initial,json!({"interval_seconds":null,"next_scan_at":null,"revision":0}));
        assert_eq!(call(&origin,&sessions[1].0,Method::GET,&route,Value::Null).await.status(),403);
        assert_eq!(call(&origin,token,Method::GET,&format!("/api/v1/libraries/{}/scan-schedule",Uuid::new_v4()),Value::Null).await.status(),404);
        for interval in [0,299,301,2592060] {
            assert_eq!(call(&origin,token,Method::PUT,&route,json!({"revision":0,"interval_seconds":interval})).await.status(),400);
        }
        let changed=call(&origin,token,Method::PUT,&route,json!({"revision":0,"interval_seconds":300})).await;
        assert_eq!(changed.status(),200);
        let schedule=changed.json::<Value>().await.unwrap();
        assert_eq!(schedule["revision"],1);
        assert!(schedule["next_scan_at"].is_string());
        assert_eq!(enqueue_due(&state).await.unwrap(),0);
        run_scan(&state,id).await;
        assert!(tokio::process::Command::new(&state.config.ffmpeg).args(["-hide_banner","-loglevel","error","-f","lavfi","-i","sine=duration=1","-c:a","flac"]).arg(media.join("Scheduled.flac")).status().await.unwrap().success());
        sqlx::query("UPDATE libraries SET next_scan_at=now()-interval '1 second' WHERE id=$1").bind(id).execute(&state.db).await.unwrap();
        let (first,second)=tokio::join!(enqueue_due(&state),enqueue_due(&state));
        assert_eq!(first.unwrap()+second.unwrap(),1);
        run_scan(&state,id).await;
        let fingerprint:String=sqlx::query_scalar("SELECT f.fingerprint FROM media_files f JOIN items i ON i.id=f.item_id WHERE i.library_id=$1").bind(id).fetch_one(&state.db).await.unwrap();
        let key=format!("scan:{id}");
        for status in ["running","queued"] {
            sqlx::query("UPDATE jobs SET state=$2,reschedule_requested=false WHERE idempotency_key=$1").bind(&key).bind(status).execute(&state.db).await.unwrap();
            sqlx::query("UPDATE libraries SET next_scan_at=now()-interval '1 second' WHERE id=$1").bind(id).execute(&state.db).await.unwrap();
            assert_eq!(enqueue_due(&state).await.unwrap(),0);
            let pending:bool=sqlx::query_scalar("SELECT reschedule_requested FROM jobs WHERE idempotency_key=$1").bind(&key).fetch_one(&state.db).await.unwrap();
            assert!(!pending);
        }
        sqlx::query("UPDATE jobs SET state='failed',attempts=5,error_code='scan_failed' WHERE idempotency_key=$1").bind(&key).execute(&state.db).await.unwrap();
        assert_eq!(enqueue_due(&state).await.unwrap(),1);
        let attempts:i32=sqlx::query_scalar("SELECT attempts FROM jobs WHERE idempotency_key=$1").bind(&key).fetch_one(&state.db).await.unwrap();
        assert_eq!(attempts,0);
        run_scan(&state,id).await;
        let unchanged:String=sqlx::query_scalar("SELECT f.fingerprint FROM media_files f JOIN items i ON i.id=f.item_id WHERE i.library_id=$1").bind(id).fetch_one(&state.db).await.unwrap();
        assert_eq!(unchanged,fingerprint);
        tokio::fs::rename(&media_root,root.path().join("detached")).await.unwrap();
        sqlx::query("UPDATE libraries SET next_scan_at=now()-interval '1 second' WHERE id=$1").bind(id).execute(&state.db).await.unwrap();
        assert_eq!(enqueue_due(&state).await.unwrap(),1);
        run_scan(&state,id).await;
        let (available,count):(bool,i64)=sqlx::query_as("SELECT available,(SELECT count(*) FROM items WHERE library_id=$1) FROM libraries WHERE id=$1").bind(id).fetch_one(&state.db).await.unwrap();
        assert!(!available);assert_eq!(count,1);
        let disabled=call(&origin,token,Method::PUT,&route,json!({"revision":1,"interval_seconds":null})).await;
        assert_eq!(disabled.status(),200);
        assert_eq!(disabled.json::<Value>().await.unwrap(),json!({"revision":2,"interval_seconds":null,"next_scan_at":null}));
        assert_eq!(enqueue_due(&state).await.unwrap(),0);
        assert_eq!(call(&origin,token,Method::PUT,&route,json!({"revision":1,"interval_seconds":600})).await.status(),409);
        assert!(sqlx::query("UPDATE libraries SET next_scan_at=now() WHERE id=$1").bind(id).execute(&state.db).await.is_err());
        sqlx::query("UPDATE libraries SET protected=true WHERE id=$1").bind(id).execute(&state.db).await.unwrap();
        assert_eq!(call(&origin,token,Method::GET,&route,Value::Null).await.status(),404);
        assert_eq!(call(&origin,token,Method::PUT,&route,json!({"revision":2,"interval_seconds":600})).await.status(),404);
        sqlx::query("UPDATE sessions SET unlocked_until=now()+interval '15 minutes' WHERE id=$1").bind(sessions[0].1.session_id).execute(&state.db).await.unwrap();
        assert_eq!(call(&origin,token,Method::GET,&route,Value::Null).await.status(),200);
        sqlx::query("UPDATE sessions SET revoked=true WHERE id=$1").bind(sessions[0].1.session_id).execute(&state.db).await.unwrap();
        assert_eq!(call(&origin,token,Method::PUT,&route,json!({"revision":2,"interval_seconds":600})).await.status(),401);
    }).catch_unwind().await;
    server.abort();
    sqlx::query(sqlx::AssertSqlSafe(format!("DROP SCHEMA {schema} CASCADE")))
        .execute(&state.db)
        .await
        .unwrap();
    state.db.close().await;
    if let Err(panic) = outcome {
        std::panic::resume_unwind(panic)
    }
}
