#[path = "device_credentials/authorization_code.rs"]
mod authorization_code;
#[path = "support/device_credentials.rs"]
mod credentials_support;
#[path = "device_credentials/expiry.rs"]
mod expiry;
#[path = "support/pairing.rs"]
mod fixture;
#[path = "device_credentials/grant.rs"]
mod grant;
#[path = "device_credentials/retention.rs"]
mod retention;

use fixture::{Fixture, browser, response_json};
use futures_util::FutureExt;
use media_server::security;
use reqwest::Method;
use serde_json::{Value, json};
use uuid::Uuid;

async fn paired(fixture: &Fixture, username: &str) -> (fixture::Actor, Value) {
    let owner = fixture.actor(username, true, true).await;
    let invitation = fixture.invite(&owner).await;
    let challenge = response_json(fixture.claim(&invitation).await, 200).await;
    assert_eq!(fixture.approve(&owner, &challenge).await.status(), 200);
    let credential = response_json(fixture.poll(&challenge).await, 200).await;
    (owner, credential)
}

async fn refresh(fixture: &Fixture, credential: &Value, request: Uuid) -> reqwest::Response {
    credentials_support::refresh_with(
        &fixture.client,
        &fixture.origin,
        credentials_support::TV_CLIENT,
        credential,
        request,
    )
    .await
}

#[tokio::test]
#[ignore = "Uses configured PostgreSQL/Redis and an isolated schema"]
async fn rotation_renews_expired_access_without_extending_privileges_and_retries_safely() {
    let fixture = Fixture::new().await;
    let outcome = std::panic::AssertUnwindSafe(async {
        let (owner, credential) = paired(&fixture, "refresh-owner").await;
        assert_eq!(credential["token_type"], "Bearer");
        assert_eq!(credential["scope"], "playback");
        let session = credential["session_id"].as_str().unwrap().parse::<Uuid>().unwrap();
        let access = credential["access_token"].as_str().unwrap();
        let secret = credential["refresh_token"].as_str().unwrap();
        assert_ne!(secret, access);
        let original: Value = response_json(fixture.request(Method::GET,"/api/v1/auth/me",Some(access),Value::Null).await,200).await;
        assert_eq!(original["session_id"],credential["session_id"]);
        assert_eq!(original["profile_id"],json!(owner.profile));
        assert_eq!(original["account_id"],json!(owner.account));
        assert_eq!(original["admin"],false);
        assert_eq!(original["unlocked"],false);
        assert_eq!(fixture.request(Method::GET,"/api/v1/auth/me",Some(secret),Value::Null).await.status(),401);
        sqlx::query("UPDATE sessions SET access_expires_at=clock_timestamp()-interval '1 second' WHERE id=$1").bind(session).execute(&fixture.state.db).await.unwrap();
        assert_eq!(response_json(fixture.request(Method::GET,"/api/v1/auth/me",Some(access),Value::Null).await,401).await["error"],"access_token_expired");
        let request = Uuid::new_v4();
        let rotated = response_json(refresh(&fixture,&credential,request).await,200).await;
        assert_eq!(rotated["server_id"],credential["server_id"]);
        assert_eq!(rotated["session_id"],credential["session_id"]);
        assert_ne!(rotated["access_token"],credential["access_token"]);
        assert_ne!(rotated["refresh_token"],credential["refresh_token"]);
        assert_eq!(fixture.request(Method::GET,"/api/v1/auth/me",Some(access),Value::Null).await.status(),401);
        let current = response_json(fixture.request(Method::GET,"/api/v1/auth/me",rotated["access_token"].as_str(),Value::Null).await,200).await;
        for field in ["session_id","account_id","profile_id","permissions_version","admin","adult","unlocked"] { assert_eq!(current[field],original[field]); }
        let retry = response_json(refresh(&fixture,&credential,request).await,200).await;
        for field in ["access_token","refresh_token","session_id"] {assert_eq!(retry[field],rotated[field]);}
        let stored: Vec<(String,Option<String>)> = sqlx::query_as("SELECT token_hash,response FROM refresh_credentials WHERE session_id=$1").bind(session).fetch_all(&fixture.state.db).await.unwrap();
        assert_eq!(stored.len(),2);
        assert!(stored.iter().any(|(hash,_)|hash==&security::digest(secret)));
        for (hash,response) in stored {
            for raw in [secret,access,rotated["refresh_token"].as_str().unwrap(),rotated["access_token"].as_str().unwrap()] {
                assert_ne!(hash,raw);
                assert!(!response.as_deref().unwrap_or_default().contains(raw));
            }
        }
        let timing:bool=sqlx::query_scalar("SELECT access_expires_at BETWEEN clock_timestamp()+interval '23 hours' AND clock_timestamp()+interval '24 hours' AND expires_at BETWEEN clock_timestamp()+interval '27 days' AND clock_timestamp()+interval '28 days' FROM sessions WHERE id=$1").bind(session).fetch_one(&fixture.state.db).await.unwrap();
        assert!(timing);
        sqlx::query("UPDATE sessions SET expires_at=clock_timestamp()+interval '1 minute' WHERE id=$1").bind(session).execute(&fixture.state.db).await.unwrap();
        let renewed = response_json(refresh(&fixture, &rotated, Uuid::new_v4()).await, 200).await;
        let renewal:bool=sqlx::query_scalar("SELECT expires_at>clock_timestamp()+interval '27 days' FROM sessions WHERE id=$1").bind(session).fetch_one(&fixture.state.db).await.unwrap();
        assert!(renewal);
        assert_eq!(response_json(refresh(&fixture, &credential, request).await, 400).await["error"], "invalid_grant");
        assert_eq!(fixture.request(Method::GET, "/api/v1/auth/me", renewed["access_token"].as_str(), Value::Null).await.status(), 200);
    }).catch_unwind().await;
    fixture.finish(outcome).await;
}

#[tokio::test]
#[ignore = "Uses configured PostgreSQL/Redis and an isolated schema"]
async fn concurrent_idempotent_rotation_and_reuse_revoke_the_whole_device_family() {
    let fixture = Fixture::new().await;
    let outcome = std::panic::AssertUnwindSafe(async {
        let (owner, credential) = paired(&fixture, "refresh-race-owner").await;
        let request = Uuid::new_v4();
        let (first, second) = tokio::join!(
            refresh(&fixture, &credential, request),
            refresh(&fixture, &credential, request)
        );
        let first = response_json(first, 200).await;
        let second = response_json(second, 200).await;
        assert_eq!(first["access_token"], second["access_token"]);
        assert_eq!(first["refresh_token"], second["refresh_token"]);
        let reused = response_json(refresh(&fixture, &credential, Uuid::new_v4()).await, 400).await;
        assert_eq!(reused["error"], "invalid_grant");
        let audited: i64 = sqlx::query_scalar("SELECT count(*) FROM audit_events WHERE action='refresh_credential_reused' AND object_id=$1").bind(first["session_id"].as_str().unwrap().parse::<Uuid>().unwrap()).fetch_one(&fixture.state.db).await.unwrap();
        assert_eq!(audited, 1);
        assert_eq!(fixture.request(Method::GET, "/api/v1/auth/me", first["access_token"].as_str(), Value::Null).await.status(), 401);
        assert_eq!(refresh(&fixture, &first, Uuid::new_v4()).await.status(), 400);
        assert_eq!(refresh(&fixture, &credential, request).await.status(), 400);
        assert_eq!(
            response_json(fixture.request(Method::GET, "/api/v1/auth/me", Some(&owner.token), Value::Null).await, 200).await["session_id"],
            json!(owner.session)
        );
    })
    .catch_unwind()
    .await;
    fixture.finish(outcome).await;
}

#[tokio::test]
#[ignore = "Uses configured PostgreSQL/Redis and an isolated schema"]
async fn refresh_is_bound_to_the_tv_client_and_the_live_account() {
    let fixture = Fixture::new().await;
    let outcome = std::panic::AssertUnwindSafe(async {
        let (owner, credential) = paired(&fixture, "refresh-policy-owner").await;
        let foreign = fixture
            .client
            .post(format!("{}/oauth/token", fixture.origin))
            .form(&[
                ("grant_type", "refresh_token"),
                ("client_id", "another-app"),
                (
                    "refresh_token",
                    credential["refresh_token"].as_str().unwrap(),
                ),
            ])
            .send()
            .await
            .unwrap();
        assert_eq!(response_json(foreign, 401).await["error"], "invalid_client");
        let request = Uuid::new_v4();
        let rotated = response_json(refresh(&fixture, &credential, request).await, 200).await;
        fixture
            .state
            .auth
            .revoke_user_sessions(owner.account, "test")
            .await
            .unwrap();
        assert_eq!(refresh(&fixture, &credential, request).await.status(), 400);
        assert_eq!(
            refresh(&fixture, &rotated, Uuid::new_v4()).await.status(),
            400
        );
        assert_eq!(
            fixture
                .request(
                    Method::GET,
                    "/api/v1/auth/me",
                    rotated["access_token"].as_str(),
                    Value::Null
                )
                .await
                .status(),
            401
        );
        let signed_out = fixture
            .browser_request(Method::GET, "/api/v1/auth/me", &owner, Value::Null)
            .await;
        assert_eq!(signed_out.status(), 401);
        let browser = browser::sign_in(&fixture.state, owner.account).await;
        assert_eq!(
            browser
                .sign(
                    fixture
                        .client
                        .get(format!("{}/api/v1/auth/me", fixture.origin))
                )
                .send()
                .await
                .unwrap()
                .status(),
            200
        );
    })
    .catch_unwind()
    .await;
    fixture.finish(outcome).await;
}
