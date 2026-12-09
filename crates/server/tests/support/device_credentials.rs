#![allow(dead_code)]
use super::browser::Browser;
use reqwest::{Client, Response};
use serde_json::{Value, json};
use uuid::Uuid;

pub const TV_CLIENT: &str = "foxytail-tv";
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
        .sign(client.post(format!("{origin}/api/v1/auth/device/approve")))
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
        json!({"user_code":authorization["user_code"]}),
    )
    .await;
    assert_eq!(approval.status(), 200);
    let response = exchange(client, origin, &authorization).await;
    assert_eq!(response.status(), 200);
    response.json().await.unwrap()
}

pub async fn refresh_with(
    client: &Client,
    origin: &str,
    credential: &Value,
    request: Uuid,
) -> Response {
    client
        .post(format!("{origin}/oauth/token"))
        .form(&[
            ("grant_type", "refresh_token"),
            ("client_id", TV_CLIENT),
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

pub async fn refresh(client: &Client, origin: &str, credential: &Value) -> Value {
    let response = refresh_with(client, origin, credential, Uuid::new_v4()).await;
    assert_eq!(response.status(), 200);
    response.json().await.unwrap()
}
