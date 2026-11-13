#[path = "support/server.rs"]
mod server;

use futures_util::FutureExt;
use media_server::{
    auth::{self, AccountInput},
    config::Config,
    security,
};
use reqwest::Client;
use serde_json::json;
use std::time::Duration;
use uuid::Uuid;

#[tokio::test]
#[ignore = "Uses configured PostgreSQL/Redis and an isolated schema"]
async fn pin_changes_recheck_permissions_and_passwords_after_waiting_for_the_account() {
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
        for change_password in [false, true] {
            let password = security::token();
            let pin = format!("{:08}", Uuid::new_v4().as_u128() % 100_000_000);
            let account = auth::insert_account(&state, AccountInput { name: None, child: false, birth_year: None, rating_offset: 0,
                username: format!("pin-transition-{change_password}"), password: password.clone(), admin: true, adult: true,
            }).await.unwrap();
            let profile: Uuid = sqlx::query_scalar("SELECT id FROM profiles WHERE account_id=$1").bind(account).fetch_one(&state.db).await.unwrap();
            let (token, identity) = auth::new_session(&state, account, profile, "PIN browser", false).await.unwrap();
            let replacement = security::hash_password(&security::token()).unwrap();
            let mut hold = state.db.begin().await.unwrap();
            sqlx::query("SELECT id FROM accounts WHERE id=$1 FOR UPDATE").bind(account).fetch_one(&mut *hold).await.unwrap();
            let client = Client::new();
            let request = client.put(format!("{origin}/api/v1/protected/pin")).bearer_auth(&token)
                .header("X-Foxytail-Profile", profile.to_string())
                .header("X-Foxytail-Permissions", identity.permissions_version.to_string())
                .json(&json!({"password": password, "pin": pin}));
            let changing = tokio::spawn(async move { request.send().await.unwrap() });
            tokio::time::timeout(Duration::from_secs(5), async {
                loop {
                    let waiting: bool = sqlx::query_scalar("SELECT EXISTS(SELECT 1 FROM pg_stat_activity a WHERE a.wait_event_type='Lock' AND a.query LIKE 'SELECT password_hash FROM accounts WHERE id=%FOR UPDATE' AND EXISTS(SELECT 1 FROM pg_locks l WHERE l.pid=a.pid AND l.relation='accounts'::regclass))").fetch_one(&state.db).await.unwrap();
                    if waiting { break; }
                    tokio::time::sleep(Duration::from_millis(10)).await;
                }
            }).await.expect("PIN change did not reach its account authorization barrier");
            if change_password {
                sqlx::query("UPDATE accounts SET password_hash=$1 WHERE id=$2").bind(replacement).bind(account).execute(&mut *hold).await.unwrap();
            } else {
                sqlx::query("UPDATE accounts SET admin=false,adult=false WHERE id=$1").bind(account).execute(&mut *hold).await.unwrap();
            }
            hold.commit().await.unwrap();
            let response = changing.await.unwrap();
            assert_eq!(response.status(), 409, "A retired PIN authorization was accepted; password replacement: {change_password}");
            let stored: Option<String> = sqlx::query_scalar("SELECT pin_hash FROM accounts WHERE id=$1").bind(account).fetch_one(&state.db).await.unwrap();
            assert!(stored.is_none(), "A rejected PIN change modified the account");
        }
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
