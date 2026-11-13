#[path = "support/server.rs"]
mod server;

use futures_util::FutureExt;
use media_server::{
    AppState,
    auth::{self, AccountInput},
    config::Config,
    security,
};
use reqwest::Client;
use serde_json::{Value, json};
use std::time::Duration;
use uuid::Uuid;

async fn waiting(state: &AppState, prefix: &str) {
    tokio::time::timeout(Duration::from_secs(5),async {
        loop {
            let blocked:bool = sqlx::query_scalar("SELECT EXISTS(SELECT 1 FROM pg_stat_activity WHERE wait_event_type='Lock' AND query LIKE $1 AND query NOT LIKE '%pg_stat_activity%')")
                .bind(format!("{prefix}%")).fetch_one(&state.db).await.unwrap();
            if blocked {break;}
            tokio::time::sleep(Duration::from_millis(10)).await;
        }
    }).await.expect("Pairing did not reach its expiry race barrier");
}

#[tokio::test]
#[ignore = "Uses configured PostgreSQL/Redis and an isolated schema"]
async fn pairing_and_approver_expiry_are_checked_after_database_locks() {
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
        let account = auth::insert_account(
            &state,
            AccountInput {
                name: None,
                child: false,
                birth_year: None,
                rating_offset: 0,
                username: "expiry-owner".into(),
                password: security::token(),
                admin: true,
                adult: true,
            },
        )
        .await
        .unwrap();
        let profile: Uuid = sqlx::query_scalar("SELECT id FROM profiles WHERE account_id=$1")
            .bind(account)
            .fetch_one(&state.db)
            .await
            .unwrap();
        let client = Client::new();
        for scenario in ["poll", "challenge", "approver", "locked_approver"] {
            let (owner, identity) =
                auth::new_session(&state, account, profile, "Expiry approver", false)
                    .await
                    .unwrap();
            let started = client
                .post(format!("{origin}/api/v1/auth/device/start"))
                .json(&json!({"device_name":format!("Expiry {scenario}")}))
                .send()
                .await
                .unwrap();
            assert_eq!(started.status(), 200);
            let challenge: Value = started.json().await.unwrap();
            let digest = security::digest(challenge["device_code"].as_str().unwrap());
            if scenario == "poll" {
                let approved = client
                    .post(format!("{origin}/api/v1/auth/device/approve"))
                    .bearer_auth(&owner)
                    .json(&json!({"user_code":challenge["user_code"]}))
                    .send()
                    .await
                    .unwrap();
                assert_eq!(approved.status(), 200);
            }
            let mut hold = state.db.begin().await.unwrap();
            if scenario == "locked_approver" {
                sqlx::query("SELECT id FROM sessions WHERE id=$1 FOR UPDATE")
                    .bind(identity.session_id)
                    .fetch_one(&mut *hold)
                    .await
                    .unwrap();
            } else {
                sqlx::query("SELECT id FROM pairing WHERE secret_hash=$1 FOR UPDATE")
                    .bind(&digest)
                    .fetch_one(&mut *hold)
                    .await
                    .unwrap();
            }
            let request = if scenario == "poll" {
                client
                    .post(format!("{origin}/api/v1/auth/device/poll"))
                    .json(&json!({"device_code":challenge["device_code"]}))
            } else {
                client
                    .post(format!("{origin}/api/v1/auth/device/approve"))
                    .bearer_auth(&owner)
                    .json(&json!({"user_code":challenge["user_code"],"administration":true}))
            };
            let response = tokio::spawn(async move { request.send().await.unwrap() });
            waiting(
                &state,
                match scenario {
                    "poll" => "SELECT id,status,",
                    "locked_approver" => "WITH locked_identity",
                    _ => "SELECT id FROM pairing WHERE user_code=",
                },
            )
            .await;
            if scenario == "poll" || scenario == "challenge" {
                sqlx::query("UPDATE pairing SET expires_at=clock_timestamp() WHERE secret_hash=$1")
                    .bind(&digest)
                    .execute(&mut *hold)
                    .await
                    .unwrap();
            } else {
                sqlx::query("UPDATE sessions SET expires_at=clock_timestamp() WHERE id=$1")
                    .bind(identity.session_id)
                    .execute(&mut *hold)
                    .await
                    .unwrap();
            }
            hold.commit().await.unwrap();
            let response = response.await.unwrap();
            assert_eq!(
                response.status(),
                match scenario {
                    "poll" => 400,
                    "challenge" => 404,
                    _ => 401,
                },
                "{scenario}"
            );
            let body: Value = response.json().await.unwrap();
            assert_eq!(
                body["error"],
                match scenario {
                    "poll" => "expired_token",
                    "challenge" => "invalid_or_expired_code",
                    _ => "sign_in_required",
                },
                "{scenario}"
            );
            let sessions: i64 = sqlx::query_scalar("SELECT count(*) FROM sessions WHERE device")
                .fetch_one(&state.db)
                .await
                .unwrap();
            assert_eq!(sessions, 0, "{scenario}");
            let status: String =
                sqlx::query_scalar("SELECT status FROM pairing WHERE secret_hash=$1")
                    .bind(&digest)
                    .fetch_one(&state.db)
                    .await
                    .unwrap();
            assert_eq!(
                status,
                if scenario == "poll" {
                    "expired"
                } else {
                    "pending"
                },
                "{scenario}"
            );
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
    if let Err(error) = outcome {
        std::panic::resume_unwind(error);
    }
}
