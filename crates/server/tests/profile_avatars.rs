#[path = "artwork_entities/fixture.rs"]
#[allow(dead_code)]
mod fixture;

use fixture::Fixture;
use futures_util::FutureExt;
use reqwest::Method;
use serde_json::Value;

async fn upload(fixture: &Fixture, bytes: Vec<u8>) -> reqwest::Response {
    reqwest::Client::new()
        .put(format!("{}/api/v1/auth/me/avatar", fixture.origin))
        .bearer_auth(&fixture.owner)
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

#[tokio::test]
#[ignore = "Uses configured PostgreSQL, Redis and FFmpeg with isolated library assets"]
async fn profile_avatars_can_be_uploaded_and_removed() {
    let fixture = Fixture::new().await;
    let result = std::panic::AssertUnwindSafe(verify(&fixture))
        .catch_unwind()
        .await;
    fixture.finish().await;
    if let Err(panic) = result {
        std::panic::resume_unwind(panic);
    }
}
