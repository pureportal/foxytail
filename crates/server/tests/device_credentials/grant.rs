use super::{
    credentials_support::{self, DEVICE_CODE_GRANT, TV_CLIENT},
    fixture::{Fixture, response_json},
};
use futures_util::FutureExt;
use reqwest::{Method, Response};
use serde_json::{Value, json};

async fn authorize(fixture: &Fixture, form: &[(&str, &str)]) -> Response {
    fixture
        .client
        .post(format!("{}/oauth/device_authorization", fixture.origin))
        .form(form)
        .send()
        .await
        .unwrap()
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

async fn allow_poll(fixture: &Fixture) {
    sqlx::query("UPDATE pairing SET next_poll=clock_timestamp()")
        .execute(&fixture.state.db)
        .await
        .unwrap();
}

async fn error(response: Response, status: u16) -> String {
    response_json(response, status).await["error"]
        .as_str()
        .unwrap()
        .to_owned()
}

async fn reason(response: Response, status: u16) -> String {
    response_json(response, status).await["reason"]
        .as_str()
        .unwrap()
        .to_owned()
}

#[tokio::test]
#[ignore = "Uses configured PostgreSQL/Redis and an isolated schema"]
async fn device_grant_issues_playback_tokens_only_to_the_tv_app_after_account_approval() {
    let fixture = Fixture::new().await;
    let outcome = std::panic::AssertUnwindSafe(async {
        let owner = fixture.actor("grant-owner", true, true).await;
        assert_eq!(
            error(
                authorize(&fixture, &[("client_id", "foxytail-android")]).await,
                400
            )
            .await,
            "unauthorized_client"
        );
        assert_eq!(
            error(
                authorize(&fixture, &[("client_id", "foxytail-web")]).await,
                401
            )
            .await,
            "invalid_client"
        );
        assert_eq!(
            error(
                authorize(&fixture, &[("client_id", TV_CLIENT), ("scope", "admin")]).await,
                400
            )
            .await,
            "invalid_scope"
        );
        let started = response_json(
            authorize(
                &fixture,
                &[
                    ("client_id", TV_CLIENT),
                    ("scope", "playback"),
                    ("device_name", "Living room"),
                ],
            )
            .await,
            200,
        )
        .await;
        let user_code = started["user_code"].as_str().unwrap();
        assert_eq!(user_code.len(), 9);
        assert_eq!(&user_code[4..5], "-");
        assert!(
            user_code
                .chars()
                .filter(|character| *character != '-')
                .all(|character| "BCDFGHJKLMNPQRSTVWXZ".contains(character))
        );
        let expires_in = started["expires_in"].as_i64().unwrap();
        assert!((590..=600).contains(&expires_in));
        assert_eq!(started["interval"], 5);
        assert_eq!(
            started["verification_uri"],
            format!("{}/activate", fixture.origin)
        );
        assert_eq!(
            started["verification_uri_complete"],
            format!("{}/activate?code={user_code}", fixture.origin)
        );
        let device_code = started["device_code"].as_str().unwrap();
        let exchange = [
            ("grant_type", DEVICE_CODE_GRANT),
            ("client_id", TV_CLIENT),
            ("device_code", device_code),
        ];
        assert_eq!(
            error(token(&fixture, &exchange).await, 400).await,
            "authorization_pending"
        );
        assert_eq!(
            error(token(&fixture, &exchange).await, 400).await,
            "slow_down"
        );
        assert_eq!(
            error(
                token(
                    &fixture,
                    &[
                        ("grant_type", DEVICE_CODE_GRANT),
                        ("client_id", "foxytail-web"),
                        ("device_code", device_code)
                    ]
                )
                .await,
                401
            )
            .await,
            "invalid_client"
        );
        assert_eq!(
            error(
                token(
                    &fixture,
                    &[("grant_type", "password"), ("client_id", TV_CLIENT)]
                )
                .await,
                400
            )
            .await,
            "unsupported_grant_type"
        );
        let bearer = fixture
            .request(
                Method::POST,
                "/api/v1/device-pairings/approve",
                Some(&owner.token),
                json!({"userCode":user_code}),
            )
            .await;
        assert_eq!(reason(bearer, 403).await, "account_session_required");
        let review = response_json(
            fixture
                .browser_request(
                    Method::GET,
                    &format!(
                        "/api/v1/device-pairings/challenge?code={}",
                        user_code.to_lowercase()
                    ),
                    &owner,
                    Value::Null,
                )
                .await,
            200,
        )
        .await;
        assert_eq!(review["clientName"], "Foxytail TV");
        assert_eq!(review["deviceName"], "Living room");
        assert_eq!(
            fixture
                .browser_request(
                    Method::POST,
                    "/api/v1/device-pairings/approve",
                    &owner,
                    json!({"userCode":user_code.replace('-', "")})
                )
                .await
                .status(),
            200
        );
        allow_poll(&fixture).await;
        let issued = response_json(token(&fixture, &exchange).await, 200).await;
        assert_eq!(issued["token_type"], "Bearer");
        assert_eq!(issued["scope"], "playback");
        let identity = response_json(
            fixture
                .request(
                    Method::GET,
                    "/api/v1/me",
                    issued["access_token"].as_str(),
                    Value::Null,
                )
                .await,
            200,
        )
        .await;
        assert_eq!(identity["accountId"], json!(owner.account));
        assert_eq!(identity["admin"], false);
        let invitation = fixture
            .request(
                Method::POST,
                "/api/v1/device-invitations",
                issued["access_token"].as_str(),
                Value::Null,
            )
            .await;
        assert_eq!(invitation.status(), 403);
        allow_poll(&fixture).await;
        assert_eq!(
            error(token(&fixture, &exchange).await, 400).await,
            "invalid_grant"
        );
    })
    .catch_unwind()
    .await;
    fixture.finish(outcome).await;
}

#[tokio::test]
#[ignore = "Uses configured PostgreSQL/Redis and an isolated schema"]
async fn denied_expired_and_disabled_device_grants_issue_nothing() {
    let fixture = Fixture::new().await;
    let outcome = std::panic::AssertUnwindSafe(async {
        let owner = fixture.actor("grant-denier", true, true).await;
        for _ in 0..10 {
            let unknown = fixture.browser_request(Method::GET, "/api/v1/device-pairings/challenge?code=BCDF-GHJK", &owner, Value::Null).await;
            assert_eq!(reason(unknown, 404).await, "invalid_or_expired_code");
        }
        let limited = fixture.browser_request(Method::GET, "/api/v1/device-pairings/challenge?code=BCDF-GHJK", &owner, Value::Null).await;
        assert_eq!(limited.status(), 429);
        let denied = credentials_support::start(&fixture.client, &fixture.origin).await;
        assert_eq!(credentials_support::approve(&fixture.client, &fixture.origin, &owner.browser, json!({"userCode":denied["user_code"],"deny":true})).await.status(), 200);
        assert_eq!(error(credentials_support::exchange(&fixture.client, &fixture.origin, &denied).await, 400).await, "access_denied");
        let expired = credentials_support::start(&fixture.client, &fixture.origin).await;
        sqlx::query("UPDATE pairing SET expires_at=clock_timestamp()-interval '1 second' WHERE status='pending'")
            .execute(&fixture.state.db)
            .await
            .unwrap();
        assert_eq!(credentials_support::approve(&fixture.client, &fixture.origin, &owner.browser, json!({"userCode":expired["user_code"]})).await.status(), 404);
        assert_eq!(error(credentials_support::exchange(&fixture.client, &fixture.origin, &expired).await, 400).await, "expired_token");
        let pending = credentials_support::start(&fixture.client, &fixture.origin).await;
        let mut policy = response_json(fixture.request(Method::GET, "/api/v1/settings/pairing", Some(&owner.token), Value::Null).await, 200).await;
        policy["enabled"] = json!(false);
        assert_eq!(fixture.request(Method::PUT, "/api/v1/settings/pairing", Some(&owner.token), policy).await.status(), 200);
        assert_eq!(error(authorize(&fixture, &[("client_id", TV_CLIENT)]).await, 400).await, "unauthorized_client");
        assert_eq!(error(credentials_support::exchange(&fixture.client, &fixture.origin, &pending).await, 400).await, "access_denied");
        let sessions: i64 = sqlx::query_scalar("SELECT count(*) FROM sessions WHERE device")
            .fetch_one(&fixture.state.db)
            .await
            .unwrap();
        assert_eq!(sessions, 0);
    })
    .catch_unwind()
    .await;
    fixture.finish(outcome).await;
}
