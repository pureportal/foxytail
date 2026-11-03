use reqwest::Client;
use serde_json::{Value, json};
use uuid::Uuid;

pub async fn pair(client: &Client, origin: &str, approver: &str, administration: bool) -> Value {
    let response = client
        .post(format!("{origin}/api/v1/auth/device/start"))
        .json(&json!({"device_name":"Background verification"}))
        .send()
        .await
        .unwrap();
    assert_eq!(response.status(), 200);
    let challenge: Value = response.json().await.unwrap();
    let approval = client
        .post(format!("{origin}/api/v1/auth/device/approve"))
        .bearer_auth(approver)
        .json(&json!({"user_code":challenge["user_code"],"administration":administration}))
        .send()
        .await
        .unwrap();
    assert_eq!(approval.status(), 200);
    let response = client
        .post(format!("{origin}/api/v1/auth/device/poll"))
        .json(&json!({"device_code":challenge["device_code"]}))
        .send()
        .await
        .unwrap();
    assert_eq!(response.status(), 200);
    let credential: Value = response.json().await.unwrap();
    assert_eq!(credential["status"], "approved");
    credential
}

pub async fn refresh(client: &Client, origin: &str, credential: &Value) -> Value {
    let response = client.post(format!("{origin}/api/v1/auth/device/refresh"))
        .json(&json!({"server_id":credential["server_id"],"refresh_token":credential["refresh_token"],"request_id":Uuid::new_v4()})).send().await.unwrap();
    assert_eq!(response.status(), 200);
    response.json().await.unwrap()
}
