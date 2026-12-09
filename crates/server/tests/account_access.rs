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
};
use reqwest::{Client, Method, Response};
use serde_json::{Value, json};
use uuid::Uuid;

struct Caller {
    client: Client,
    origin: String,
}

impl Caller {
    async fn send(&self, token: &str, method: Method, path: &str, body: Value) -> Response {
        let mut request = self
            .client
            .request(method, format!("{}{path}", self.origin));
        if let Some((cookie, csrf)) = token.split_once('|') {
            request = request
                .header("cookie", cookie)
                .header("x-csrf-token", csrf);
        } else if !token.is_empty() {
            request = request.bearer_auth(token);
        }
        if body.is_null() {
            request.send().await.unwrap()
        } else {
            request.json(&body).send().await.unwrap()
        }
    }

    async fn expect(
        &self,
        token: &str,
        method: Method,
        path: &str,
        body: Value,
        status: u16,
    ) -> Value {
        let response = self.send(token, method, path, body).await;
        let code = response.status().as_u16();
        let text = response.text().await.unwrap();
        assert_eq!(code, status, "{path}: {text}");
        serde_json::from_str(&text).unwrap_or(Value::Null)
    }

    async fn pair(&self, approver: &browser::Browser) -> String {
        device_credentials::pair(&self.client, &self.origin, approver).await["access_token"]
            .as_str()
            .unwrap()
            .to_owned()
    }
}

#[tokio::test]
#[ignore = "Uses configured PostgreSQL/Redis and an isolated schema"]
async fn accounts_switch_with_pins_approve_settings_and_restrict_children() {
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
        let caller = Caller {
            client: Client::new(),
            origin,
        };
        let owner = auth::insert_account(
            &state,
            AccountInput {
                name: "Andreas".into(),
                admin: true,
                adult: true,
                child: false,
                birth_year: None,
                rating_offset: 0,
            },
        )
        .await
        .unwrap();
        let profile: Uuid = sqlx::query_scalar("SELECT id FROM profiles WHERE account_id=$1")
            .bind(owner)
            .fetch_one(&state.db)
            .await
            .unwrap();
        let signed_in = browser::sign_in(&state, owner).await;
        let browser = format!("{}|{}", signed_in.cookie, signed_in.csrf);
        let identity = caller
            .expect(&browser, Method::GET, "/api/v1/auth/me", Value::Null, 200)
            .await;
        assert_eq!(
            identity["settings_approved"], true,
            "A fresh account sign-in approves settings"
        );
        assert_eq!(identity["profile_name"], "Andreas");
        assert_eq!(
            profile.to_string(),
            identity["profile_id"].as_str().unwrap()
        );

        let tv = caller.pair(&signed_in).await;
        let tv_identity = caller
            .expect(&tv, Method::GET, "/api/v1/auth/me", Value::Null, 200)
            .await;
        assert_eq!(tv_identity["settings_approved"], false);
        assert_eq!(tv_identity["admin"], false);
        let library = json!({"name":"Kids","roots":[{"folder":directory.path().join("kids")}]});
        tokio::fs::create_dir_all(directory.path().join("kids"))
            .await
            .unwrap();
        let denied = caller
            .expect(&tv, Method::POST, "/api/v1/libraries", library.clone(), 403)
            .await;
        assert_eq!(denied["error"], "administrator_required");
        let kids = caller
            .expect(&browser, Method::POST, "/api/v1/libraries", library, 200)
            .await["id"]
            .as_str()
            .unwrap()
            .to_owned();

        caller
            .expect(
                &tv,
                Method::POST,
                "/api/v1/auth/session/lock",
                Value::Null,
                204,
            )
            .await;
        let locked = caller
            .expect(&tv, Method::GET, "/api/v1/auth/me", Value::Null, 403)
            .await;
        assert_eq!(locked["error"], "session_locked");
        let resumed = caller
            .expect(
                &tv,
                Method::POST,
                "/api/v1/auth/session/resume",
                json!({}),
                200,
            )
            .await;
        assert_eq!(
            resumed["settings_approved"], false,
            "Locking ends settings approval"
        );

        caller
            .expect(
                &browser,
                Method::PUT,
                "/api/v1/protected/pin",
                json!({"pin":"4711"}),
                204,
            )
            .await;
        caller
            .expect(
                &tv,
                Method::POST,
                "/api/v1/auth/session/lock",
                Value::Null,
                204,
            )
            .await;
        let required = caller
            .expect(
                &tv,
                Method::POST,
                "/api/v1/auth/session/resume",
                json!({}),
                403,
            )
            .await;
        assert_eq!(required["error"], "pin_required");
        let wrong = caller
            .expect(
                &tv,
                Method::POST,
                "/api/v1/auth/session/resume",
                json!({"pin":"1234"}),
                403,
            )
            .await;
        assert_eq!(wrong["error"], "invalid_pin");
        caller
            .expect(
                &tv,
                Method::POST,
                "/api/v1/auth/session/resume",
                json!({"pin":"4711"}),
                200,
            )
            .await;
        caller
            .expect(
                &browser,
                Method::POST,
                "/api/v1/auth/approve",
                json!({"pin":"4711"}),
                403,
            )
            .await;
        caller
            .expect(
                &tv,
                Method::POST,
                "/api/v1/auth/session/lock",
                Value::Null,
                204,
            )
            .await;
        caller
            .expect(
                &browser,
                Method::DELETE,
                &format!(
                    "/api/v1/devices/{}",
                    tv_identity["session_id"].as_str().unwrap()
                ),
                Value::Null,
                204,
            )
            .await;
        caller
            .expect(
                &tv,
                Method::POST,
                "/api/v1/auth/session/resume",
                json!({"pin":"4711"}),
                401,
            )
            .await;

        caller
            .expect(
                &browser,
                Method::POST,
                "/api/v1/accounts",
                json!({"name":"Mila","adult":true,"child":true}),
                400,
            )
            .await;
        let child = caller
            .expect(
                &browser,
                Method::POST,
                "/api/v1/accounts",
                json!({"name":"Mila","adult":false,"child":true,"birth_year":2016}),
                200,
            )
            .await["id"]
            .as_str()
            .unwrap()
            .to_owned();
        caller
            .expect(
                &browser,
                Method::PUT,
                &format!("/api/v1/libraries/{kids}/grants"),
                json!({"account_id":child,"allow":true}),
                204,
            )
            .await;
        let accounts = caller
            .expect(&browser, Method::GET, "/api/v1/accounts", Value::Null, 200)
            .await;
        let listed = accounts
            .as_array()
            .unwrap()
            .iter()
            .find(|account| account["id"] == child)
            .unwrap();
        assert_eq!(listed["name"], "Mila");
        assert_eq!(listed["child"], true);
        assert_eq!(listed["pin"], false);
        assert_eq!(listed["libraries"], json!([kids]));
        let owner_entry = accounts
            .as_array()
            .unwrap()
            .iter()
            .find(|account| account["id"] == owner.to_string())
            .unwrap();
        assert_eq!(owner_entry["pin"], true);

        let child_session = caller.pair(&signed_in).await;
        assert_eq!(
            caller
                .expect(
                    &child_session,
                    Method::GET,
                    "/api/v1/auth/me",
                    Value::Null,
                    200
                )
                .await["account_id"],
            owner.to_string(),
            "Pairing belongs to the approving account"
        );
        let child_profile: Uuid =
            sqlx::query_scalar("SELECT p.id FROM profiles p WHERE p.account_id=$1::uuid")
                .bind(&child)
                .fetch_one(&state.db)
                .await
                .unwrap();
        let (child_browser, child_identity) = auth::new_session(
            &state,
            child.parse().unwrap(),
            child_profile,
            "Mila tablet",
            false,
        )
        .await
        .unwrap();
        assert!(child_identity.child && !child_identity.adult && !child_identity.admin);
        caller
            .expect(
                &child_browser,
                Method::GET,
                "/api/v1/discover?kind=movie",
                Value::Null,
                403,
            )
            .await;
        caller
            .expect(
                &child_browser,
                Method::POST,
                "/api/v1/requests",
                json!({"kind":"movie","title":"Not for children"}),
                403,
            )
            .await;
        let items = caller
            .expect(
                &child_browser,
                Method::GET,
                &format!("/api/v1/items?library_id={kids}"),
                Value::Null,
                200,
            )
            .await;
        assert!(items["items"].is_array());

        caller
            .expect(
                &browser,
                Method::PATCH,
                &format!("/api/v1/accounts/{child}"),
                json!({"name":"Mila S.","adult":true}),
                400,
            )
            .await;
        caller
            .expect(
                &browser,
                Method::PATCH,
                &format!("/api/v1/accounts/{child}"),
                json!({"name":"Mila S.","child":false}),
                204,
            )
            .await;
        let promoted = caller
            .expect(
                &child_browser,
                Method::GET,
                "/api/v1/auth/me",
                Value::Null,
                200,
            )
            .await;
        assert_eq!(promoted["child"], false);
        assert_eq!(promoted["profile_name"], "Mila S.");
        caller
            .expect(
                &browser,
                Method::PATCH,
                &format!("/api/v1/accounts/{owner}"),
                json!({"admin":false}),
                409,
            )
            .await;
        caller
            .expect(
                &browser,
                Method::DELETE,
                &format!("/api/v1/accounts/{owner}/pin"),
                Value::Null,
                204,
            )
            .await;

        let preferences = caller
            .expect(
                &browser,
                Method::PATCH,
                "/api/v1/auth/me",
                json!({"unlock_minutes":5,"name":"Andi"}),
                200,
            )
            .await;
        assert_eq!(preferences["unlock_minutes"], 5);
        assert_eq!(preferences["profile_name"], "Andi");
        caller
            .expect(
                &browser,
                Method::PATCH,
                "/api/v1/auth/me",
                json!({"unlock_minutes":7}),
                400,
            )
            .await;
        caller
            .expect(
                &browser,
                Method::PUT,
                "/api/v1/protected/pin",
                json!({"pin":"2580"}),
                204,
            )
            .await;
        let unlocked = caller
            .expect(
                &browser,
                Method::POST,
                "/api/v1/protected/unlock",
                json!({"pin":"2580"}),
                200,
            )
            .await;
        let until =
            chrono::DateTime::parse_from_rfc3339(unlocked["expires_at"].as_str().unwrap()).unwrap();
        let remaining = until
            .signed_duration_since(chrono::Utc::now())
            .num_seconds();
        assert!((240..=330).contains(&remaining), "{remaining}");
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
