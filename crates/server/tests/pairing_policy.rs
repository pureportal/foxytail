#[path = "support/browser.rs"]
mod browser;
#[path = "support/device_credentials.rs"]
mod device_credentials;
#[path = "support/server.rs"]
mod server;

use futures_util::FutureExt;
use media_server::{
    auth::{self, AccountInput},
    config::Config,
    pairing, security,
};
use reqwest::{Client, Method};
use serde_json::{Value, json};
use uuid::Uuid;

#[tokio::test]
#[ignore = "Uses configured PostgreSQL/Redis and an isolated schema"]
async fn enrollment_controls_preserve_devices_and_keep_private_paginated_history() {
    dotenvy::dotenv().ok();
    let directory = tempfile::tempdir().unwrap();
    let mut config = Config::load().unwrap();
    config.schema = format!("test_{}", Uuid::new_v4().simple());
    config.data_root = directory.path().into();
    config.local_http = true;
    let schema = config.schema.clone();
    let state = media_server::connect(config, true).await.unwrap();
    let (state, origin, task) = server::serve(state).await;
    let outcome = std::panic::AssertUnwindSafe(async {
        let owner_id = auth::insert_account(&state, AccountInput { name: "policy-owner".into(), child: false, birth_year: None, rating_offset: 0, admin: true, adult: true }).await.unwrap();
        let viewer_id = auth::insert_account(&state, AccountInput { name: "policy-viewer".into(), child: false, birth_year: None, rating_offset: 0, admin: false, adult: true }).await.unwrap();
        let mut actors = Vec::new();
        for account in [owner_id, viewer_id] {
            let profile: Uuid = sqlx::query_scalar("SELECT id FROM profiles WHERE account_id=$1").bind(account).fetch_one(&state.db).await.unwrap();
            actors.push(auth::new_session(&state, account, profile, "Policy browser", false).await.unwrap());
        }
        let owner = &actors[0].0;
        let viewer = &actors[1].0;
        let owner_browser = browser::sign_in(&state, owner_id).await;
        let viewer_browser = browser::sign_in(&state, viewer_id).await;
        let owner_account = format!("{}|{}", owner_browser.cookie, owner_browser.csrf);
        let viewer_account = format!("{}|{}", viewer_browser.cookie, viewer_browser.csrf);
        let client = Client::new();
        let start = || device_credentials::start(&client, &origin);
        let exchange = |authorization: Value| { let client = client.clone(); let origin = origin.clone(); async move { device_credentials::exchange(&client, &origin, &authorization).await } };
        let call = |method, path: &str, body: Value, token: &str| {
            let mut request = client.request(method, format!("{origin}{path}"));
            if let Some((cookie, csrf)) = token.split_once('|') { request = request.header("cookie", cookie).header("x-csrf-token", csrf).header("Origin", origin.to_string()); }
            else if !token.is_empty() { request = request.bearer_auth(token); }
            if !body.is_null() { request = request.json(&body); }
            request.send()
        };
        let settings = "/api/v1/settings/pairing";
        let history = "/api/v1/pairing-events";
        let approve = "/api/v1/device-pairings/approve";
        let cancel = "/api/v1/device-pairings/cancel";
        for path in [settings, history] {
            assert_eq!(call(Method::GET,path,Value::Null,"").await.unwrap().status(),401);
            assert_eq!(call(Method::GET,path,Value::Null,viewer).await.unwrap().status(),403);
        }
        let initial = call(Method::GET,settings,Value::Null,owner).await.unwrap().json::<Value>().await.unwrap();
        assert_eq!(initial,json!({"enabled":true,"revision":1,"approvers":{"mode":"all"}}));
        assert_eq!(call(Method::PUT,settings,json!({"enabled":false,"revision":1,"approvers":{"mode":"all"}}),viewer).await.unwrap().status(),403);
        let first = start().await;
        let selected = call(Method::PUT,settings,json!({"enabled":true,"revision":1,"approvers":{"mode":"selected","accountIds":[owner_id]}}),owner).await.unwrap();
        assert_eq!(selected.status(),200);
        assert_eq!(selected.json::<Value>().await.unwrap()["revision"],2);
        let blocked = call(Method::POST,approve,json!({"userCode":first["user_code"]}),&viewer_account).await.unwrap();
        assert_eq!(blocked.status(),403);
        assert_eq!(blocked.json::<Value>().await.unwrap()["reason"],"pairing_account_blocked");
        assert_eq!(call(Method::POST,approve,json!({"userCode":first["user_code"]}),&owner_account).await.unwrap().status(),200);
        let issued = exchange(first.clone()).await;
        assert_eq!(issued.status(),200);
        let issued: Value = issued.json().await.unwrap();
        let token = issued["access_token"].as_str().unwrap();
        let identity = call(Method::GET,"/api/v1/me",Value::Null,token).await.unwrap().json::<Value>().await.unwrap();
        assert_eq!(identity["admin"],false);
        assert_eq!(identity["unlocked"],false);
        let events = call(Method::GET,history,Value::Null,owner).await.unwrap().json::<Value>().await.unwrap();
        assert_eq!(events["items"].as_array().unwrap().iter().map(|entry|entry["event"].as_str().unwrap()).collect::<Vec<_>>(),["issued","approved","started"]);
        assert_eq!(events["items"][1]["actorName"],"policy-owner");
        assert_eq!(events["items"][0]["accountName"],"policy-owner");
        assert!(events["items"][0]["actorName"].is_null());
        let encoded = events.to_string();
        for secret in [first["device_code"].as_str().unwrap(),first["user_code"].as_str().unwrap(),token] {
            assert!(!encoded.contains(secret),"History exposed an enrollment secret");
        }
        let waiting = start().await;
        assert_eq!(call(Method::POST,approve,json!({"userCode":waiting["user_code"]}),&owner_account).await.unwrap().status(),200);
        assert_eq!(call(Method::PUT,settings,json!({"enabled":true,"revision":2,"approvers":{"mode":"selected","accountIds":[viewer_id]}}),owner).await.unwrap().status(),200);
        assert_eq!(exchange(waiting.clone()).await.json::<Value>().await.unwrap()["error"],"access_denied");
        assert_eq!(call(Method::GET,"/api/v1/me",Value::Null,token).await.unwrap().status(),200);
        let pending = start().await;
        assert_eq!(call(Method::POST,approve,json!({"userCode":pending["user_code"]}),&viewer_account).await.unwrap().status(),200);
        assert_eq!(call(Method::PUT,settings,json!({"enabled":false,"revision":3,"approvers":{"mode":"all"}}),owner).await.unwrap().status(),200);
        assert_eq!(call(Method::GET,"/.well-known/media-platform",Value::Null,"").await.unwrap().json::<Value>().await.unwrap()["pairing_supported"],false);
        let disabled = client.post(format!("{origin}/oauth/device_authorization")).form(&[("client_id",device_credentials::TV_CLIENT)]).send().await.unwrap();
        assert_eq!(disabled.status(),400);
        assert_eq!(disabled.json::<Value>().await.unwrap()["error"],"unauthorized_client");
        assert_eq!(call(Method::GET,"/api/v1/me",Value::Null,token).await.unwrap().status(),200);
        assert_eq!(call(Method::PUT,settings,json!({"enabled":true,"revision":4,"approvers":{"mode":"all"}}),owner).await.unwrap().status(),200);
        assert_eq!(exchange(pending.clone()).await.json::<Value>().await.unwrap()["error"],"access_denied");
        assert_eq!(call(Method::PUT,settings,json!({"enabled":false,"revision":4,"approvers":{"mode":"all"}}),owner).await.unwrap().status(),409);
        for ids in [json!([]),json!([owner_id,owner_id]),json!([Uuid::new_v4()])] {
            assert_eq!(call(Method::PUT,settings,json!({"enabled":false,"revision":5,"approvers":{"mode":"selected","accountIds":ids}}),owner).await.unwrap().status(),422);
        }
        assert_eq!(call(Method::GET,settings,Value::Null,owner).await.unwrap().json::<Value>().await.unwrap()["revision"],5);
        let expired = start().await;
        sqlx::query("UPDATE pairing SET expires_at=clock_timestamp()-interval '1 second' WHERE secret_hash=$1").bind(security::digest(expired["device_code"].as_str().unwrap())).execute(&state.db).await.unwrap();
        pairing::history::expire(&state).await.unwrap();
        pairing::history::expire(&state).await.unwrap();
        let expirations: i64 = sqlx::query_scalar("SELECT count(*) FROM pairing_events e JOIN pairing p ON p.id=e.pairing_id WHERE p.secret_hash=$1 AND e.event='expired'").bind(security::digest(expired["device_code"].as_str().unwrap())).fetch_one(&state.db).await.unwrap();
        assert_eq!(expirations,1);
        let denied = start().await;
        assert_eq!(call(Method::POST,approve,json!({"userCode":denied["user_code"],"deny":true}),&owner_account).await.unwrap().status(),200);
        assert_eq!(call(Method::POST,cancel,json!({"deviceCode":denied["device_code"]}),"").await.unwrap().status(),200);
        let decision: String = sqlx::query_scalar("SELECT status FROM pairing WHERE secret_hash=$1").bind(security::digest(denied["device_code"].as_str().unwrap())).fetch_one(&state.db).await.unwrap();
        assert_eq!(decision,"denied");
        for _ in 0..60 {
            sqlx::query("INSERT INTO pairing_events(pairing_id,event,device_name) VALUES($1,'started','Paged fixture')").bind(Uuid::new_v4()).execute(&state.db).await.unwrap();
        }
        let first_page = call(Method::GET,&format!("{history}?limit=50"),Value::Null,owner).await.unwrap().json::<Value>().await.unwrap();
        assert_eq!(first_page["items"].as_array().unwrap().len(),50);
        let cursor = first_page["nextCursor"].as_str().unwrap();
        let second_page = call(Method::GET,&format!("{history}?limit=50&cursor={cursor}"),Value::Null,owner).await.unwrap().json::<Value>().await.unwrap();
        assert!(!second_page["items"].as_array().unwrap().is_empty());
        assert!(second_page["nextCursor"].is_null());
        let ids: std::collections::HashSet<_> = first_page["items"].as_array().unwrap().iter().map(|entry|entry["id"].as_str().unwrap()).collect();
        assert!(second_page["items"].as_array().unwrap().iter().all(|entry|!ids.contains(entry["id"].as_str().unwrap())));
        for cursor in ["0","-1","01","999999999999999999999999","not-a-cursor"] {
            assert_eq!(call(Method::GET,&format!("{history}?cursor={cursor}"),Value::Null,owner).await.unwrap().status(),422);
        }
        let sessions: i64 = sqlx::query_scalar("SELECT count(*) FROM sessions WHERE device").fetch_one(&state.db).await.unwrap();
        assert_eq!(sessions,1);
    }).catch_unwind().await;
    drop(task);
    sqlx::query(sqlx::AssertSqlSafe(format!("DROP SCHEMA {schema} CASCADE")))
        .execute(&state.db)
        .await
        .unwrap();
    state.db.close().await;
    if let Err(error) = outcome {
        std::panic::resume_unwind(error);
    }
}
