#[path = "support/device_credentials.rs"]
mod credentials_support;
#[path = "device_credentials/expiry.rs"]
mod expiry;
#[path = "support/pairing.rs"]
mod fixture;
#[path = "device_credentials/invitations.rs"]
mod invitations;
#[path = "device_credentials/retention.rs"]
mod retention;

use fixture::{Fixture, response_json};
use futures_util::FutureExt;
use media_server::{auth, security};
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
    fixture.request(Method::POST, "/api/v1/auth/device/refresh", None,
        json!({"server_id":credential["server_id"],"refresh_token":credential["refresh_token"],"request_id":request})).await
}

#[tokio::test]
#[ignore = "Uses configured PostgreSQL/Redis and an isolated schema"]
async fn rotation_renews_expired_access_without_extending_privileges_and_retries_safely() {
    let fixture = Fixture::new().await;
    let outcome = std::panic::AssertUnwindSafe(async {
        let (owner, credential) = paired(&fixture, "refresh-owner").await;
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
        for field in ["access_token","refresh_token","session_id","access_expires_at","refresh_expires_at"] {assert_eq!(retry[field],rotated[field]);}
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
        assert_eq!(refresh(&fixture, &credential, request).await.status(), 409);
        assert_eq!(fixture.request(Method::GET, "/api/v1/auth/me", renewed["access_token"].as_str(), Value::Null).await.status(), 200);
        let devices = response_json(fixture.request(Method::GET, "/api/v1/devices", Some(&owner.token), Value::Null).await, 200).await;
        let device = devices.as_array().unwrap().iter().find(|device| device["id"] == renewed["session_id"]).unwrap();
        assert_eq!(chrono::DateTime::parse_from_rfc3339(device["expires_at"].as_str().unwrap()).unwrap(), chrono::DateTime::parse_from_rfc3339(renewed["refresh_expires_at"].as_str().unwrap()).unwrap());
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
        let reused = response_json(refresh(&fixture, &credential, Uuid::new_v4()).await, 401).await;
        assert_eq!(reused["error"], "refresh_credential_reused");
        let audited: i64 = sqlx::query_scalar("SELECT count(*) FROM audit_events WHERE action='refresh_credential_reused' AND object_id=$1").bind(first["session_id"].as_str().unwrap().parse::<Uuid>().unwrap()).fetch_one(&fixture.state.db).await.unwrap();
        assert_eq!(audited, 1);
        assert_eq!(
            fixture
                .request(
                    Method::GET,
                    "/api/v1/auth/me",
                    first["access_token"].as_str(),
                    Value::Null
                )
                .await
                .status(),
            401
        );
        assert_eq!(
            refresh(&fixture, &first, Uuid::new_v4()).await.status(),
            401
        );
        assert_eq!(refresh(&fixture, &credential, request).await.status(), 401);
        assert_eq!(
            response_json(
                fixture
                    .request(
                        Method::GET,
                        "/api/v1/auth/me",
                        Some(&owner.token),
                        Value::Null
                    )
                    .await,
                200
            )
            .await["session_id"],
            json!(owner.session)
        );
    })
    .catch_unwind()
    .await;
    fixture.finish(outcome).await;
}

#[tokio::test]
#[ignore = "Uses configured PostgreSQL/Redis and an isolated schema"]
async fn refresh_is_bound_to_installation_and_live_session_even_with_cached_replies() {
    let fixture = Fixture::new().await;
    let outcome = std::panic::AssertUnwindSafe(async {
        let (owner, credential) = paired(&fixture, "refresh-policy-owner").await;
        let request = Uuid::new_v4();
        let mut wrong = credential.clone();
        wrong["server_id"] = json!(Uuid::new_v4());
        assert_eq!(refresh(&fixture, &wrong, request).await.status(), 400);
        let policy = response_json(
            fixture
                .request(
                    Method::GET,
                    "/api/v1/server/pairing-policy",
                    Some(&owner.token),
                    Value::Null,
                )
                .await,
            200,
        )
        .await;
        let mut disabled = policy;
        disabled["enabled"] = json!(false);
        assert_eq!(
            fixture
                .request(
                    Method::PUT,
                    "/api/v1/server/pairing-policy",
                    Some(&owner.token),
                    disabled
                )
                .await
                .status(),
            200
        );
        let rotated = response_json(refresh(&fixture, &credential, request).await, 200).await;
        auth::recovery::reset_password(&fixture.state, "refresh-policy-owner", security::token())
            .await
            .unwrap();
        assert_eq!(refresh(&fixture, &credential, request).await.status(), 401);
        assert_eq!(
            refresh(&fixture, &rotated, Uuid::new_v4()).await.status(),
            401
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
    })
    .catch_unwind()
    .await;
    fixture.finish(outcome).await;
}
