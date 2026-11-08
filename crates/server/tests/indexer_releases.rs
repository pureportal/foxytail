#[path = "support/job_dispatch.rs"]
mod job_dispatch;

use axum::{
    Json,
    extract::{Query, State},
    http::{StatusCode, header},
    response::IntoResponse,
    routing::{get, post},
};
#[path = "indexer_releases/selection.rs"]
mod selection;
#[path = "support/server.rs"]
mod server;
use futures_util::FutureExt;
use media_server::{
    auth::{self, AccountInput},
    config::Config,
};
use reqwest::{Client, Method};
use serde_json::{Value, json};
use std::{
    collections::HashMap,
    sync::{
        Arc,
        atomic::{AtomicUsize, Ordering},
    },
};
use tokio::sync::{Notify, RwLock};
use uuid::Uuid;

#[derive(Clone)]
struct Fixture {
    mode: Arc<RwLock<String>>,
    grabs: Arc<AtomicUsize>,
    submissions: Arc<AtomicUsize>,
    searches: Arc<AtomicUsize>,
    started: Arc<Notify>,
    resume: Arc<Notify>,
}

async fn indexer(
    State(fixture): State<Fixture>,
    Query(query): Query<HashMap<String, String>>,
) -> axum::response::Response {
    assert_eq!(
        query.get("apikey").map(String::as_str),
        Some("indexer-secret")
    );
    let mode = fixture.mode.read().await.clone();
    if mode == "redirect" {
        return (
            StatusCode::FOUND,
            [(
                header::LOCATION,
                "http://169.254.169.254/private?apikey=must-not-follow",
            )],
        )
            .into_response();
    }
    let body: String = match query.get("t").map(String::as_str).unwrap() {
        "caps" => "<caps><limits max='100' default='50'/><searching><music-search available='yes' supportedParams='album,artist'/><movie-search available='no' supportedParams='q'/></searching><categories><category id='3000' name='Audio'><subcat id='3040' name='Lossless'/></category></categories></caps>".into(),
        "music" => {
            fixture.searches.fetch_add(1, Ordering::SeqCst);
            if mode == "paused" { fixture.started.notify_one(); fixture.resume.notified().await; }
            assert_eq!(query["cat"], "3000"); assert_eq!(query["o"], "xml"); assert_eq!(query["album"], "Test Album");
            if mode == "malformed" { "<rss/>".into() }
            else { "<rss xmlns:n='http://www.newznab.com/DTD/2010/feeds/attributes/'><channel><n:response offset='0' total='3'/><item><title>Test.Album.FLAC-TEAM</title><guid>good</guid><link>http://169.254.169.254/private?apikey=must-not-follow</link><n:attr name='category' value='3040'/><n:attr name='size' value='1024'/><n:attr name='team' value='TEAM'/></item><item><title>Test.Album.MP3</title><guid>wrong-format</guid><n:attr name='category' value='3010'/><n:attr name='size' value='500'/></item><item><title>Test.Album.FLAC.Password</title><guid>passworded</guid><n:attr name='category' value='3040'/><n:attr name='size' value='1024'/><n:attr name='password' value='1'/></item></channel></rss>".into() }
        },
        "get" => { assert_eq!(query["id"], "good"); fixture.grabs.fetch_add(1, Ordering::SeqCst); if mode == "pause-get" { fixture.started.notify_one(); fixture.resume.notified().await; } include_str!("fixtures/valid.nzb").into() },
        _ => panic!("Unexpected indexer function"),
    };
    ([(header::CONTENT_TYPE, "application/xml")], body).into_response()
}

async fn downloader(State(fixture): State<Fixture>, body: String) -> Json<Value> {
    assert!(
        body.contains("downloader-secret")
            && body.contains("foxytail-")
            && body.contains("Synthetic")
    );
    fixture.submissions.fetch_add(1, Ordering::SeqCst);
    if *fixture.mode.read().await == "reject-sab" {
        return Json(json!({"status":false,"error":"private-provider-path"}));
    }
    Json(json!({"status":true,"nzo_ids":[Uuid::new_v4().to_string()]}))
}

async fn run_operation(
    state: &media_server::AppState,
    client: &Client,
    origin: &str,
    cookie: &str,
    response: reqwest::Response,
) -> Value {
    assert_eq!(response.status(), 202);
    let operation: Value = response.json().await.unwrap();
    assert!(job_dispatch::run_next(state).await.unwrap());
    client
        .get(format!(
            "{origin}/api/v1/provider-operations/{}",
            operation["id"].as_str().unwrap()
        ))
        .header("Cookie", cookie)
        .send()
        .await
        .unwrap()
        .json()
        .await
        .unwrap()
}

#[tokio::test]
#[ignore = "Uses configured PostgreSQL/Redis and controlled Newznab/SABnzbd boundaries"]
async fn capabilities_scored_review_scoped_selection_and_cancellation() {
    dotenvy::dotenv().ok();
    let mut config = Config::load().unwrap();
    config.schema = format!("indexer_{}", Uuid::new_v4().simple());
    let schema = config.schema.clone();
    let directory = tempfile::tempdir().unwrap();
    config.data_root = directory.path().into();
    config.local_http = true;
    let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
    let origin = format!("http://{}", listener.local_addr().unwrap());
    config.public_url = Some(origin.parse().unwrap());
    let state = media_server::connect(config, true).await.unwrap();
    auth::insert_account(
        &state,
        AccountInput {
            name: None,
            child: false,
            username: "admin".into(),
            password: "Release test password".into(),
            adult: true,
            admin: true,
        },
    )
    .await
    .unwrap();
    auth::insert_account(
        &state,
        AccountInput {
            name: None,
            child: false,
            username: "viewer".into(),
            password: "Release test password".into(),
            adult: true,
            admin: false,
        },
    )
    .await
    .unwrap();
    let server_state = state.clone();
    let server = tokio::spawn(async move {
        axum::serve(listener, media_server::router(server_state))
            .await
            .unwrap();
    });
    let fixture = Fixture {
        mode: Arc::new(RwLock::new("normal".into())),
        grabs: Arc::new(AtomicUsize::new(0)),
        submissions: Arc::new(AtomicUsize::new(0)),
        searches: Arc::new(AtomicUsize::new(0)),
        started: Arc::new(Notify::new()),
        resume: Arc::new(Notify::new()),
    };
    let fixture_listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
    let indexer_origin = format!("http://{}/indexer", fixture_listener.local_addr().unwrap());
    let downloader_origin = format!(
        "http://{}/downloader",
        fixture_listener.local_addr().unwrap()
    );
    let fixture_router = axum::Router::new()
        .route("/indexer/api", get(indexer))
        .route("/downloader/api", post(downloader))
        .with_state(fixture.clone());
    let fixture_server = tokio::spawn(async move {
        axum::serve(fixture_listener, fixture_router).await.unwrap();
    });
    let outcome = std::panic::AssertUnwindSafe(async {
        let client = Client::new();
        let login = client.post(format!("{origin}/api/v1/auth/login")).json(&json!({"username":"admin","password":"Release test password"})).send().await.unwrap();
        let cookie = login.headers()["set-cookie"].to_str().unwrap().split(';').next().unwrap().to_owned(); let identity: Value = login.json().await.unwrap();
        let call = |method, path: String, body: Value| client.request(method, format!("{origin}/api/v1{path}")).header("Cookie", &cookie).header("X-CSRF-Token", identity["csrf"].as_str().unwrap()).json(&body).send();
        let indexer: Value = call(Method::POST, "/integrations".into(), json!({"kind":"newznab","name":"Indexer","base_url":indexer_origin,"secret":"indexer-secret"})).await.unwrap().json().await.unwrap(); let indexer = indexer["id"].as_str().unwrap();
        let incoming = directory.path().join("incoming"); let library_root = directory.path().join("library"); tokio::fs::create_dir_all(&incoming).await.unwrap(); tokio::fs::create_dir_all(&library_root).await.unwrap();
        let downloader: Value = call(Method::POST, "/integrations".into(), json!({"kind":"sabnzbd","name":"Downloader","base_url":downloader_origin,"secret":"downloader-secret","options":{"download_path":{"remote_root":"/downloads","local_root":incoming}}})).await.unwrap().json().await.unwrap(); let downloader = downloader["id"].as_str().unwrap();
        let library: Value = call(Method::POST, "/libraries".into(), json!({"name":"Managed","managed":true,"folders":[{"kind":"music","path":library_root}]})).await.unwrap().json().await.unwrap();
        let request: Value = call(Method::POST, "/requests".into(), json!({"kind":"music","title":"Test Album"})).await.unwrap().json().await.unwrap(); let request = request["id"].as_str().unwrap();
        let search_path = format!("/requests/{request}/release-search"); let body = json!({"indexer_id":indexer,"policy":{"format":"flac","min_size":1024,"max_size":1024,"preferred_groups":["TEAM"]}});
        let caps = call(Method::POST, format!("/integrations/{indexer}/capabilities"), Value::Null).await.unwrap(); assert_eq!(caps.status(),202);
        let operation: Value = caps.json().await.unwrap();
        sqlx::query("UPDATE jobs SET state='done' WHERE kind<>'provider_operation'").execute(&state.db).await.unwrap();
        assert!(job_dispatch::run_next(&state).await.unwrap());
        let caps:Value = call(Method::GET, format!("/provider-operations/{}",operation["id"].as_str().unwrap()), Value::Null).await.unwrap().json().await.unwrap();
        assert_eq!(caps["state"],"ready","{caps}"); assert_eq!(caps["result"]["type"],"capabilities");
        let invalid = call(Method::POST, search_path.clone(), json!({"indexer_id":indexer,"policy":{"max_size":0}})).await.unwrap(); assert_eq!(invalid.status(),400);
        let operation = run_operation(&state,&client,&origin,&cookie,call(Method::POST,search_path.clone(),body.clone()).await.unwrap()).await;
        assert_eq!(operation["state"],"ready","{operation}"); assert_eq!(operation["result"]["request_id"],request);
        let search = operation["result"]["search"].clone();
        let candidates = search["candidates"].as_array().unwrap(); assert_eq!(candidates.len(),3); assert_eq!(search["total"],3); assert_eq!(candidates[0]["release"]["title"], "Test.Album.FLAC-TEAM"); assert_eq!(candidates[0]["assessment"]["score"],180); assert_eq!(candidates[0]["assessment"]["eligible"],true); assert!(!search.to_string().contains("must-not-follow")); assert!(!search.to_string().contains("secret"));
        sqlx::query("UPDATE jobs SET state='done'").execute(&state.db).await.unwrap();
        let monitor_path = format!("/requests/{request}/search-monitor");
        let monitor_body = json!({"indexer_id":indexer,"policy":body["policy"],"enabled":true,"interval_seconds":300,"next_search_at":chrono::Utc::now()+chrono::Duration::hours(1)});
        assert_eq!(call(Method::PUT,monitor_path.clone(),monitor_body.clone()).await.unwrap().status(),200);
        assert!(!job_dispatch::run_next(&state).await.unwrap());
        sqlx::query("UPDATE jobs SET available_at=now() WHERE kind='release_search'").execute(&state.db).await.unwrap();
        assert!(job_dispatch::run_next(&state).await.unwrap());
        assert_eq!(fixture.searches.load(Ordering::SeqCst),1);
        sqlx::query("UPDATE request_search_monitors SET next_search_at=now()").execute(&state.db).await.unwrap();
        sqlx::query("UPDATE jobs SET available_at=now() WHERE kind='release_search'").execute(&state.db).await.unwrap();
        assert!(job_dispatch::run_next(&state).await.unwrap());
        let monitor: Value = call(Method::GET,monitor_path.clone(),Value::Null).await.unwrap().json().await.unwrap(); assert_eq!(monitor["enabled"],true); assert!(monitor["last_search_at"].is_string()); assert!(monitor["last_error"].is_null());assert_eq!(fixture.searches.load(Ordering::SeqCst),2,"Monitor: {monitor}");
        let (queued,attempts):(String,i32)=sqlx::query_as("SELECT state,attempts FROM jobs WHERE kind='release_search'").fetch_one(&state.db).await.unwrap();assert_eq!((queued.as_str(),attempts),("queued",0));
        let selected = candidates[0]["id"].as_str().unwrap(); let rejected = candidates[1]["id"].as_str().unwrap();
        let selection = json!({"downloader_id":downloader,"library_id":library["id"]});
        let reject = call(Method::POST, format!("/requests/{request}/releases/{rejected}/submit"), selection.clone()).await.unwrap(); assert_eq!(reject.status(),409); assert_eq!(fixture.grabs.load(Ordering::SeqCst),0);
        let viewer_login = client.post(format!("{origin}/api/v1/auth/login")).json(&json!({"username":"viewer","password":"Release test password"})).send().await.unwrap(); let viewer_cookie = viewer_login.headers()["set-cookie"].to_str().unwrap().split(';').next().unwrap().to_owned();
        assert_eq!(client.get(format!("{origin}/api/v1/requests/{request}/releases")).header("Cookie",viewer_cookie).send().await.unwrap().status(),403);
        *fixture.mode.write().await="malformed".into();
        let invalid = run_operation(&state,&client,&origin,&cookie,call(Method::POST,search_path.clone(),body.clone()).await.unwrap()).await;
        assert_eq!(invalid["state"],"failed","{invalid}");assert_eq!(invalid["error_code"],"invalid_indexer_response");
        *fixture.mode.write().await="redirect".into();
        let redirected = run_operation(&state,&client,&origin,&cookie,call(Method::POST,search_path.clone(),body.clone()).await.unwrap()).await;
        assert!(redirected["result"].is_null());assert!(redirected["error_code"].is_string());
        assert_eq!(call(Method::DELETE,format!("/provider-operations/{}",redirected["id"].as_str().unwrap()),Value::Null).await.unwrap().status(),204);
        *fixture.mode.write().await="normal".into();
        let listed: Value = call(Method::GET,format!("/requests/{request}/releases"),Value::Null).await.unwrap().json().await.unwrap(); assert_eq!(listed["items"].as_array().unwrap().len(),6);
        let operation=run_operation(&state,&client,&origin,&cookie,call(Method::POST,format!("/requests/{request}/releases/{selected}/submit"),selection.clone()).await.unwrap()).await;
        assert_eq!(operation["state"],"ready","{operation}");let acquired=operation["result"].clone();
        sqlx::query("UPDATE jobs SET state='done' WHERE kind NOT IN ('download_submit','release_search')").execute(&state.db).await.unwrap();
        assert!(job_dispatch::run_next(&state).await.unwrap());
        assert_eq!(fixture.submissions.load(Ordering::SeqCst),1); assert_eq!(fixture.grabs.load(Ordering::SeqCst),1);
        let release_id: Uuid = sqlx::query_scalar("SELECT release_id FROM acquisitions WHERE id=$1").bind(acquired["acquisition_id"].as_str().unwrap().parse::<Uuid>().unwrap()).fetch_one(&state.db).await.unwrap(); assert_eq!(release_id.to_string(),selected);
        assert_eq!(call(Method::POST,format!("/requests/{request}/releases/{selected}/submit"),selection.clone()).await.unwrap().status(),409); assert_eq!(fixture.submissions.load(Ordering::SeqCst),1);
        let history: Value = call(Method::GET,format!("/requests/{request}"),Value::Null).await.unwrap().json().await.unwrap(); assert!(history["history"].as_array().unwrap().iter().any(|entry| entry["reason"]=="release_selected"));
        sqlx::query("UPDATE requests SET status='monitoring' WHERE id=$1").bind(request.parse::<Uuid>().unwrap()).execute(&state.db).await.unwrap();
        sqlx::query("UPDATE release_searches SET created_at=now()-interval '25 hours'").execute(&state.db).await.unwrap(); assert_eq!(call(Method::POST,format!("/requests/{request}/releases/{selected}/submit"),selection.clone()).await.unwrap().status(),404);
        assert_eq!(call(Method::PATCH,format!("/requests/{request}"),json!({"status":"cancelled"})).await.unwrap().status(),204); assert_eq!(call(Method::POST,search_path,body).await.unwrap().status(),409);
        let calls=fixture.searches.load(Ordering::SeqCst);
        sqlx::query("UPDATE jobs SET state='done' WHERE kind<>'release_search'").execute(&state.db).await.unwrap();
        sqlx::query("UPDATE jobs SET available_at=now() WHERE kind='release_search'").execute(&state.db).await.unwrap();
        assert!(job_dispatch::run_next(&state).await.unwrap()); assert_eq!(fixture.searches.load(Ordering::SeqCst),calls);
        assert_eq!(sqlx::query_scalar::<_,String>("SELECT state FROM jobs WHERE kind='release_search'").fetch_one(&state.db).await.unwrap(),"done");
        sqlx::query("UPDATE jobs SET state='done'").execute(&state.db).await.unwrap();
        let raced: Value=call(Method::POST,"/requests".into(),json!({"kind":"music","title":"Test Album"})).await.unwrap().json().await.unwrap();let raced=raced["id"].as_str().unwrap();
        *fixture.mode.write().await="paused".into();
        let queued=call(Method::POST,format!("/requests/{raced}/release-search"),json!({"indexer_id":indexer,"policy":{"format":"flac"}})).await.unwrap();
        assert_eq!(queued.status(),202);let queued:Value=queued.json().await.unwrap();
        let worker_state=state.clone();let worker=tokio::spawn(async move {job_dispatch::run_next(&worker_state).await.unwrap()});
        tokio::time::timeout(std::time::Duration::from_secs(15),fixture.started.notified()).await.unwrap();
        assert_eq!(call(Method::PATCH,format!("/requests/{raced}"),json!({"status":"cancelled"})).await.unwrap().status(),204);
        assert!(tokio::time::timeout(std::time::Duration::from_secs(4),worker).await.unwrap().unwrap());
        fixture.resume.notify_waiters();
        let stopped:Value=call(Method::GET,format!("/provider-operations/{}",queued["id"].as_str().unwrap()),Value::Null).await.unwrap().json().await.unwrap();
        assert_eq!(stopped["state"],"cancelled"); assert!(stopped["result"].is_null());
        assert_eq!(sqlx::query_scalar::<_,i64>("SELECT count(*) FROM release_searches WHERE request_id=$1").bind(raced.parse::<Uuid>().unwrap()).fetch_one(&state.db).await.unwrap(),0);
        let monitored: Value=call(Method::POST,"/requests".into(),json!({"kind":"music","title":"Test Album"})).await.unwrap().json().await.unwrap();let monitored=monitored["id"].as_str().unwrap();
        let monitored_path=format!("/requests/{monitored}/search-monitor");let policy=json!({"indexer_id":indexer,"policy":{"format":"flac"},"enabled":true,"interval_seconds":300});
        assert_eq!(call(Method::PUT,monitored_path.clone(),policy.clone()).await.unwrap().status(),200);
        let due:bool=sqlx::query_scalar("SELECT available_at<=clock_timestamp() FROM jobs WHERE idempotency_key=$1").bind(format!("release_search:{monitored}")).fetch_one(&state.db).await.unwrap();
        assert!(due,"An immediate schedule must use the database clock");
        let worker_state=state.clone();let worker=tokio::spawn(async move {job_dispatch::run_next(&worker_state).await.unwrap()});
        tokio::time::timeout(std::time::Duration::from_secs(15),fixture.started.notified()).await.unwrap();
        let revision:Uuid=sqlx::query_scalar("SELECT generation FROM request_search_monitors WHERE request_id=$1").bind(monitored.parse::<Uuid>().unwrap()).fetch_one(&state.db).await.unwrap();
        assert_eq!(call(Method::PUT,monitored_path.clone(),json!({"generation":revision,"indexer_id":indexer,"policy":{"format":"mp3"},"enabled":true,"interval_seconds":600,"next_search_at":chrono::Utc::now()+chrono::Duration::hours(1)})).await.unwrap().status(),200);
        fixture.resume.notify_one(); assert!(worker.await.unwrap());
        let changed:Value=call(Method::GET,monitored_path,Value::Null).await.unwrap().json().await.unwrap();assert_eq!(changed["policy"]["format"],"mp3");assert_eq!(changed["interval_seconds"],600);assert!(changed["last_search_at"].is_null());assert!(changed["last_error"].is_null());
        assert_eq!(sqlx::query_scalar::<_,i64>("SELECT count(*) FROM release_searches WHERE request_id=$1").bind(monitored.parse::<Uuid>().unwrap()).fetch_one(&state.db).await.unwrap(),0);
        *fixture.mode.write().await="reject-sab".into();
        sqlx::query("UPDATE jobs SET state='done'").execute(&state.db).await.unwrap();
        let rejected=call(Method::POST,format!("/integrations/{downloader}/action"),json!({"action":"submit","request_id":monitored,"library_id":library["id"],"nzb":include_str!("fixtures/valid.nzb")})).await.unwrap();assert_eq!(rejected.status(),202);
        let queued:Value=rejected.json().await.unwrap();
        assert!(job_dispatch::run_next(&state).await.unwrap());
        let rejection:Value=call(Method::GET,format!("/acquisitions/{}/submission",queued["acquisition_id"].as_str().unwrap()),Value::Null).await.unwrap().json().await.unwrap();
        assert_eq!(rejection["error_code"],"download_submission_rejected");assert!(!rejection.to_string().contains("private-provider-path"));
        let detail:Value=call(Method::GET,format!("/requests/{monitored}"),Value::Null).await.unwrap().json().await.unwrap();assert_eq!(detail["request"]["status"],"needs_attention");assert_eq!(detail["request"]["reason"],"download_submission_rejected");
        assert_eq!(call(Method::PATCH,format!("/requests/{monitored}"),json!({"status":"monitoring"})).await.unwrap().status(),204);
        sqlx::query("UPDATE jobs SET state='done'").execute(&state.db).await.unwrap();
        sqlx::query("UPDATE requests SET status='cancelled' WHERE id=$1").bind(monitored.parse::<Uuid>().unwrap()).execute(&state.db).await.unwrap();
        for change in ["configuration", "request", "cancel", "protected", "administration"] {
            let request:Value=call(Method::POST,"/requests".into(),json!({"kind":"music","title":"Test Album"})).await.unwrap().json().await.unwrap();
            let request=request["id"].as_str().unwrap();
            *fixture.mode.write().await="paused".into();
            let queued=call(Method::POST,format!("/requests/{request}/release-search"),json!({"indexer_id":indexer,"policy":{"format":"flac"}})).await.unwrap();
            assert_eq!(queued.status(),202);
            let queued:Value=queued.json().await.unwrap();
            let operation=queued["id"].as_str().unwrap();
            let worker_state=state.clone();let worker=tokio::spawn(async move{job_dispatch::run_next(&worker_state).await.unwrap()});
            tokio::time::timeout(std::time::Duration::from_secs(15),fixture.started.notified()).await.unwrap();
            match change {
                "configuration"=>{sqlx::query("UPDATE integrations SET options=options||'{\"revision\":1}'::jsonb WHERE id=$1").bind(indexer.parse::<Uuid>().unwrap()).execute(&state.db).await.unwrap();}
                "request"=>{sqlx::query("UPDATE requests SET title='Changed album' WHERE id=$1").bind(request.parse::<Uuid>().unwrap()).execute(&state.db).await.unwrap();}
                "cancel"=>{assert_eq!(call(Method::DELETE,format!("/provider-operations/{operation}"),Value::Null).await.unwrap().status(),204);}
                "protected"=>{
                    sqlx::query("UPDATE requests SET protected=true WHERE id=$1").bind(request.parse::<Uuid>().unwrap()).execute(&state.db).await.unwrap();
                    assert_eq!(call(Method::GET,format!("/provider-operations/{operation}"),Value::Null).await.unwrap().status(),404);
                    let job:Uuid=sqlx::query_scalar("SELECT id FROM jobs WHERE payload->>'operation_id'=$1").bind(operation).fetch_one(&state.db).await.unwrap();
                    let visible:Value=call(Method::GET,"/jobs".into(),Value::Null).await.unwrap().json().await.unwrap();
                    assert!(!visible.as_array().unwrap().iter().any(|entry|entry["id"]==job.to_string()));
                }
                "administration"=>{sqlx::query("UPDATE sessions SET administration=false").execute(&state.db).await.unwrap();}
                _=>unreachable!(),
            }
            let releases_response=matches!(change,"configuration"|"request");
            if releases_response{fixture.resume.notify_one();}
            assert!(tokio::time::timeout(std::time::Duration::from_secs(4),worker).await.unwrap().unwrap(),"{change}");
            fixture.resume.notify_waiters();
            let (status,result,error):(String,Option<Value>,Option<String>)=sqlx::query_as("SELECT state,result,error_code FROM provider_operations WHERE id=$1").bind(operation.parse::<Uuid>().unwrap()).fetch_one(&state.db).await.unwrap();
            assert!(result.is_none(),"{change}");
            assert_eq!(status,if releases_response{"failed"}else{"cancelled"},"{change}");
            if releases_response{assert_eq!(error.as_deref(),Some(if change=="configuration"{"provider_configuration_changed"}else{"request_changed"}));}
            assert_eq!(sqlx::query_scalar::<_,i64>("SELECT count(*) FROM release_searches WHERE request_id=$1").bind(request.parse::<Uuid>().unwrap()).fetch_one(&state.db).await.unwrap(),0,"{change}");
            sqlx::query("UPDATE sessions SET administration=true WHERE account_id=(SELECT id FROM accounts WHERE username='admin')").execute(&state.db).await.unwrap();
            sqlx::query("UPDATE requests SET status='cancelled' WHERE id=$1").bind(request.parse::<Uuid>().unwrap()).execute(&state.db).await.unwrap();
        }
    }).catch_unwind().await;
    fixture.resume.notify_waiters();
    fixture_server.abort();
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
