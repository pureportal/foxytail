#[path = "support/browser.rs"]
mod browser;
#[path = "support/device_credentials.rs"]
mod device_credentials;
#[path = "support/server.rs"]
mod server;

use futures_util::FutureExt;
use media_server::{
    AppState,
    auth::{self, AccountInput},
    config::Config,
    security,
};
use reqwest::{Client, Response};
use serde_json::{Value, json};
use std::time::Duration;
use uuid::Uuid;

async fn cancel(client: &Client, origin: &str, code: &Value) -> Response {
    client
        .post(format!("{origin}/api/v1/auth/device/cancel"))
        .json(&json!({"device_code":code}))
        .send()
        .await
        .unwrap()
}

async fn denial(response: Response) -> String {
    assert_eq!(response.status(), 400);
    response.json::<Value>().await.unwrap()["error"]
        .as_str()
        .unwrap()
        .to_owned()
}

async fn blocked(state: &AppState, relation: &str, prefix: &str) {
    tokio::time::timeout(Duration::from_secs(5), async {
        loop {
            let waiting: bool = sqlx::query_scalar("SELECT EXISTS(SELECT 1 FROM pg_locks l JOIN pg_stat_activity a ON a.pid=l.pid WHERE l.relation=$1::regclass AND NOT l.granted AND a.query LIKE $2)")
                .bind(relation).bind(format!("{prefix}%")).fetch_one(&state.db).await.unwrap();
            if waiting { break; }
            tokio::time::sleep(Duration::from_millis(10)).await;
        }
    }).await.expect("Request did not reach its database race barrier");
}

#[tokio::test]
#[ignore = "Uses configured PostgreSQL/Redis and an isolated schema"]
async fn cancellation_serializes_with_approval_redemption_and_revokes_issued_access() {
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
        let account = auth::insert_account(&state,AccountInput { name: "cancel-owner".into(), child: false, birth_year: None, rating_offset: 0, admin: true, adult: true }).await.unwrap();
        let profile: Uuid = sqlx::query_scalar("SELECT id FROM profiles WHERE account_id=$1").bind(account).fetch_one(&state.db).await.unwrap();
        let (bearer,_) = auth::new_session(&state,account,profile,"Approver",false).await.unwrap();
        let owner = browser::sign_in(&state,account).await;
        let client = Client::new();
        let approve = |challenge: &Value| owner.sign(client.post(format!("{origin}/api/v1/auth/device/approve"))).json(&json!({"user_code":challenge["user_code"]})).send();
        let challenge = |client: &Client, origin: &str| { let client = client.clone(); let origin = origin.to_owned(); async move { device_credentials::start(&client,&origin).await } };
        let pending = challenge(&client,&origin).await;
        for invalid in [json!(""),json!("A".repeat(64)),pending["user_code"].clone(),json!("a".repeat(65))] {
            assert_eq!(cancel(&client,&origin,&invalid).await.status(),400);
        }
        assert_eq!(cancel(&client,&origin,&json!(security::token())).await.status(),204);
        assert_eq!(cancel(&client,&origin,&pending["device_code"]).await.status(),204);
        assert_eq!(cancel(&client,&origin,&pending["device_code"]).await.status(),204);
        assert_eq!(approve(&pending).await.unwrap().status(),404);
        assert_eq!(denial(device_credentials::exchange(&client,&origin,&pending).await).await,"access_denied");
        let approved = challenge(&client,&origin).await;
        assert_eq!(approve(&approved).await.unwrap().status(),200);
        assert_eq!(cancel(&client,&origin,&approved["device_code"]).await.status(),204);
        assert_eq!(denial(device_credentials::exchange(&client,&origin,&approved).await).await,"access_denied");
        let devices: i64 = sqlx::query_scalar("SELECT count(*) FROM sessions WHERE device").fetch_one(&state.db).await.unwrap();
        assert_eq!(devices,0);

        let racing = challenge(&client,&origin).await;
        assert_eq!(approve(&racing).await.unwrap().status(),200);
        let mut hold = state.db.begin().await.unwrap();
        sqlx::query("LOCK TABLE sessions IN ACCESS EXCLUSIVE MODE").execute(&mut *hold).await.unwrap();
        let poll_client = client.clone(); let poll_origin = origin.clone(); let authorization = racing.clone();
        let polling = tokio::spawn(async move {device_credentials::exchange(&poll_client,&poll_origin,&authorization).await});
        blocked(&state,"sessions","INSERT INTO sessions").await;
        let cancel_client = client.clone(); let cancel_origin = origin.clone(); let code = racing["device_code"].clone();
        let cancelling = tokio::spawn(async move {cancel(&cancel_client,&cancel_origin,&code).await});
        hold.commit().await.unwrap();
        let issued = polling.await.unwrap(); assert_eq!(issued.status(),200);
        let issued: Value = issued.json().await.unwrap();
        assert_eq!(issued["token_type"],"Bearer");
        assert_eq!(cancelling.await.unwrap().status(),204);
        let token = issued["access_token"].as_str().unwrap();
        assert_eq!(client.get(format!("{origin}/api/v1/auth/me")).bearer_auth(token).send().await.unwrap().status(),401);
        let (session,revoked,unlocked): (Uuid,bool,bool) = sqlx::query_as("SELECT s.id,s.revoked,s.unlocked_until IS NOT NULL FROM pairing p JOIN sessions s ON s.id=p.session_id WHERE p.secret_hash=$1 AND p.status='cancelled'")
            .bind(security::digest(racing["device_code"].as_str().unwrap())).fetch_one(&state.db).await.unwrap();
        assert!(revoked && !unlocked);
        assert_eq!(cancel(&client,&origin,&racing["device_code"]).await.status(),204);
        let count: i64 = sqlx::query_scalar("SELECT count(*) FROM sessions WHERE device").fetch_one(&state.db).await.unwrap(); assert_eq!(count,1);
        assert_ne!(session,owner.session_id);
        assert_eq!(client.get(format!("{origin}/api/v1/auth/me")).bearer_auth(&bearer).send().await.unwrap().status(),200);

        let late = challenge(&client,&origin).await;
        let mut hold = state.db.begin().await.unwrap();
        sqlx::query("SELECT id FROM pairing WHERE secret_hash=$1 FOR UPDATE").bind(security::digest(late["device_code"].as_str().unwrap())).fetch_one(&mut *hold).await.unwrap();
        let request = owner.sign(client.post(format!("{origin}/api/v1/auth/device/approve"))).json(&json!({"user_code":late["user_code"]}));
        let approving = tokio::spawn(async move {request.send().await.unwrap()});
        tokio::time::timeout(Duration::from_secs(5),async {
            loop {
                let waiting: bool = sqlx::query_scalar("SELECT EXISTS(SELECT 1 FROM pg_stat_activity WHERE wait_event_type='Lock' AND query LIKE 'SELECT id FROM pairing WHERE user_code=%' AND query NOT LIKE '%pg_stat_activity%')").fetch_one(&state.db).await.unwrap();
                if waiting {break;}
                tokio::time::sleep(Duration::from_millis(10)).await;
            }
        }).await.unwrap();
        sqlx::query("UPDATE sessions SET revoked=true WHERE id=$1").bind(owner.session_id).execute(&state.db).await.unwrap();
        hold.commit().await.unwrap();
        assert_eq!(approving.await.unwrap().status(),401);
        let status: String = sqlx::query_scalar("SELECT status FROM pairing WHERE secret_hash=$1").bind(security::digest(late["device_code"].as_str().unwrap())).fetch_one(&state.db).await.unwrap(); assert_eq!(status,"pending");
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
