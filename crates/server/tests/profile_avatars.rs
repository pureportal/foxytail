#[path = "artwork_entities/fixture.rs"]
#[allow(dead_code)]
mod fixture;

use fixture::Fixture;
use futures_util::FutureExt;
use reqwest::Method;
use serde_json::{Value, json};
use uuid::Uuid;

async fn upload(fixture: &Fixture, bytes: Vec<u8>) -> reqwest::Response {
    upload_to(fixture, &fixture.owner, "/api/v1/auth/me/avatar", bytes).await
}

async fn upload_to(
    fixture: &Fixture,
    token: &str,
    route: &str,
    bytes: Vec<u8>,
) -> reqwest::Response {
    reqwest::Client::new()
        .put(format!("{}{route}", fixture.origin))
        .bearer_auth(token)
        .header("Content-Type", "application/octet-stream")
        .body(bytes)
        .send()
        .await
        .unwrap()
}

async fn verify(fixture: &Fixture) {
    let empty = fixture
        .api(Method::GET, "/api/v1/auth/me/avatar", Value::Null)
        .await;
    assert!(empty["data_url"].is_null());

    assert_eq!(
        upload(fixture, b"not an image".to_vec()).await.status(),
        400
    );

    let path = fixture.root.path().join("portrait.png");
    fixture.image(&path, "orange").await;
    let saved = upload(fixture, tokio::fs::read(&path).await.unwrap()).await;
    assert_eq!(saved.status(), 200);
    let saved: Value = saved.json().await.unwrap();
    let data_url = saved["data_url"].as_str().unwrap();
    assert!(data_url.starts_with("data:image/jpeg;base64,"));
    assert!(!data_url.contains('\n'));
    assert_eq!(
        fixture
            .api(Method::GET, "/api/v1/auth/me/avatar", Value::Null)
            .await["data_url"],
        saved["data_url"]
    );

    let removed = fixture
        .api(Method::DELETE, "/api/v1/auth/me/avatar", Value::Null)
        .await;
    assert!(removed["data_url"].is_null());
    assert!(
        fixture
            .api(Method::GET, "/api/v1/auth/me/avatar", Value::Null)
            .await["data_url"]
            .is_null()
    );
}

async fn account(fixture: &Fixture, username: &str) -> Uuid {
    sqlx::query_scalar("SELECT id FROM accounts WHERE username=$1")
        .bind(username)
        .fetch_one(&fixture.state.db)
        .await
        .unwrap()
}

async fn listed(fixture: &Fixture, id: Uuid) -> Value {
    fixture
        .api(Method::GET, "/api/v1/accounts", Value::Null)
        .await
        .as_array()
        .unwrap()
        .iter()
        .find(|account| account["id"] == id.to_string())
        .unwrap()
        .clone()
}

async fn patch(fixture: &Fixture, id: Uuid, body: Value) -> reqwest::Response {
    fixture
        .request(
            &fixture.owner,
            Method::PATCH,
            &format!("/api/v1/accounts/{id}"),
            body,
        )
        .await
}

async fn verify_administration(fixture: &Fixture) {
    let owner = account(fixture, "entity-owner").await;
    let viewer = account(fixture, "entity-viewer").await;
    let path = fixture.root.path().join("viewer.png");
    fixture.image(&path, "teal").await;
    let bytes = tokio::fs::read(&path).await.unwrap();

    let route = format!("/api/v1/accounts/{viewer}/avatar");
    let saved = upload_to(fixture, &fixture.owner, &route, bytes.clone()).await;
    assert_eq!(saved.status(), 200);
    let saved: Value = saved.json().await.unwrap();
    assert!(
        saved["data_url"]
            .as_str()
            .unwrap()
            .starts_with("data:image/jpeg;base64,")
    );
    assert_eq!(listed(fixture, viewer).await["avatar"], saved["data_url"]);
    let forbidden = format!("/api/v1/accounts/{owner}/avatar");
    assert_eq!(
        upload_to(fixture, &fixture.viewer, &forbidden, bytes)
            .await
            .status(),
        403
    );
    let removed = fixture.api(Method::DELETE, &route, Value::Null).await;
    assert!(removed["data_url"].is_null());
    assert!(listed(fixture, viewer).await["avatar"].is_null());

    assert_eq!(
        patch(fixture, viewer, json!({"username":" entity-renamed "}))
            .await
            .status(),
        204
    );
    assert_eq!(listed(fixture, viewer).await["username"], "entity-renamed");
    let taken = patch(fixture, owner, json!({"username":"entity-renamed"})).await;
    assert_eq!(taken.status(), 409);
    assert_eq!(
        taken.json::<Value>().await.unwrap()["error"],
        "username_taken"
    );
    assert_eq!(
        patch(fixture, owner, json!({"username":"owner-renamed"}))
            .await
            .status(),
        204
    );
    assert_eq!(listed(fixture, owner).await["username"], "owner-renamed");
    assert_eq!(
        patch(fixture, viewer, json!({"username":"  "}))
            .await
            .status(),
        400
    );

    let child_admin = json!({"admin":true,"adult":false,"child":true,"birth_year":2016});
    assert_eq!(patch(fixture, viewer, child_admin).await.status(), 400);
}

async fn run(check: for<'a> fn(&'a Fixture) -> futures_util::future::BoxFuture<'a, ()>) {
    let fixture = Fixture::new().await;
    let result = std::panic::AssertUnwindSafe(check(&fixture))
        .catch_unwind()
        .await;
    fixture.finish().await;
    if let Err(panic) = result {
        std::panic::resume_unwind(panic);
    }
}

#[tokio::test]
#[ignore = "Uses configured PostgreSQL, Redis and FFmpeg with isolated library assets"]
async fn profile_avatars_can_be_uploaded_and_removed() {
    run(|fixture| verify(fixture).boxed()).await;
}

#[tokio::test]
#[ignore = "Uses configured PostgreSQL, Redis and FFmpeg with isolated library assets"]
async fn administrators_manage_other_accounts() {
    run(|fixture| verify_administration(fixture).boxed()).await;
}
