#[path = "support/job_dispatch.rs"]
mod job_dispatch;

#[path = "artwork_entities/fixture.rs"]
#[allow(dead_code)]
mod fixture;

use fixture::Fixture;
use futures_util::FutureExt;
use reqwest::Method;
use serde_json::{Value, json};

async fn verify_connection_test(fixture: &Fixture) {
    let integration = fixture
        .api(
            Method::POST,
            "/api/v1/integrations",
            json!({"kind":"openlibrary","name":"Open Library","base_url":"https://openlibrary.org","secret":"","options":{}}),
        )
        .await["id"]
        .as_str()
        .unwrap()
        .to_owned();
    let started = fixture
        .request(
            &fixture.owner,
            Method::POST,
            &format!("/api/v1/integrations/{integration}/test"),
            Value::Null,
        )
        .await;
    assert_eq!(started.status(), 202);
    let operation = started.json::<Value>().await.unwrap()["id"]
        .as_str()
        .unwrap()
        .to_owned();
    let result = tokio::time::timeout(std::time::Duration::from_secs(60), async {
        loop {
            let result = fixture
                .api(
                    Method::GET,
                    &format!("/api/v1/provider-operations/{operation}"),
                    Value::Null,
                )
                .await;
            if matches!(
                result["state"].as_str(),
                Some("ready" | "failed" | "cancelled")
            ) {
                break result;
            }
            if !job_dispatch::run_next(&fixture.state).await.unwrap() {
                tokio::time::sleep(std::time::Duration::from_millis(200)).await;
            }
        }
    })
    .await
    .unwrap();
    assert_eq!(result["state"], "ready", "{result}");
    assert_eq!(
        result["result"],
        json!({"type":"diagnostic","diagnostic":{"provider":"openlibrary"}})
    );
}

#[tokio::test]
#[ignore = "Uses configured services and the public Open Library API"]
async fn open_library_connection_test_reports_the_openlibrary_provider() {
    let fixture = Fixture::new().await;
    let result = std::panic::AssertUnwindSafe(verify_connection_test(&fixture))
        .catch_unwind()
        .await;
    fixture.finish().await;
    if let Err(panic) = result {
        std::panic::resume_unwind(panic);
    }
}
