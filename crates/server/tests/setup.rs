#[path = "support/server.rs"]
mod server;

use futures_util::FutureExt;
use media_server::{
    auth::{self, setup::SetupAccount},
    config::Config,
    security,
};
use reqwest::Client;
use serde_json::{Value, json};
use uuid::Uuid;

#[test]
fn invalid_password_minimum_stops_startup() {
    for minimum in ["0", "1025", "-1", "invalid", ""] {
        let output = std::process::Command::new(env!("CARGO_BIN_EXE_media-server"))
            .args(["admin", "diagnose"])
            .env("MEDIA_PASSWORD_MIN_LENGTH", minimum)
            .output()
            .unwrap();
        assert!(!output.status.success());
        assert!(String::from_utf8_lossy(&output.stderr).contains("MEDIA_PASSWORD_MIN_LENGTH"));
    }
}

#[tokio::test]
#[ignore = "Uses configured PostgreSQL/Redis and an isolated schema"]
async fn first_account_setup_validates_creates_a_session_and_closes() {
    verify_first_account_setup(6).await;
}

#[tokio::test]
#[ignore = "Uses configured PostgreSQL/Redis and an isolated schema"]
async fn first_account_setup_uses_the_host_password_minimum() {
    verify_first_account_setup(14).await;
    verify_first_account_setup(1).await;
}

async fn verify_first_account_setup(password_min_length: usize) {
    dotenvy::dotenv().ok();
    let mut config = Config::load().unwrap();
    config.schema = format!("test_{}", Uuid::new_v4().simple());
    config.local_http = true;
    config.password_min_length = password_min_length;
    let schema = config.schema.clone();
    let state = media_server::connect(config, true).await.unwrap();
    let (state, origin, task) = server::serve(state).await;
    let outcome = std::panic::AssertUnwindSafe(async {
        let client = Client::new();
        let endpoint = format!("{origin}/api/v1/setup");
        let status = client.get(&endpoint).send().await.unwrap();
        assert_eq!(status.status(), 200);
        assert_eq!(
            status.json::<Value>().await.unwrap(),
            json!({"required":true,"password_min_length":password_min_length})
        );

        let password = "x".repeat(password_min_length);
        let input = json!({"username":"owner","password":password});
        let rejected = client
            .post(&endpoint)
            .header("Origin", "https://unrelated.example")
            .json(&input)
            .send()
            .await
            .unwrap();
        assert_eq!(rejected.status(), 403);
        assert_eq!(
            rejected.json::<Value>().await.unwrap()["error"],
            "origin_rejected"
        );
        for invalid in [
            json!({"username":"   ","password":password}),
            json!({"username":"x".repeat(65),"password":password}),
            json!({"username":"owner","password":"x".repeat(1025)}),
        ] {
            let response = client.post(&endpoint).json(&invalid).send().await.unwrap();
            assert_eq!(response.status(), 400);
            assert_eq!(
                response.json::<Value>().await.unwrap()["error"],
                "invalid_account"
            );
        }
        for password in [
            "x".repeat(password_min_length - 1),
            "é".repeat(password_min_length - 1),
        ] {
            let response = client
                .post(&endpoint)
                .json(&json!({"username":"owner","password":password}))
                .send()
                .await
                .unwrap();
            assert_eq!(response.status(), 400);
            assert_eq!(
                response.json::<Value>().await.unwrap()["error"],
                "password_too_short"
            );
        }
        let short_bootstrap = auth::setup::bootstrap(
            &state,
            SetupAccount {
                username: "cli-owner".into(),
                password: "x".repeat(password_min_length - 1),
            },
        )
        .await;
        assert_eq!(short_bootstrap.unwrap_err().1, "password_too_short");
        let flags = client
            .post(&endpoint)
            .json(&json!({"username":"owner","password":password,"admin":false}))
            .send()
            .await
            .unwrap();
        assert_eq!(flags.status(), 422);
        let accounts: i64 = sqlx::query_scalar("SELECT count(*) FROM accounts")
            .fetch_one(&state.db)
            .await
            .unwrap();
        assert_eq!(accounts, 0);

        let created = client
            .post(&endpoint)
            .header("Origin", &origin)
            .header("Cookie", "media_session=stale")
            .json(&input)
            .send()
            .await
            .unwrap();
        assert_eq!(created.status(), 200);
        let set_cookie = created.headers()["set-cookie"].to_str().unwrap().to_owned();
        assert!(set_cookie.contains("HttpOnly; SameSite=Strict"));
        let cookie = set_cookie.split(';').next().unwrap();
        let identity: Value = created.json().await.unwrap();
        assert_eq!(identity["username"], "owner");
        assert_eq!(identity["admin"], true);
        assert_eq!(identity["adult"], true);
        let restored = client
            .get(format!("{origin}/api/v1/auth/me"))
            .header("Cookie", cookie)
            .send()
            .await
            .unwrap();
        assert_eq!(restored.status(), 200);
        assert_eq!(
            restored.json::<Value>().await.unwrap()["session_id"],
            identity["session_id"]
        );
        let stored: String = sqlx::query_scalar("SELECT password_hash FROM accounts")
            .fetch_one(&state.db)
            .await
            .unwrap();
        assert_ne!(stored, password);
        assert!(security::verify(&password, &stored));
        let profiles: i64 = sqlx::query_scalar("SELECT count(*) FROM profiles")
            .fetch_one(&state.db)
            .await
            .unwrap();
        assert_eq!(profiles, 1);

        let status = client
            .get(&endpoint)
            .send()
            .await
            .unwrap()
            .json::<Value>()
            .await
            .unwrap();
        assert_eq!(
            status,
            json!({"required":false,"password_min_length":password_min_length})
        );
        let again = client.post(&endpoint).json(&input).send().await.unwrap();
        assert_eq!(again.status(), 409);
        assert_eq!(
            again.json::<Value>().await.unwrap()["error"],
            "setup_complete"
        );
        let cli = auth::setup::bootstrap(
            &state,
            SetupAccount {
                username: "second".into(),
                password: password.clone(),
            },
        )
        .await;
        assert_eq!(cli.unwrap_err().1, "setup_complete");

        let logout = client
            .post(format!("{origin}/api/v1/auth/logout"))
            .header("Cookie", cookie)
            .header("X-CSRF-Token", identity["csrf"].as_str().unwrap())
            .send()
            .await
            .unwrap();
        assert_eq!(logout.status(), 204);
        let login = client
            .post(format!("{origin}/api/v1/auth/login"))
            .json(&input)
            .send()
            .await
            .unwrap();
        assert_eq!(login.status(), 200);
        let set_cookie = login.headers()["set-cookie"].to_str().unwrap().to_owned();
        let cookie = set_cookie.split(';').next().unwrap();
        let login_identity: Value = login.json().await.unwrap();
        assert_eq!(login_identity["account_id"], identity["account_id"]);
        let accounts_endpoint = format!("{origin}/api/v1/accounts");
        for (account_password, expected_status) in [
            ("x".repeat(password_min_length - 1), 400),
            (password.clone(), 200),
        ] {
            let created = client
                .post(&accounts_endpoint)
                .header("Cookie", cookie)
                .header("X-CSRF-Token", login_identity["csrf"].as_str().unwrap())
                .json(&json!({"username":"viewer","password":account_password,"adult":false}))
                .send()
                .await
                .unwrap();
            assert_eq!(created.status(), expected_status);
            if expected_status == 400 {
                assert_eq!(
                    created.json::<Value>().await.unwrap()["error"],
                    "password_too_short"
                );
            }
        }
    })
    .catch_unwind()
    .await;
    drop(task);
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
#[ignore = "Uses configured PostgreSQL/Redis and an isolated schema"]
async fn browser_and_cli_setup_cannot_create_two_first_accounts() {
    dotenvy::dotenv().ok();
    let mut config = Config::load().unwrap();
    config.schema = format!("test_{}", Uuid::new_v4().simple());
    config.local_http = true;
    config.password_min_length = 1;
    let schema = config.schema.clone();
    let state = media_server::connect(config, true).await.unwrap();
    let (state, origin, task) = server::serve(state).await;
    let outcome = std::panic::AssertUnwindSafe(async {
        let password = "x".to_owned();
        let client = Client::new();
        let browser = client.post(format!("{origin}/api/v1/setup"))
            .json(&json!({"username":"browser-owner","password":password})).send();
        let cli = auth::setup::bootstrap(&state, SetupAccount {username:"cli-owner".into(),password});
        let (browser, cli) = tokio::join!(browser, cli);
        match (browser.unwrap().status().as_u16(), cli) {
            (200, Err(error)) => assert_eq!(error.1, "setup_complete"),
            (409, Ok(_)) => {},
            result => panic!("Unexpected setup results: {result:?}"),
        }
        let counts: (i64, i64) = sqlx::query_as("SELECT (SELECT count(*) FROM accounts WHERE admin AND adult),(SELECT count(*) FROM profiles)")
            .fetch_one(&state.db).await.unwrap();
        assert_eq!(counts, (1,1));
    }).catch_unwind().await;
    drop(task);
    sqlx::query(sqlx::AssertSqlSafe(format!("DROP SCHEMA {schema} CASCADE")))
        .execute(&state.db)
        .await
        .unwrap();
    state.db.close().await;
    if let Err(panic) = outcome {
        std::panic::resume_unwind(panic);
    }
}
