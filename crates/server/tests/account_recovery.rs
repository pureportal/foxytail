#[path = "support/server.rs"]
mod server;

use futures_util::FutureExt;
use media_server::{
    auth::{self, AccountInput},
    config::Config,
    security,
};
use reqwest::Client;
use serde_json::{Value, json};
use std::time::Duration;
use uuid::Uuid;

#[tokio::test]
#[ignore = "Uses configured PostgreSQL/Redis and an isolated schema"]
async fn local_recovery_revokes_account_access_without_changing_its_permissions_or_data() {
    dotenvy::dotenv().ok();
    let directory = tempfile::tempdir().unwrap();
    let mut config = Config::load().unwrap();
    config.schema = format!("test_{}", Uuid::new_v4().simple());
    config.data_root = directory.path().into();
    config.local_http = true;
    config.password_min_length = 14;
    let schema = config.schema.clone();
    let state = media_server::connect(config, true).await.unwrap();
    let (state, origin, task) = server::serve(state).await;
    let outcome = std::panic::AssertUnwindSafe(async {
        let original = security::token();
        let account = auth::insert_account(&state, AccountInput { name: None, child: false, birth_year: None, rating_offset: 0,
            username: "recovery-viewer".into(), password: original.clone(), admin: false, adult: false,
        }).await.unwrap();
        let other = auth::insert_account(&state, AccountInput { name: None, child: false, birth_year: None, rating_offset: 0,
            username: "other-owner".into(), password: security::token(), admin: true, adult: true,
        }).await.unwrap();
        let mut sessions = Vec::new();
        for (target, device) in [(account, false), (account, true), (other, false)] {
            let profile = sqlx::query_scalar("SELECT id FROM profiles WHERE account_id=$1")
                .bind(target).fetch_one(&state.db).await.unwrap();
            sessions.push(auth::new_session(&state, target, profile, "Recovery test", device).await.unwrap());
        }
        let client = Client::builder().timeout(Duration::from_secs(15)).build().unwrap();
        let started = client.post(format!("{origin}/api/v1/auth/device/start"))
            .json(&json!({"device_name":"Unredeemed recovery device"})).send().await.unwrap();
        assert_eq!(started.status(), 200);
        let challenge: Value = started.json().await.unwrap();
        let approved = client.post(format!("{origin}/api/v1/auth/device/approve"))
            .bearer_auth(&sessions[0].0).json(&json!({"user_code":challenge["user_code"]})).send().await.unwrap();
        assert_eq!(approved.status(), 200);
        sqlx::query("UPDATE sessions SET unlocked_until=clock_timestamp()+interval '5 minutes' WHERE account_id=$1")
            .bind(account).execute(&state.db).await.unwrap();
        let before: Value = sqlx::query_scalar("SELECT to_jsonb(a) FROM accounts a WHERE id=$1")
            .bind(account).fetch_one(&state.db).await.unwrap();
        let profiles: Value = sqlx::query_scalar("SELECT jsonb_agg(to_jsonb(p) ORDER BY id) FROM profiles p WHERE account_id=$1")
            .bind(account).fetch_one(&state.db).await.unwrap();
        for password in [String::new(), "é".repeat(13), "x".repeat(1025)] {
            assert!(auth::recovery::reset_password(&state, "recovery-viewer", password).await.is_err());
        }
        assert_eq!(auth::recovery::reset_password(&state, "missing", security::token()).await.unwrap_err().1, "account_not_found");
        assert_eq!(sqlx::query_scalar::<_, i64>("SELECT count(*) FROM sessions WHERE revoked").fetch_one(&state.db).await.unwrap(), 0);
        let next = "é".repeat(14);
        let output = tokio::process::Command::new(env!("CARGO_BIN_EXE_media-server"))
            .args(["admin", "reset-password", "--username", "recovery-viewer"])
            .env("MEDIA_DB_SCHEMA", &schema)
            .env("MEDIA_DATA_ROOT", directory.path())
            .env("MEDIA_ALLOW_LOCAL_HTTP", "true")
            .env("MEDIA_PUBLIC_BASE_URL", &origin)
            .env("MEDIA_AUTO_MIGRATE", "false")
            .env("MEDIA_PASSWORD_MIN_LENGTH", "14")
            .env("MEDIA_RECOVERY_PASSWORD", &next)
            .env_remove("MEDIA_RECOVERY_PASSWORD_FILE")
            .output().await.unwrap();
        assert!(output.status.success(), "{}", String::from_utf8_lossy(&output.stderr));
        assert!(!String::from_utf8_lossy(&output.stdout).contains(&next));
        assert!(!String::from_utf8_lossy(&output.stderr).contains(&next));
        for (token, _) in &sessions[..2] {
            assert_eq!(client.get(format!("{origin}/api/v1/auth/me")).bearer_auth(token).send().await.unwrap().status(), 401);
        }
        assert_eq!(client.get(format!("{origin}/api/v1/auth/me")).bearer_auth(&sessions[2].0).send().await.unwrap().status(), 200);
        let revoked: bool = sqlx::query_scalar("SELECT bool_and(revoked AND unlocked_until IS NULL) FROM sessions WHERE account_id=$1")
            .bind(account).fetch_one(&state.db).await.unwrap();
        assert!(revoked);
        let polled: Value = client.post(format!("{origin}/api/v1/auth/device/poll"))
            .json(&json!({"device_code":challenge["device_code"]})).send().await.unwrap().json().await.unwrap();
        assert_eq!(polled, json!({"status":"cancelled"}));
        let mut after: Value = sqlx::query_scalar("SELECT to_jsonb(a) FROM accounts a WHERE id=$1")
            .bind(account).fetch_one(&state.db).await.unwrap();
        let hash = after["password_hash"].as_str().unwrap();
        assert!(security::verify(&next, hash));
        assert!(!security::verify(&original, hash));
        after["password_hash"] = before["password_hash"].clone();
        assert_eq!(after, before);
        assert_eq!(sqlx::query_scalar::<_, Value>("SELECT jsonb_agg(to_jsonb(p) ORDER BY id) FROM profiles p WHERE account_id=$1")
            .bind(account).fetch_one(&state.db).await.unwrap(), profiles);
        for (password, expected) in [(&original, 401), (&next, 200)] {
            assert_eq!(client.post(format!("{origin}/api/v1/auth/login"))
                .json(&json!({"username":"recovery-viewer","password":password})).send().await.unwrap().status(), expected);
        }
        let final_password = security::token();
        let password_file = directory.path().join("recovery-password");
        tokio::fs::write(&password_file, format!("\u{feff}{final_password}\r\n")).await.unwrap();
        let output = tokio::process::Command::new(env!("CARGO_BIN_EXE_media-server"))
            .args(["admin", "reset-password", "--username", "recovery-viewer"])
            .env("MEDIA_DB_SCHEMA", &schema)
            .env("MEDIA_DATA_ROOT", directory.path())
            .env("MEDIA_ALLOW_LOCAL_HTTP", "true")
            .env("MEDIA_PUBLIC_BASE_URL", &origin)
            .env("MEDIA_AUTO_MIGRATE", "false")
            .env("MEDIA_PASSWORD_MIN_LENGTH", "14")
            .env_remove("MEDIA_RECOVERY_PASSWORD")
            .env("MEDIA_RECOVERY_PASSWORD_FILE", password_file)
            .output().await.unwrap();
        assert!(output.status.success(), "{}", String::from_utf8_lossy(&output.stderr));
        assert!(!String::from_utf8_lossy(&output.stdout).contains(&final_password));
        assert!(!String::from_utf8_lossy(&output.stderr).contains(&final_password));
        assert_eq!(client.post(format!("{origin}/api/v1/auth/login"))
            .json(&json!({"username":"recovery-viewer","password":final_password})).send().await.unwrap().status(), 200);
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

#[tokio::test]
#[ignore = "Uses configured PostgreSQL/Redis and an isolated schema"]
async fn password_verified_before_recovery_cannot_create_a_session_after_recovery() {
    dotenvy::dotenv().ok();
    let directory = tempfile::tempdir().unwrap();
    let mut config = Config::load().unwrap();
    config.schema = format!("test_{}", Uuid::new_v4().simple());
    config.database = config.database.application_name(&config.schema);
    config.data_root = directory.path().into();
    config.local_http = true;
    let schema = config.schema.clone();
    let state = media_server::connect(config, true).await.unwrap();
    let (state, origin, task) = server::serve(state).await;
    let outcome = std::panic::AssertUnwindSafe(async {
        let original = security::token();
        let account = auth::insert_account(
            &state,
            AccountInput {
                name: None,
                child: false,
                birth_year: None,
                rating_offset: 0,
                username: "recovery-race".into(),
                password: original.clone(),
                admin: true,
                adult: true,
            },
        )
        .await
        .unwrap();
        let mut blocker = state.db.begin().await.unwrap();
        sqlx::query("SELECT id FROM accounts WHERE id=$1 FOR UPDATE")
            .bind(account)
            .execute(&mut *blocker)
            .await
            .unwrap();
        let next = security::token();
        let recovery_state = state.clone();
        let recovery_password = next.clone();
        let recovery = tokio::spawn(async move {
            auth::recovery::reset_password(&recovery_state, "recovery-race", recovery_password)
                .await
        });
        wait_for_blocked_query(
            &state,
            "SELECT id FROM accounts WHERE username=$1 FOR UPDATE",
        )
        .await;
        let client = Client::builder()
            .timeout(Duration::from_secs(15))
            .build()
            .unwrap();
        let stale = client
            .post(format!("{origin}/api/v1/auth/login"))
            .json(&json!({"username":"recovery-race","password":original}));
        let login = tokio::spawn(async move { stale.send().await.unwrap() });
        wait_for_blocked_query(
            &state,
            "SELECT password_hash FROM accounts WHERE id=$1 FOR SHARE",
        )
        .await;
        blocker.commit().await.unwrap();
        assert_eq!(recovery.await.unwrap().unwrap(), account);
        assert_eq!(login.await.unwrap().status(), 401);
        assert_eq!(
            sqlx::query_scalar::<_, i64>("SELECT count(*) FROM sessions")
                .fetch_one(&state.db)
                .await
                .unwrap(),
            0
        );
        assert_eq!(
            client
                .post(format!("{origin}/api/v1/auth/login"))
                .json(&json!({"username":"recovery-race","password":next}))
                .send()
                .await
                .unwrap()
                .status(),
            200
        );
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
async fn first_account_and_its_session_become_visible_together_before_recovery() {
    dotenvy::dotenv().ok();
    let directory = tempfile::tempdir().unwrap();
    let mut config = Config::load().unwrap();
    config.schema = format!("test_{}", Uuid::new_v4().simple());
    config.database = config.database.application_name(&config.schema);
    config.data_root = directory.path().into();
    config.local_http = true;
    let schema = config.schema.clone();
    let state = media_server::connect(config, true).await.unwrap();
    let (state, origin, task) = server::serve(state).await;
    let outcome = std::panic::AssertUnwindSafe(async {
        sqlx::query("CREATE FUNCTION hold_initial_session() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN PERFORM pg_advisory_xact_lock(hashtextextended(current_schema() || ':initial-session',0)); RETURN NEW; END; $$")
            .execute(&state.db).await.unwrap();
        sqlx::query("CREATE TRIGGER hold_initial_session BEFORE INSERT ON sessions FOR EACH ROW EXECUTE FUNCTION hold_initial_session()")
            .execute(&state.db).await.unwrap();
        let mut blocker = state.db.begin().await.unwrap();
        sqlx::query("SELECT pg_advisory_xact_lock(hashtextextended(current_schema() || ':initial-session',0))")
            .execute(&mut *blocker).await.unwrap();
        let client = Client::builder().timeout(Duration::from_secs(15)).build().unwrap();
        let request = client.post(format!("{origin}/api/v1/setup"))
            .json(&json!({"username":"setup-recovery","password":security::token()}));
        let setup = tokio::spawn(async move { request.send().await.unwrap() });
        wait_for_blocked_query(&state, "INSERT INTO sessions%").await;
        assert_eq!(sqlx::query_scalar::<_, i64>("SELECT count(*) FROM accounts").fetch_one(&state.db).await.unwrap(), 0);
        assert_eq!(auth::recovery::reset_password(&state, "setup-recovery", security::token()).await.unwrap_err().1, "account_not_found");
        blocker.commit().await.unwrap();
        let response = setup.await.unwrap();
        assert_eq!(response.status(), 200);
        let cookie = response.headers()["set-cookie"].to_str().unwrap().split(';').next().unwrap().to_owned();
        let identity: Value = response.json().await.unwrap();
        let account = auth::recovery::reset_password(&state, "setup-recovery", security::token()).await.unwrap();
        assert_eq!(identity["account_id"], account.to_string());
        assert_eq!(client.get(format!("{origin}/api/v1/auth/me")).header("Cookie", cookie).send().await.unwrap().status(), 401);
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

async fn wait_for_blocked_query(state: &media_server::AppState, query_pattern: &str) {
    tokio::time::timeout(Duration::from_secs(10), async {
        loop {
            let blocked: bool = sqlx::query_scalar("SELECT EXISTS(SELECT 1 FROM pg_stat_activity WHERE query LIKE $1 AND application_name=$2 AND wait_event_type='Lock' AND cardinality(pg_blocking_pids(pid))>0)")
                .bind(query_pattern).bind(&state.config.schema).fetch_one(&state.db).await.unwrap();
            if blocked {
                break;
            }
            tokio::time::sleep(Duration::from_millis(10)).await;
        }
    }).await.expect("Expected authentication lock was not reached");
}
