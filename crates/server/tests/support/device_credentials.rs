#![allow(dead_code)]
use super::browser::Browser;
use reqwest::{Client, Response};
use serde_json::{Value, json};
use uuid::Uuid;

pub const TV_CLIENT: &str = "foxytail-tv";
pub const ANDROID_CLIENT: &str = "foxytail-android";
const ANDROID_REDIRECT: &str = "net.foxytail.media:/oauth/callback";
const VERIFIER: &str = "dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk";
const CHALLENGE: &str = "E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM";
pub const DEVICE_CODE_GRANT: &str = "urn:ietf:params:oauth:grant-type:device_code";

pub async fn start(client: &Client, origin: &str) -> Value {
    let response = client
        .post(format!("{origin}/oauth/device_authorization"))
        .form(&[
            ("client_id", TV_CLIENT),
            ("device_name", "Background verification"),
        ])
        .send()
        .await
        .unwrap();
    assert_eq!(response.status(), 200);
    response.json().await.unwrap()
}

pub async fn approve(client: &Client, origin: &str, approver: &Browser, body: Value) -> Response {
    approver
        .sign(client.post(format!("{origin}/api/v1/device-pairings/approve")))
        .json(&body)
        .send()
        .await
        .unwrap()
}

pub async fn exchange(client: &Client, origin: &str, authorization: &Value) -> Response {
    client
        .post(format!("{origin}/oauth/token"))
        .form(&[
            ("grant_type", DEVICE_CODE_GRANT),
            ("client_id", TV_CLIENT),
            (
                "device_code",
                authorization["device_code"].as_str().unwrap(),
            ),
        ])
        .send()
        .await
        .unwrap()
}

pub async fn pair(client: &Client, origin: &str, approver: &Browser) -> Value {
    let authorization = start(client, origin).await;
    let approval = approve(
        client,
        origin,
        approver,
        json!({"userCode":authorization["user_code"]}),
    )
    .await;
    assert_eq!(approval.status(), 200);
    let response = exchange(client, origin, &authorization).await;
    assert_eq!(response.status(), 200);
    response.json().await.unwrap()
}

pub async fn sign_in_android(client: &Client, origin: &str, owner: &Browser) -> Value {
    let decision = owner
        .sign(client.post(format!("{origin}/api/v1/app-authorizations/decide")))
        .json(&json!({
            "clientId": ANDROID_CLIENT,
            "redirectUri": ANDROID_REDIRECT,
            "codeChallenge": CHALLENGE,
            "codeChallengeMethod": "S256",
            "state": "android",
            "deny": false,
        }))
        .send()
        .await
        .unwrap();
    assert_eq!(decision.status(), 200);
    let callback: url::Url = decision.json::<Value>().await.unwrap()["redirectUri"]
        .as_str()
        .unwrap()
        .parse()
        .unwrap();
    let (_, code) = callback
        .query_pairs()
        .find(|(key, _)| key == "code")
        .unwrap();
    let response = client
        .post(format!("{origin}/oauth/token"))
        .form(&[
            ("grant_type", "authorization_code"),
            ("client_id", ANDROID_CLIENT),
            ("code", &code),
            ("redirect_uri", ANDROID_REDIRECT),
            ("code_verifier", VERIFIER),
        ])
        .send()
        .await
        .unwrap();
    assert_eq!(response.status(), 200);
    response.json().await.unwrap()
}

pub async fn refresh_with(
    client: &Client,
    origin: &str,
    client_id: &str,
    credential: &Value,
    request: Uuid,
) -> Response {
    client
        .post(format!("{origin}/oauth/token"))
        .form(&[
            ("grant_type", "refresh_token"),
            ("client_id", client_id),
            (
                "refresh_token",
                credential["refresh_token"].as_str().unwrap(),
            ),
            ("request_id", &request.to_string()),
        ])
        .send()
        .await
        .unwrap()
}

pub async fn refresh(client: &Client, origin: &str, client_id: &str, credential: &Value) -> Value {
    let response = refresh_with(client, origin, client_id, credential, Uuid::new_v4()).await;
    assert_eq!(response.status(), 200);
    response.json().await.unwrap()
}
