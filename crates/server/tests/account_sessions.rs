#[path = "support/pairing.rs"]
mod fixture;

use fixture::{Fixture, browser, response_json};
use futures_util::FutureExt;
use media_server::auth;
use reqwest::Method;
use serde_json::{Value, json};
use uuid::Uuid;

const AGENT: &str =
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/142.0.0.0 Safari/537.36";

fn token_input() -> Value {
    json!({
        "name": "Scripts",
        "scopes": ["mcp:read"],
        "expiresAt": (chrono::Utc::now() + chrono::Duration::days(30)).to_rfc3339(),
    })
}

#[tokio::test]
#[ignore = "Uses configured PostgreSQL/Redis and an isolated schema"]
async fn account_sessions_carry_the_household_context_and_end_with_the_kit_session() {
    let fixture = Fixture::new().await;
    let outcome = std::panic::AssertUnwindSafe(async {
        let owner = fixture.actor("session-owner", true, true).await;
        let me = response_json(
            fixture
                .browser_request(Method::GET, "/api/v1/me", &owner, Value::Null)
                .await,
            200,
        )
        .await;
        assert_eq!(me["sessionId"], json!(owner.browser.session_id));
        assert_eq!(me["accountId"], json!(owner.account));
        assert_eq!(me["admin"], true);
        let again = response_json(
            fixture
                .browser_request(Method::GET, "/api/v1/me", &owner, Value::Null)
                .await,
            200,
        )
        .await;
        assert_eq!(again["sessionId"], me["sessionId"]);
        let forged = fixture
            .client
            .post(format!("{}/api/v1/access-tokens", fixture.origin))
            .header("cookie", &owner.browser.cookie)
            .json(&token_input())
            .send()
            .await
            .unwrap();
        assert_eq!(response_json(forged, 403).await["reason"], "csrf_rejected");
        let foreign = fixture
            .client
            .post(format!("{}/api/v1/access-tokens", fixture.origin))
            .header("origin", "https://attacker.example")
            .header("cookie", &owner.browser.cookie)
            .header("x-csrf-token", &owner.browser.csrf)
            .json(&token_input())
            .send()
            .await
            .unwrap();
        assert_eq!(foreign.status(), 403);
        let created = response_json(
            fixture
                .browser_request(Method::POST, "/api/v1/access-tokens", &owner, token_input())
                .await,
            201,
        )
        .await;
        assert_eq!(
            response_json(
                fixture
                    .request(
                        Method::GET,
                        "/api/v1/me",
                        created["token"].as_str(),
                        Value::Null
                    )
                    .await,
                200
            )
            .await["accountId"],
            json!(owner.account)
        );
        let bearer = fixture
            .request(
                Method::POST,
                "/api/v1/access-tokens",
                Some(&owner.token),
                token_input(),
            )
            .await;
        assert_eq!(
            response_json(bearer, 403).await["reason"],
            "account_session_required"
        );
        let stale = browser::sign_in_minutes_ago(&fixture.state, owner.account, 11).await;
        let stale_actor = fixture::Actor {
            browser: stale,
            ..owner.clone()
        };
        for (method, path, body) in [
            (Method::POST, "/api/v1/access-tokens", token_input()),
            (
                Method::PUT,
                "/api/v1/settings/protected-pin",
                json!({"pin":"2468"}),
            ),
        ] {
            let response = fixture
                .browser_request(method, path, &stale_actor, body)
                .await;
            assert_eq!(
                response_json(response, 403).await["reason"],
                "step_up_required"
            );
        }
        assert_eq!(
            fixture
                .browser_request(
                    Method::PUT,
                    "/api/v1/settings/protected-pin",
                    &owner,
                    json!({"pin":"2468"})
                )
                .await
                .status(),
            200
        );
        let signed_out = fixture
            .client
            .post(format!("{}/auth/sign-out", fixture.origin))
            .header("origin", &fixture.origin)
            .header("cookie", &owner.browser.cookie)
            .header("content-type", "application/json")
            .body("{}")
            .send()
            .await
            .unwrap();
        assert!(signed_out.status().is_success());
        assert_eq!(
            fixture
                .browser_request(Method::GET, "/api/v1/me", &owner, Value::Null)
                .await
                .status(),
            401
        );
        assert_eq!(
            fixture
                .browser_request(Method::GET, "/api/v1/me", &stale_actor, Value::Null)
                .await
                .status(),
            200
        );
        sqlx::query("DELETE FROM auth_sessions WHERE user_id=$1")
            .bind(owner.account)
            .execute(&fixture.state.db)
            .await
            .unwrap();
        let contexts: i64 = sqlx::query_scalar(
            "SELECT count(*) FROM sessions WHERE account_id=$1 AND auth_session IS NOT NULL",
        )
        .bind(owner.account)
        .fetch_one(&fixture.state.db)
        .await
        .unwrap();
        assert_eq!(contexts, 0);
        assert_eq!(
            fixture
                .request(
                    Method::GET,
                    "/api/v1/me",
                    created["token"].as_str(),
                    Value::Null
                )
                .await
                .status(),
            200
        );
    })
    .catch_unwind()
    .await;
    fixture.finish(outcome).await;
}

#[tokio::test]
#[ignore = "Uses configured PostgreSQL/Redis and an isolated schema"]
async fn device_listing_excludes_account_sessions_and_unusable_grants() {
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
        response_json(fixture.poll(&challenge).await, 200).await;
        let paired: Uuid = sqlx::query_scalar("SELECT session_id FROM pairing WHERE status='consumed'")
            .fetch_one(&fixture.state.db).await.unwrap();
        sqlx::query("UPDATE sessions SET access_expires_at=clock_timestamp()-interval '1 second' WHERE id=$1")
            .bind(paired).execute(&fixture.state.db).await.unwrap();
        sqlx::query("UPDATE sessions SET last_seen=clock_timestamp()-interval '1 hour' WHERE id=$1")
            .bind(owner.session).execute(&fixture.state.db).await.unwrap();
        let response = fixture.client.get(format!("{}/api/v1/devices", fixture.origin)).bearer_auth(&owner.token).header("user-agent", AGENT).send().await.unwrap();
        let devices = response_json(response, 200).await;
        assert_eq!(devices["items"].as_array().unwrap().len(), 2);
        assert_eq!(devices["items"][0]["id"], json!(owner.session));
        assert_eq!(devices["items"][0]["userAgent"], AGENT);
        assert!(devices["items"].as_array().unwrap().iter().any(|entry| entry["id"] == json!(paired)));
        assert!(!devices["items"].as_array().unwrap().iter().any(|entry| entry["id"] == json!(owner.browser.session_id)));
        let updated: bool = sqlx::query_scalar("SELECT last_seen>clock_timestamp()-interval '10 seconds' FROM sessions WHERE id=$1")
            .bind(owner.session).fetch_one(&fixture.state.db).await.unwrap();
        assert!(updated);
        sqlx::query("UPDATE sessions SET expires_at=clock_timestamp()-interval '1 second' WHERE id=$1")
            .bind(paired).execute(&fixture.state.db).await.unwrap();
        let devices = response_json(fixture.request(Method::GET, "/api/v1/devices", Some(&owner.token), Value::Null).await, 200).await;
        assert_eq!(devices["items"].as_array().unwrap().len(), 1);
        fixture.request(Method::DELETE, &format!("/api/v1/devices/{}", foreign.session), Some(&owner.token), Value::Null).await;
        assert_eq!(fixture.request(Method::GET, "/api/v1/me", Some(&foreign.token), Value::Null).await.status(), 200);
        fixture.request(Method::DELETE, &format!("/api/v1/devices/{}", owner.browser.session_id), Some(&owner.token), Value::Null).await;
        assert_eq!(fixture.browser_request(Method::GET, "/api/v1/me", &owner, Value::Null).await.status(), 200);
    }).catch_unwind().await;
    fixture.finish(outcome).await;
}
