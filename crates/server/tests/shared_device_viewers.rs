#[path = "support/server.rs"]
mod server;

use futures_util::FutureExt;
use media_server::{
    AppState,
    auth::{self, AccountInput},
    config::Config,
};
use reqwest::{Client, Method};
use serde_json::{Value, json};
use uuid::Uuid;

async fn member(state: &AppState, username: &str, admin: bool, child: bool) -> (Uuid, Uuid) {
    let account = auth::insert_account(
        state,
        AccountInput {
            username: username.into(),
            password: "Shared device password".into(),
            name: Some(username.into()),
            admin,
            adult: !child,
            child,
            birth_year: child.then_some(2018),
            rating_offset: 0,
        },
    )
    .await
    .unwrap();
    let profile = sqlx::query_scalar("SELECT id FROM profiles WHERE account_id=$1")
        .bind(account)
        .fetch_one(&state.db)
        .await
        .unwrap();
    (account, profile)
}

async fn expect(
    client: &Client,
    origin: &str,
    token: &str,
    method: Method,
    path: &str,
    body: Value,
    status: u16,
) -> Value {
    let mut request = client
        .request(method, format!("{origin}{path}"))
        .bearer_auth(token);
    if !body.is_null() {
        request = request.json(&body);
    }
    let response = request.send().await.unwrap();
    let code = response.status().as_u16();
    let text = response.text().await.unwrap();
    assert_eq!(code, status, "{path}: {text}");
    serde_json::from_str(&text).unwrap_or(Value::Null)
}

fn names(viewers: &Value) -> Vec<&str> {
    viewers
        .as_array()
        .unwrap()
        .iter()
        .map(|viewer| viewer["name"].as_str().unwrap())
        .collect()
}

#[tokio::test]
#[ignore = "Uses configured PostgreSQL/Redis and an isolated schema"]
async fn shared_devices_offer_every_household_member_and_follow_selection_order() {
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
        let client = Client::new();
        let owner = member(&state, "owner", true, false).await;
        let bea = member(&state, "bea", false, false).await;
        let (owner_browser, owner_session) = auth::new_session(&state, owner.0, owner.1, "Browser", false)
            .await
            .unwrap();
        let (bea_browser, _) = auth::new_session(&state, bea.0, bea.1, "Browser", false)
            .await
            .unwrap();
        let (tv, identity) = auth::new_session(&state, owner.0, owner.1, "Living room", true)
            .await
            .unwrap();
        sqlx::query("UPDATE sessions SET shared=true,locked=true WHERE id=$1")
            .bind(identity.session_id)
            .execute(&state.db)
            .await
            .unwrap();
        sqlx::query("INSERT INTO shared_device_viewers(session_id,account_id) SELECT $1,unnest($2::uuid[])")
            .bind(identity.session_id)
            .bind([owner.0, bea.0])
            .execute(&state.db)
            .await
            .unwrap();

        let kid = member(&state, "kid", false, true).await;
        let viewers = expect(&client, &origin, &tv, Method::GET, "/api/v1/auth/session/viewers", Value::Null, 200).await;
        assert_eq!(names(&viewers), ["bea", "kid", "owner"]);

        let chosen = expect(
            &client,
            &origin,
            &tv,
            Method::PUT,
            "/api/v1/auth/session/viewers",
            json!({"accounts": [kid.0, owner.0]}),
            200,
        )
        .await;
        assert_eq!(chosen["profile_id"], kid.1.to_string());
        assert_eq!(chosen["party"], json!([owner.0]));
        assert!(chosen["age_limit"].is_number());

        let devices = expect(&client, &origin, &owner_browser, Method::GET, "/api/v1/devices", Value::Null, 200).await;
        let listed = devices
            .as_array()
            .unwrap()
            .iter()
            .find(|device| device["id"] == identity.session_id.to_string())
            .unwrap();
        assert_eq!(listed["viewers"].as_array().unwrap().len(), 3);

        let path = format!("/api/v1/devices/{}", identity.session_id);
        let shared = |viewers: Vec<Uuid>| json!({"name": "Living room", "access": {"mode": "shared", "viewers": viewers}});
        expect(&client, &origin, &bea_browser, Method::PUT, &path, shared(vec![bea.0]), 403).await;
        expect(&client, &origin, &owner_browser, Method::PUT, &path, shared(vec![]), 400).await;
        expect(&client, &origin, &owner_browser, Method::PUT, &path, shared(vec![owner.0, bea.0]), 204).await;
        let (account, locked, party): (Uuid, bool, i64) = sqlx::query_as("SELECT account_id,locked,(SELECT count(*) FROM session_party WHERE session_id=s.id) FROM sessions s WHERE id=$1")
            .bind(identity.session_id)
            .fetch_one(&state.db)
            .await
            .unwrap();
        assert!(locked);
        assert_ne!(account, kid.0);
        assert_eq!(party, 0);
        let viewers = expect(&client, &origin, &tv, Method::GET, "/api/v1/auth/session/viewers", Value::Null, 200).await;
        assert_eq!(names(&viewers), ["bea", "owner"]);

        let personal = |account: Uuid, administration: bool| json!({"name": "Bea's TV", "access": {"mode": "personal", "account": account, "administration": administration}});
        expect(&client, &origin, &owner_browser, Method::PUT, &path, personal(bea.0, true), 400).await;
        expect(&client, &origin, &owner_browser, Method::PUT, &path, personal(bea.0, false), 204).await;
        let (account, name, shared, locked, viewers): (Uuid, String, bool, bool, i64) = sqlx::query_as("SELECT account_id,device_name,shared,locked,(SELECT count(*) FROM shared_device_viewers WHERE session_id=s.id) FROM sessions s WHERE id=$1")
            .bind(identity.session_id)
            .fetch_one(&state.db)
            .await
            .unwrap();
        assert_eq!((account, name.as_str(), shared, locked, viewers), (bea.0, "Bea's TV", false, true, 0));
        let devices = expect(&client, &origin, &owner_browser, Method::GET, "/api/v1/devices", Value::Null, 200).await;
        assert!(devices.as_array().unwrap().iter().any(|device| device["id"] == identity.session_id.to_string() && device["account_id"] == bea.0.to_string()));
        let devices = expect(&client, &origin, &bea_browser, Method::GET, "/api/v1/devices", Value::Null, 200).await;
        assert!(devices.as_array().unwrap().iter().any(|device| device["id"] == identity.session_id.to_string()));
        expect(&client, &origin, &owner_browser, Method::PUT, &path, personal(owner.0, true), 204).await;
        let administration: bool = sqlx::query_scalar("SELECT administration FROM sessions WHERE id=$1")
            .bind(identity.session_id)
            .fetch_one(&state.db)
            .await
            .unwrap();
        assert!(administration);
        let browser = format!("/api/v1/devices/{}", owner_session.session_id);
        expect(&client, &origin, &owner_browser, Method::PUT, &browser, personal(owner.0, false), 404).await;
    })
    .catch_unwind()
    .await;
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
