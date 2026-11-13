#[path = "support/pairing.rs"]
mod fixture;

use fixture::{Fixture, response_json};
use futures_util::FutureExt;
use media_server::{auth, security};
use reqwest::Method;
use serde_json::{Value, json};
use uuid::Uuid;

const AGENT: &str =
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/142.0.0.0 Safari/537.36";

#[tokio::test]
#[ignore = "Uses configured PostgreSQL/Redis and an isolated schema"]
async fn browser_identity_survives_logout_and_adopts_the_existing_session() {
    let fixture = Fixture::new().await;
    let outcome = std::panic::AssertUnwindSafe(async {
        let password = security::token();
        let account = create_account(&fixture, "returning-owner", &password).await;
        let profile = sqlx::query_scalar("SELECT id FROM profiles WHERE account_id=$1")
            .bind(account)
            .fetch_one(&fixture.state.db)
            .await
            .unwrap();
        let (old_token, old_identity) =
            auth::new_session(&fixture.state, account, profile, "Browser", false)
                .await
                .unwrap();
        let (cookie, identity) = login(
            &fixture,
            "returning-owner",
            &password,
            &format!("media_session={old_token}"),
        )
        .await;
        assert_ne!(identity["session_id"], json!(old_identity.session_id));
        assert_eq!(
            fixture
                .request(
                    Method::GET,
                    "/api/v1/auth/me",
                    Some(&old_token),
                    Value::Null
                )
                .await
                .status(),
            401
        );
        let logout = fixture
            .client
            .post(format!("{}/api/v1/auth/logout", fixture.origin))
            .header("cookie", &cookie)
            .header("x-csrf-token", identity["csrf"].as_str().unwrap())
            .send()
            .await
            .unwrap();
        assert_eq!(logout.status(), 204);
        assert!(
            !logout
                .headers()
                .get_all("set-cookie")
                .iter()
                .any(|value| value.to_str().unwrap().contains("media_browser="))
        );
        let browser_cookie = cookie
            .split("; ")
            .find(|value| value.starts_with("media_browser="))
            .unwrap();
        assert_eq!(
            fixture
                .client
                .get(format!("{}/api/v1/auth/me", fixture.origin))
                .header("cookie", browser_cookie)
                .send()
                .await
                .unwrap()
                .status(),
            401
        );
        let (next_cookie, _) = login(&fixture, "returning-owner", &password, browser_cookie).await;
        assert!(next_cookie.contains(browser_cookie));
        let pairing = fixture
            .client
            .post(format!("{}/api/v1/auth/device/start", fixture.origin))
            .header("cookie", browser_cookie)
            .json(&json!({"device_name":"New TV"}))
            .send()
            .await
            .unwrap();
        assert_eq!(pairing.status(), 200);
        let devices: Value = fixture
            .client
            .get(format!("{}/api/v1/devices", fixture.origin))
            .header("cookie", next_cookie)
            .send()
            .await
            .unwrap()
            .json()
            .await
            .unwrap();
        assert_eq!(devices.as_array().unwrap().len(), 1);
    })
    .catch_unwind()
    .await;
    fixture.finish(outcome).await;
}

async fn login(fixture: &Fixture, username: &str, password: &str, cookie: &str) -> (String, Value) {
    let response = fixture
        .client
        .post(format!("{}/api/v1/auth/login", fixture.origin))
        .header("cookie", cookie)
        .header("user-agent", AGENT)
        .json(&json!({"username":username,"password":password}))
        .send()
        .await
        .unwrap();
    assert_eq!(response.status(), 200);
    assert_eq!(response.headers().get_all("set-cookie").iter().count(), 2);
    let cookies = response
        .headers()
        .get_all("set-cookie")
        .iter()
        .map(|value| {
            let value = value.to_str().unwrap();
            assert!(value.contains("HttpOnly; SameSite=Strict"));
            value.split(';').next().unwrap().to_owned()
        })
        .collect::<Vec<_>>()
        .join("; ");
    (cookies, response.json().await.unwrap())
}

async fn create_account(fixture: &Fixture, username: &str, password: &str) -> Uuid {
    auth::insert_account(
        &fixture.state,
        auth::AccountInput {
            name: None,
            child: false,
            birth_year: None,
            rating_offset: 0,
            username: username.into(),
            password: password.into(),
            admin: true,
            adult: true,
        },
    )
    .await
    .unwrap()
}

#[tokio::test]
#[ignore = "Uses configured PostgreSQL/Redis and an isolated schema"]
async fn browser_sign_ins_replace_only_the_same_browser_and_rotate_credentials() {
    let fixture = Fixture::new().await;
    let outcome = std::panic::AssertUnwindSafe(async {
        let password = security::token();
        let account = create_account(&fixture, "browser-owner", &password).await;
        let (cookie, first) = login(&fixture, "browser-owner", &password, "").await;
        let (separate_cookie, separate) = login(&fixture, "browser-owner", &password, "").await;
        assert_ne!(cookie, separate_cookie);
        let rejected = fixture
            .client
            .post(format!("{}/api/v1/auth/login", fixture.origin))
            .header("cookie", &cookie)
            .json(&json!({"username":"browser-owner","password":"wrong"}))
            .send()
            .await
            .unwrap();
        assert_eq!(rejected.status(), 401);
        assert_eq!(
            fixture
                .client
                .get(format!("{}/api/v1/auth/me", fixture.origin))
                .header("cookie", &cookie)
                .send()
                .await
                .unwrap()
                .status(),
            200
        );
        let (replacement_cookie, replacement) =
            login(&fixture, "browser-owner", &password, &cookie).await;
        assert_ne!(replacement["session_id"], first["session_id"]);
        assert_eq!(
            cookie.split("media_browser=").nth(1),
            replacement_cookie.split("media_browser=").nth(1)
        );
        assert_eq!(
            fixture
                .client
                .get(format!("{}/api/v1/auth/me", fixture.origin))
                .header("cookie", &cookie)
                .send()
                .await
                .unwrap()
                .status(),
            401
        );
        let devices: Value = fixture
            .client
            .get(format!("{}/api/v1/devices", fixture.origin))
            .header("cookie", &replacement_cookie)
            .send()
            .await
            .unwrap()
            .json()
            .await
            .unwrap();
        assert_eq!(devices.as_array().unwrap().len(), 2);
        assert_eq!(devices[0]["id"], replacement["session_id"]);
        assert_eq!(devices[0]["user_agent"], AGENT);
        assert_eq!(devices[0]["username"], "browser-owner");
        assert_eq!(devices[0]["profile_name"], "browser-owner");
        assert_eq!(devices[0]["administration"], true);
        assert!(devices[0]["created_at"].is_string());
        assert!(
            devices
                .as_array()
                .unwrap()
                .iter()
                .any(|entry| entry["id"] == separate["session_id"])
        );
        let other = create_account(&fixture, "other-browser-owner", &password).await;
        let (_, other_identity) = login(
            &fixture,
            "other-browser-owner",
            &password,
            &replacement_cookie,
        )
        .await;
        assert_eq!(other_identity["account_id"], json!(other));
        assert_eq!(
            fixture
                .client
                .get(format!("{}/api/v1/auth/me", fixture.origin))
                .header("cookie", &replacement_cookie)
                .send()
                .await
                .unwrap()
                .status(),
            200
        );
        let (left, right) = tokio::join!(
            login(&fixture, "browser-owner", &password, &replacement_cookie),
            login(&fixture, "browser-owner", &password, &replacement_cookie)
        );
        assert_ne!(left.1["session_id"], right.1["session_id"]);
        let active: i64 =
            sqlx::query_scalar("SELECT count(*) FROM sessions WHERE account_id=$1 AND NOT revoked")
                .bind(account)
                .fetch_one(&fixture.state.db)
                .await
                .unwrap();
        assert_eq!(active, 2);
    })
    .catch_unwind()
    .await;
    fixture.finish(outcome).await;
}

#[tokio::test]
#[ignore = "Uses configured PostgreSQL/Redis and an isolated schema"]
async fn device_listing_excludes_unusable_sessions_and_tracks_real_activity() {
    let fixture = Fixture::new().await;
    let outcome = std::panic::AssertUnwindSafe(async {
        let owner = fixture.actor("device-owner", true, true).await;
        let foreign = fixture.actor("foreign-owner", true, true).await;
        for (device, revoked, expired) in [(false, true, false), (false, false, true), (true, false, true), (true, true, false)] {
            let (_, identity) = auth::new_session(&fixture.state, owner.account, owner.profile, "Inactive", device).await.unwrap();
            sqlx::query("UPDATE sessions SET revoked=$2,expires_at=CASE WHEN $3 THEN clock_timestamp()-interval '1 second' ELSE expires_at END WHERE id=$1")
                .bind(identity.session_id).bind(revoked).bind(expired).execute(&fixture.state.db).await.unwrap();
        }
        let invitation = fixture.invite(&owner).await;
        let challenge = response_json(fixture.claim(&invitation).await, 200).await;
        assert_eq!(fixture.approve(&owner, &challenge).await.status(), 200);
        let credentials = response_json(fixture.poll(&challenge).await, 200).await;
        let paired: Uuid = credentials["session_id"].as_str().unwrap().parse().unwrap();
        sqlx::query("UPDATE sessions SET access_expires_at=clock_timestamp()-interval '1 second' WHERE id=$1")
            .bind(paired).execute(&fixture.state.db).await.unwrap();
        sqlx::query("UPDATE sessions SET last_seen=clock_timestamp()-interval '1 hour' WHERE id=$1")
            .bind(owner.session).execute(&fixture.state.db).await.unwrap();
        let response = fixture.client.get(format!("{}/api/v1/devices", fixture.origin)).bearer_auth(&owner.token).header("user-agent", AGENT).send().await.unwrap();
        let devices = response_json(response, 200).await;
        assert_eq!(devices.as_array().unwrap().len(), 2);
        assert_eq!(devices[0]["id"], json!(owner.session));
        assert_eq!(devices[0]["user_agent"], AGENT);
        assert!(devices.as_array().unwrap().iter().any(|entry| entry["id"] == json!(paired)));
        let updated: bool = sqlx::query_scalar("SELECT last_seen>clock_timestamp()-interval '10 seconds' FROM sessions WHERE id=$1")
            .bind(owner.session).fetch_one(&fixture.state.db).await.unwrap();
        assert!(updated);
        sqlx::query("UPDATE device_refresh_credentials SET expires_at=clock_timestamp()-interval '1 second' WHERE session_id=$1")
            .bind(paired).execute(&fixture.state.db).await.unwrap();
        let devices = response_json(fixture.request(Method::GET, "/api/v1/devices", Some(&owner.token), Value::Null).await, 200).await;
        assert_eq!(devices.as_array().unwrap().len(), 1);
        fixture.request(Method::DELETE, &format!("/api/v1/devices/{}", foreign.session), Some(&owner.token), Value::Null).await;
        assert_eq!(fixture.request(Method::GET, "/api/v1/auth/me", Some(&foreign.token), Value::Null).await.status(), 200);
    }).catch_unwind().await;
    fixture.finish(outcome).await;
}
