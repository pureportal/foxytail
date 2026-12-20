use super::fixture::{Actor, Fixture, response_json};
use futures_util::FutureExt;
use reqwest::{Method, Response};
use serde_json::{Value, json};
use std::collections::HashMap;

const ANDROID_CLIENT: &str = "foxytail-android";
const ANDROID_REDIRECT: &str = "net.foxytail.media:/oauth/callback";
const VERIFIER: &str = "dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk";
const CHALLENGE: &str = "E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM";

async fn decide(fixture: &Fixture, owner: &Actor, body: Value) -> Response {
    fixture
        .browser_request(
            Method::POST,
            "/api/v1/app-authorizations/decide",
            owner,
            body,
        )
        .await
}

fn decision(redirect_uri: &str, deny: bool) -> Value {
    json!({
        "clientId": ANDROID_CLIENT,
        "redirectUri": redirect_uri,
        "codeChallenge": CHALLENGE,
        "codeChallengeMethod": "S256",
        "state": "state-1",
        "deny": deny,
    })
}

fn callback(response: &Value) -> HashMap<String, String> {
    let uri: url::Url = response["redirectUri"].as_str().unwrap().parse().unwrap();
    assert_eq!(uri.scheme(), "net.foxytail.media");
    assert_eq!(uri.path(), "/oauth/callback");
    uri.query_pairs().into_owned().collect()
}

async fn token(fixture: &Fixture, form: &[(&str, &str)]) -> Response {
    fixture
        .client
        .post(format!("{}/oauth/token", fixture.origin))
        .form(form)
        .send()
        .await
        .unwrap()
}

#[tokio::test]
#[ignore = "Uses configured PostgreSQL/Redis and an isolated schema"]
async fn native_apps_redeem_a_pkce_bound_single_use_code_and_revoke_their_session() {
    let fixture = Fixture::new().await;
    let outcome = std::panic::AssertUnwindSafe(async {
        let owner = fixture.actor("code-owner", true, true).await;
        let issuer = fixture
            .state
            .config
            .public_url
            .as_ref()
            .unwrap()
            .origin()
            .ascii_serialization();
        let review = fixture
            .browser_request(
                Method::GET,
                &format!(
                    "/api/v1/app-authorizations/review?clientId={ANDROID_CLIENT}&redirectUri={}",
                    url::form_urlencoded::byte_serialize(ANDROID_REDIRECT.as_bytes())
                        .collect::<String>()
                ),
                &owner,
                Value::Null,
            )
            .await;
        assert!(
            !response_json(review, 200).await["clientName"]
                .as_str()
                .unwrap()
                .is_empty()
        );
        for (redirect_uri, client_id) in [
            ("https://attacker.example/callback", ANDROID_CLIENT),
            (ANDROID_REDIRECT, "foxytail-tv"),
        ] {
            let mut body = decision(redirect_uri, false);
            body["client_id"] = json!(client_id);
            assert_eq!(
                response_json(decide(&fixture, &owner, body).await, 400).await["error"],
                "invalid_authorization_request"
            );
        }
        assert!(
            fixture
                .request(
                    Method::POST,
                    "/api/v1/app-authorizations/decide",
                    Some(&owner.token),
                    decision(ANDROID_REDIRECT, false),
                )
                .await
                .status()
                .is_client_error()
        );

        let denied = callback(
            &response_json(
                decide(&fixture, &owner, decision(ANDROID_REDIRECT, true)).await,
                200,
            )
            .await,
        );
        assert_eq!(denied["error"], "access_denied");
        assert_eq!(denied["state"], "state-1");
        assert_eq!(denied["iss"], issuer);
        assert!(!denied.contains_key("code"));

        let approved = callback(
            &response_json(
                decide(&fixture, &owner, decision(ANDROID_REDIRECT, false)).await,
                200,
            )
            .await,
        );
        assert_eq!(approved["state"], "state-1");
        assert_eq!(approved["iss"], issuer);
        let code = approved["code"].as_str();
        let exchange = |verifier: &'static str, redirect: &'static str| {
            [
                ("grant_type", "authorization_code"),
                ("client_id", ANDROID_CLIENT),
                ("code", code),
                ("redirect_uri", redirect),
                ("code_verifier", verifier),
            ]
        };
        let wrong_verifier = "x".repeat(43);
        let mut mismatched = exchange(VERIFIER, ANDROID_REDIRECT);
        mismatched[4].1 = wrong_verifier.as_str();
        assert_eq!(
            response_json(token(&fixture, &mismatched).await, 400).await["error"],
            "invalid_grant"
        );

        let fresh = callback(
            &response_json(
                decide(&fixture, &owner, decision(ANDROID_REDIRECT, false)).await,
                200,
            )
            .await,
        );
        let mut exchange = exchange(VERIFIER, ANDROID_REDIRECT);
        exchange[2].1 = fresh["code"].as_str();
        let credential = response_json(token(&fixture, &exchange).await, 200).await;
        assert_eq!(credential["token_type"], "Bearer");
        assert_eq!(
            response_json(token(&fixture, &exchange).await, 400).await["error"],
            "invalid_grant"
        );

        let access = credential["access_token"].as_str().unwrap();
        let me = fixture
            .request(Method::GET, "/api/v1/me", Some(access), Value::Null)
            .await;
        assert_eq!(
            response_json(me, 200).await["accountId"],
            json!(owner.account)
        );

        let refresh = credential["refresh_token"].as_str().unwrap();
        assert_eq!(
            response_json(
                token(
                    &fixture,
                    &[
                        ("grant_type", "refresh_token"),
                        ("client_id", "foxytail-tv"),
                        ("refresh_token", refresh),
                    ],
                )
                .await,
                400,
            )
            .await["error"],
            "invalid_grant"
        );

        let revoke = |client_id: &'static str| {
            fixture
                .client
                .post(format!("{}/oauth/revoke", fixture.origin))
                .form(&[("token", access), ("client_id", client_id)])
                .send()
        };
        assert_eq!(revoke("foxytail-tv").await.unwrap().status(), 200);
        let still_signed_in = fixture
            .request(Method::GET, "/api/v1/me", Some(access), Value::Null)
            .await;
        assert_eq!(still_signed_in.status(), 200);
        assert_eq!(revoke(ANDROID_CLIENT).await.unwrap().status(), 200);
        let signed_out = fixture
            .request(Method::GET, "/api/v1/me", Some(access), Value::Null)
            .await;
        assert_eq!(signed_out.status(), 401);
    })
    .catch_unwind()
    .await;
    fixture.finish(outcome).await;
}
