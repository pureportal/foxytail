use axum::{
    body::{Body, to_bytes},
    http::{Method, Request, header},
};
use chrono::{DateTime, TimeDelta, Utc};
use futures_util::FutureExt;
use media_server::{
    AppState,
    ai::sign_in,
    auth::{self, AccountInput},
    config::Config,
};
use serde_json::{Value, json};
use std::path::{Path, PathBuf};
use tower::ServiceExt;
use uuid::Uuid;

const TOKEN: &str = "sk-ant-oat01-foxytail_test-1234567890";
const CLAUDE: &str = r#"
const accepted = process.env.CLAUDE_CODE_OAUTH_TOKEN === "sk-ant-oat01-foxytail_test-1234567890";
const args = process.argv.slice(2);
if (args[0] === "--version") console.log("2.1.337 (Claude Code)");
else if (args[0] === "auth") console.log(JSON.stringify({ loggedIn: accepted, loginExpiresAt: null }));
else {
  process.stdin.resume();
  process.stdin.on("end", () => {
    console.log(JSON.stringify({
      type: "result",
      subtype: "success",
      is_error: !accepted,
      result: accepted ? "OK." : "Failed to authenticate. API Error: 401 OAuth access token is invalid.",
      session_id: "s1",
    }));
    process.exitCode = accepted ? 0 : 1;
  });
}
"#;

fn claude_stand_in(directory: &Path) -> PathBuf {
    let script = directory.join("claude.mjs");
    std::fs::write(&script, CLAUDE).unwrap();
    let script = script.display();
    if cfg!(windows) {
        let command = directory.join("claude.cmd");
        std::fs::write(&command, format!("@node \"{script}\" %*\r\n")).unwrap();
        return command;
    }
    let command = directory.join("claude");
    std::fs::write(
        &command,
        format!("#!/bin/sh\nexec node \"{script}\" \"$@\"\n"),
    )
    .unwrap();
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        std::fs::set_permissions(&command, std::fs::Permissions::from_mode(0o755)).unwrap();
    }
    command
}

async fn restarted(state: &AppState) -> AppState {
    media_server::connect(state.config.as_ref().clone(), false)
        .await
        .unwrap()
}

async fn account(state: &AppState, name: &str, admin: bool) -> (String, Uuid) {
    let account = auth::insert_account(
        state,
        AccountInput {
            name: name.into(),
            child: false,
            birth_year: None,
            rating_offset: 0,
            admin,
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
    let token = auth::new_session(state, account, profile, "Sign-in test", false)
        .await
        .unwrap()
        .0;
    (token, profile)
}

async fn call(
    state: &AppState,
    session: &str,
    method: Method,
    route: &str,
    body: Value,
) -> (u16, Value) {
    let request = Request::builder()
        .method(method)
        .uri(format!("/api/v1{route}"))
        .header(header::HOST, "127.0.0.1")
        .header(header::AUTHORIZATION, format!("Bearer {session}"))
        .header(header::CONTENT_TYPE, "application/json")
        .body(Body::from(body.to_string()))
        .unwrap();
    let response = media_server::router(state.clone())
        .unwrap()
        .oneshot(request)
        .await
        .unwrap();
    let status = response.status().as_u16();
    let body = to_bytes(response.into_body(), usize::MAX).await.unwrap();
    (
        status,
        serde_json::from_slice(&body).unwrap_or_else(|_| String::from_utf8_lossy(&body).into()),
    )
}

async fn notified(state: &AppState) -> Vec<(Uuid, bool)> {
    sqlx::query_as("SELECT profile_id,pushed FROM notifications WHERE kind='sign_in_ending'")
        .fetch_all(&state.db)
        .await
        .unwrap()
}

async fn warned_before_the_token_ends(state: &AppState) {
    let (owner, profile) = account(state, "sign-in-owner", true).await;
    let (viewer, _) = account(state, "sign-in-viewer", false).await;
    sqlx::query("UPDATE sessions SET settings_until=now()+interval '1 hour'")
        .execute(&state.db)
        .await
        .unwrap();
    let save = |token: &str| {
        let body = json!({ "token": token });
        let owner = owner.clone();
        async move {
            call(
                state,
                &owner,
                Method::PUT,
                "/ai/settings/providers/claude/token",
                body,
            )
            .await
        }
    };

    let (status, rejected) = save("sk-ant-oat01-rejected-1234567890").await;
    assert_eq!((status, &rejected["error"]), (400, &json!("invalid_token")));

    let (status, settings) = save(TOKEN).await;
    assert_eq!(status, 200, "{settings}");
    assert!(!settings.to_string().contains(TOKEN));
    let (sealed, expires_at): (String, DateTime<Utc>) =
        sqlx::query_as("SELECT encrypted_token,expires_at FROM ai_sign_in_tokens")
            .fetch_one(&state.db)
            .await
            .unwrap();
    assert!(!sealed.contains(TOKEN));
    assert!(expires_at > Utc::now() + TimeDelta::days(364));

    let (status, selected) = call(
        state,
        &owner,
        Method::PUT,
        "/ai/settings/tasks/assistant",
        json!({"provider": "claude", "model": "sonnet", "effort": null}),
    )
    .await;
    assert_eq!(status, 200, "{selected}");
    let worker = restarted(state).await;
    sign_in::check(&worker).await.unwrap();
    assert!(notified(state).await.is_empty());
    worker.db.close().await;

    let ends_at = Utc::now() + TimeDelta::days(9);
    sqlx::query("UPDATE ai_sign_in_tokens SET expires_at=$1")
        .bind(ends_at)
        .execute(&state.db)
        .await
        .unwrap();
    let worker = restarted(state).await;
    sign_in::check(&worker).await.unwrap();
    assert_eq!(notified(state).await, [(profile, false)]);
    sqlx::query("UPDATE notifications SET pushed=true,renew_by=renew_by+1")
        .execute(&state.db)
        .await
        .unwrap();
    sign_in::check(&worker).await.unwrap();
    assert_eq!(notified(state).await, [(profile, true)]);
    let renew_by = (ends_at - TimeDelta::days(3)).date_naive();
    let (_, overview) = call(&worker, &owner, Method::GET, "/ai", Value::Null).await;
    assert_eq!(
        overview["sign_in_ending"],
        json!({"provider": "claude", "renew_by": renew_by})
    );
    worker.db.close().await;
    let (_, inbox) = call(state, &owner, Method::GET, "/notifications", Value::Null).await;
    assert_eq!(inbox["items"][0]["kind"], "sign_in_ending");
    assert_eq!(inbox["items"][0]["title"], "Claude Code sign-in ends soon");
    assert_eq!(
        inbox["items"][0]["text"],
        renew_by.format("Sign in again by %B %-d").to_string()
    );
    sqlx::query(
        "UPDATE accounts SET admin=false WHERE id=(SELECT account_id FROM profiles WHERE id=$1)",
    )
    .bind(profile)
    .execute(&state.db)
    .await
    .unwrap();
    let (_, inbox) = call(state, &owner, Method::GET, "/notifications", Value::Null).await;
    assert_eq!(inbox["items"], json!([]));
    sqlx::query(
        "UPDATE accounts SET admin=true WHERE id=(SELECT account_id FROM profiles WHERE id=$1)",
    )
    .bind(profile)
    .execute(&state.db)
    .await
    .unwrap();
    let (_, inbox) = call(state, &viewer, Method::GET, "/notifications", Value::Null).await;
    assert_eq!(inbox["items"], json!([]));

    assert_eq!(save(TOKEN).await.0, 200);
    let worker = restarted(state).await;
    sign_in::check(&worker).await.unwrap();
    assert!(notified(state).await.is_empty());
    worker.db.close().await;

    let (status, _) = call(
        state,
        &owner,
        Method::POST,
        "/ai/settings/providers/claude/sign-out",
        json!({}),
    )
    .await;
    assert_eq!(status, 200);
    let tokens: i64 = sqlx::query_scalar("SELECT count(*) FROM ai_sign_in_tokens")
        .fetch_one(&state.db)
        .await
        .unwrap();
    assert_eq!(tokens, 0);
}

#[test]
#[ignore = "Uses configured PostgreSQL/Redis and a stand-in for Claude Code run by Node"]
fn administrators_are_warned_before_a_claude_token_ends() {
    let directory = tempfile::tempdir().unwrap();
    let claude = claude_stand_in(directory.path());
    unsafe { std::env::set_var("PUREPORTAL_AI_CLAUDE_PATH", claude) };
    tokio::runtime::Runtime::new().unwrap().block_on(async {
        dotenvy::dotenv().ok();
        let mut config = Config::load().unwrap();
        config.schema = format!("assistant_sign_in_{}", Uuid::new_v4().simple());
        config.data_root = directory.path().into();
        config.local_http = true;
        config.public_url = Some("http://127.0.0.1".parse().unwrap());
        let schema = config.schema.clone();
        let state = media_server::connect(config, true).await.unwrap();
        let outcome = std::panic::AssertUnwindSafe(warned_before_the_token_ends(&state))
            .catch_unwind()
            .await;
        sqlx::query(sqlx::AssertSqlSafe(format!("DROP SCHEMA {schema} CASCADE")))
            .execute(&state.db)
            .await
            .unwrap();
        state.db.close().await;
        outcome.unwrap();
    });
}
