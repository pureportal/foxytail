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
    assert_eq!(
        parameters.get("apikey").map(String::as_str),
        Some("fixture-key")
    );
    let mode = parameters.get("mode").unwrap();
    if mode == "retry" {
        let nzo = parameters.get("value").unwrap();
        assert!(Uuid::parse_str(nzo).is_ok());
        return Json(reply.read().await["retry"].clone());
    }
    assert!(matches!(mode.as_str(), "queue" | "history"));
    let reply = reply.read().await;
    Json(json!({mode:reply[mode].clone()}))
}

async fn poll(state: &AppState, job: Uuid) {
    sqlx::query("UPDATE jobs SET available_at=now() WHERE id=$1")
        .bind(job)
        .execute(&state.db)
        .await
        .unwrap();
    assert!(job_dispatch::run_next(state).await.unwrap());
}

async fn request_state(state: &AppState, id: Uuid) -> (String, Option<String>) {
    sqlx::query_as("SELECT status,reason FROM requests WHERE id=$1")
        .bind(id)
        .fetch_one(&state.db)
        .await
        .unwrap()
}

async fn history_count(state: &AppState, id: Uuid) -> i64 {
    sqlx::query_scalar("SELECT count(*) FROM request_history WHERE request_id=$1")
        .bind(id)
        .fetch_one(&state.db)
        .await
        .unwrap()
}

#[tokio::test]
#[ignore = "Uses configured PostgreSQL/Redis and a controlled SABnzbd protocol boundary"]
async fn durable_download_lifecycle_and_scoped_deduplication() {
    dotenvy::dotenv().ok();
    let mut config = Config::load().unwrap();
    config.schema = format!("acquisition_{}", Uuid::new_v4().simple());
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
    let outcome=std::panic::AssertUnwindSafe(async {
        let mut profiles=Vec::new();
        for username in ["requester","interested"] {
            let account=auth::insert_account(&state,AccountInput{name:None,child:false,birth_year:None,rating_offset:0,username:username.into(),password:"Long fixture password".into(),adult:true,admin:username=="requester"}).await.unwrap();
            profiles.push(sqlx::query_scalar::<_,Uuid>("SELECT id FROM profiles WHERE account_id=$1").bind(account).fetch_one(&state.db).await.unwrap());
        }
        let integration=Uuid::new_v4();
        let isolated=Uuid::new_v4();
        let secret=security::encrypt("fixture-key",&state.config.master_key).unwrap();
        for (id,enabled) in [(integration,true),(isolated,false)] {
            sqlx::query("INSERT INTO integrations(id,kind,name,base_url,encrypted_secret,enabled) VALUES($1,'sabnzbd','Protocol fixture',$2,$3,$4)")
                .bind(id).bind(&base_url).bind(&secret).bind(enabled).execute(&state.db).await.unwrap();
        }
        let request=Uuid::new_v4();
        let acquisition=Uuid::new_v4();
        let nzo=Uuid::new_v4();
        sqlx::query("INSERT INTO requests(id,profile_id,kind,title,status) VALUES($1,$2,'movie','Shared request','submitted')")
            .bind(request).bind(profiles[0]).execute(&state.db).await.unwrap();
        for profile in &profiles {
            sqlx::query("INSERT INTO request_interests(request_id,profile_id) VALUES($1,$2)").bind(request).bind(profile).execute(&state.db).await.unwrap();
        }
        sqlx::query("INSERT INTO acquisitions(id,request_id,integration_id,fingerprint,download_id,status) VALUES($1,$2,$3,'identical-nzb',$4,'submitted')")
            .bind(acquisition).bind(request).bind(integration).bind(nzo.to_string()).execute(&state.db).await.unwrap();
        for (index,profile) in profiles.iter().enumerate() {
            let private=Uuid::new_v4();
            sqlx::query("INSERT INTO requests(id,profile_id,kind,title,protected,status) VALUES($1,$2,'adult','Private request',true,'submitted')")
                .bind(private).bind(profile).execute(&state.db).await.unwrap();
            sqlx::query("INSERT INTO acquisitions(id,request_id,integration_id,fingerprint,download_id,status) VALUES($1,$2,$3,'identical-nzb',$4,'submitted')")
                .bind(Uuid::new_v4()).bind(private).bind(isolated).bind(if index==0{nzo.to_string()}else{Uuid::new_v4().to_string()}).execute(&state.db).await.unwrap();
        }
        let duplicate=sqlx::query("INSERT INTO acquisitions(id,request_id,integration_id,fingerprint,status) VALUES($1,$2,$3,'identical-nzb','submitted')")
            .bind(Uuid::new_v4()).bind(request).bind(integration).execute(&state.db).await.unwrap_err();
        assert_eq!(duplicate.as_database_error().unwrap().code().as_deref(),Some("23505"));
        let slot=|status:&str|json!({"download_id":nzo,"status":status,"loaded":false,"percentage":"25.5","filename":format!("foxytail-{acquisition}"),"name":format!("foxytail-{acquisition}"),"password":"not-client-data","storage":"not-client-data"});
        *replies.write().await=json!({"queue":{"slots":[slot("Downloading")]},"history":{"slots":[]}});
        let job=jobs::enqueue(&state,"reconcile",json!({"integration_id":integration}),format!("reconcile:{integration}")).await.unwrap();
        poll(&state,job).await;
        assert_eq!(request_state(&state,request).await,("downloading".into(),Some("download_active".into())));
        let (job_state,attempts,delay):(String,i32,bool)=sqlx::query_as("SELECT state,attempts,available_at BETWEEN now()+interval '10 seconds' AND now()+interval '26 seconds' FROM jobs WHERE id=$1")
            .bind(job).fetch_one(&state.db).await.unwrap();
        assert_eq!((job_state.as_str(),attempts,delay),("queued",0,true));
        assert!(!job_dispatch::run_next(&state).await.unwrap());
        assert_eq!(history_count(&state,request).await,1);
        let events:i64=sqlx::query_scalar("SELECT count(*) FROM events WHERE kind='request_changed' AND payload->>'request_id'=$1")
            .bind(request.to_string()).fetch_one(&state.db).await.unwrap();
        assert_eq!(events,2);
        poll(&state,job).await;
        assert_eq!(history_count(&state,request).await,1);
        *replies.write().await=json!({"queue":{"slots":[slot("Paused")]},"history":{"slots":[]}});
        poll(&state,job).await;
        assert_eq!(request_state(&state,request).await,("downloading".into(),Some("download_paused".into())));
        *replies.write().await=json!({"queue":{"slots":[]},"history":{"slots":[slot("Extracting")]}});
        poll(&state,job).await;
        assert_eq!(request_state(&state,request).await,("downloading".into(),Some("download_post_processing".into())));
        *replies.write().await=json!({"queue":{"slots":[]},"history":{"slots":[slot("Completed")]}});
        poll(&state,job).await;
        assert_eq!(request_state(&state,request).await,("validating".into(),Some("download_completed".into())));
        assert_eq!(history_count(&state,request).await,4);
        sqlx::query("UPDATE acquisitions SET status='submitted' WHERE id=$1").bind(acquisition).execute(&state.db).await.unwrap();
        sqlx::query("UPDATE requests SET status='submitted' WHERE id=$1").bind(request).execute(&state.db).await.unwrap();
        *replies.write().await=json!({"queue":{"slots":[]},"history":{"slots":[slot("Failed")]}});
        poll(&state,job).await;
        assert_eq!(request_state(&state,request).await,("needs_attention".into(),Some("download_failed".into())));
        let client=reqwest::Client::new();
        let login=client.post(format!("{api_origin}/api/v1/auth/login")).json(&json!({"username":"requester","password":"Long fixture password"})).send().await.unwrap();
        assert_eq!(login.status(),200);
        let cookie=login.headers()["set-cookie"].to_str().unwrap().split(';').next().unwrap().to_owned();
        let identity:Value=login.json().await.unwrap();
        let retry_call=||client.post(format!("{api_origin}/api/v1/integrations/{integration}/action")).header("Cookie",&cookie).header("X-CSRF-Token",identity["csrf"].as_str().unwrap()).json(&json!({"action":"retry","download_id":nzo}));
        replies.write().await["retry"]=json!({"status":false,"error":"No such item"});
        let rejected=retry_call().send().await.unwrap();
        assert_eq!(rejected.status(),502);
        assert_eq!(rejected.json::<Value>().await.unwrap()["error"],"download_retry_rejected");
        let rejected:(String,Option<String>)=sqlx::query_as("SELECT status,download_id FROM acquisitions WHERE id=$1").bind(acquisition).fetch_one(&state.db).await.unwrap();
        assert_eq!(rejected,("needs_attention".into(),Some(nzo.to_string())));
        assert_eq!(request_state(&state,request).await,("needs_attention".into(),Some("download_retry_rejected".into())));
        replies.write().await["retry"]=json!({"status":true,"download_id":"all"});
        let ambiguous=retry_call().send().await.unwrap();
        assert_eq!(ambiguous.status(),502);
        assert_eq!(ambiguous.json::<Value>().await.unwrap()["error"],"retry_pending_reconciliation");
        let recorded=history_count(&state,request).await;
        poll(&state,job).await;
        let pending:(String,Option<String>)=sqlx::query_as("SELECT status,download_id FROM acquisitions WHERE id=$1").bind(acquisition).fetch_one(&state.db).await.unwrap();
        assert_eq!(pending,("retry_unknown".into(),None));
        assert_eq!(history_count(&state,request).await,recorded);
        let recovered=Uuid::new_v4();
        let mut retried=slot("Downloading");
        retried["download_id"]=json!(recovered);
        *replies.write().await=json!({"queue":{"slots":[retried]},"history":{"slots":[slot("Failed")]}});
        poll(&state,job).await;
        let persisted:String=sqlx::query_scalar("SELECT download_id FROM acquisitions WHERE id=$1").bind(acquisition).fetch_one(&state.db).await.unwrap();
        assert_eq!(persisted,recovered.to_string());
        let previous:String=sqlx::query_scalar("SELECT details->>'previous_download_id' FROM acquisitions WHERE id=$1").bind(acquisition).fetch_one(&state.db).await.unwrap();
        assert_eq!(previous,nzo.to_string());
        sqlx::query("UPDATE acquisitions SET download_id=$2,details='{}' WHERE id=$1").bind(acquisition).bind(nzo.to_string()).execute(&state.db).await.unwrap();
        sqlx::query("UPDATE acquisitions SET status='submitted',last_seen_at=now()-interval '6 minutes' WHERE id=$1").bind(acquisition).execute(&state.db).await.unwrap();
        sqlx::query("UPDATE requests SET status='submitted' WHERE id=$1").bind(request).execute(&state.db).await.unwrap();
        *replies.write().await=json!({"queue":{"slots":[]},"history":{"slots":[]}});
        poll(&state,job).await;
        assert_eq!(request_state(&state,request).await,("needs_attention".into(),Some("download_missing".into())));
        sqlx::query("UPDATE acquisitions SET status='submission_unknown',download_id=NULL,last_seen_at=now() WHERE id=$1").bind(acquisition).execute(&state.db).await.unwrap();
        sqlx::query("UPDATE requests SET status='submitted' WHERE id=$1").bind(request).execute(&state.db).await.unwrap();
        *replies.write().await=json!({"queue":{"slots":[slot("Downloading")]},"history":{"slots":[]}});
        poll(&state,job).await;
        let persisted:String=sqlx::query_scalar("SELECT download_id FROM acquisitions WHERE id=$1").bind(acquisition).fetch_one(&state.db).await.unwrap();
        assert_eq!(persisted,nzo.to_string());
        let recorded=history_count(&state,request).await;
        *replies.write().await=json!({"queue":{},"history":{"slots":[]}});
        sqlx::query("UPDATE jobs SET attempts=8 WHERE id=$1").bind(job).execute(&state.db).await.unwrap();
        poll(&state,job).await;
        let (status,attempts,backoff):(String,i32,bool)=sqlx::query_as("SELECT state,attempts,available_at>now()+interval '290 seconds' FROM jobs WHERE id=$1").bind(job).fetch_one(&state.db).await.unwrap();
        assert_eq!((status.as_str(),attempts,backoff),("queued",9,true));
        assert_eq!(history_count(&state,request).await,recorded);
        *replies.write().await=json!({"queue":{"slots":[slot("Downloading")]},"history":{"slots":[]}});
        poll(&state,job).await;
        let attempts:i32=sqlx::query_scalar("SELECT attempts FROM jobs WHERE id=$1").bind(job).fetch_one(&state.db).await.unwrap();
        assert_eq!(attempts,0);
        sqlx::query("UPDATE acquisitions SET status='cancelled' WHERE id=$1").bind(acquisition).execute(&state.db).await.unwrap();
        sqlx::query("INSERT INTO acquisitions(id,request_id,integration_id,fingerprint,download_id,status) VALUES($1,$2,$3,'identical-nzb',$4,'submitted')")
            .bind(Uuid::new_v4()).bind(request).bind(integration).bind(Uuid::new_v4().to_string()).execute(&state.db).await.unwrap();
        sqlx::query("UPDATE integrations SET enabled=false WHERE id=$1").bind(integration).execute(&state.db).await.unwrap();
        poll(&state,job).await;
        let status:String=sqlx::query_scalar("SELECT state FROM jobs WHERE id=$1").bind(job).fetch_one(&state.db).await.unwrap();
        assert_eq!(status,"done");
    }).catch_unwind().await;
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
