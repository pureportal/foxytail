#[path = "artwork_entities/fixture.rs"]
#[allow(dead_code)]
mod fixture;

use fixture::Fixture;
use futures_util::FutureExt;
use media_server::jobs;
use reqwest::Method;
use serde_json::{Value, json};

async fn upload(fixture: &Fixture, token: &str, route: &str, bytes: Vec<u8>) -> reqwest::Response {
    reqwest::Client::new()
        .put(format!("{}{route}", fixture.origin))
        .bearer_auth(token)
        .header("Content-Type", "application/octet-stream")
        .body(bytes)
        .send()
        .await
        .unwrap()
}

async fn picture(fixture: &Fixture, name: &str, color: &str) -> Vec<u8> {
    let path = fixture.root.path().join(name);
    fixture.image(&path, color).await;
    tokio::fs::read(path).await.unwrap()
}

async fn verify(fixture: &Fixture) {
    let root = fixture.root.path().join("movies");
    tokio::fs::create_dir_all(&root).await.unwrap();
    fixture.video(&root.join("Feature.mp4")).await;
    fixture.image(&root.join("poster.jpg"), "teal").await;
    let library = fixture.library(&root, "movie").await;
    jobs::scan_library(&fixture.state, library).await.unwrap();
    let movie = fixture
        .api(Method::GET, "/api/v1/movies", Value::Null)
        .await["items"][0]
        .clone();
    let id = movie["id"].as_str().unwrap();
    let base = format!("/api/v1/artwork/movie/{id}");
    let selection = format!("{base}/selection");
    let original =
        fixture.api(Method::GET, &selection, Value::Null).await["artwork"]["fingerprint"].clone();

    let denied = upload(
        fixture,
        &fixture.viewer,
        &format!("{base}/images/poster/upload"),
        vec![1, 2, 3],
    )
    .await;
    assert_eq!(denied.status(), 403);
    let invalid = upload(
        fixture,
        &fixture.owner,
        &format!("{base}/images/poster/upload"),
        b"not an image".to_vec(),
    )
    .await;
    assert_eq!(invalid.status(), 400);

    let poster = upload(
        fixture,
        &fixture.owner,
        &format!("{base}/images/poster/upload"),
        picture(fixture, "custom.png", "orange").await,
    )
    .await;
    assert_eq!(poster.status(), 200);
    let poster: Value = poster.json().await.unwrap();
    assert_ne!(poster["fingerprint"], original);
    assert!(poster["backdrop_fingerprint"].is_null());
    assert_eq!(
        fixture.api(Method::GET, &selection, Value::Null).await["artwork"]["fingerprint"],
        poster["fingerprint"]
    );
    assert_eq!(
        fixture.api(Method::GET, &selection, Value::Null).await["mode"],
        "custom"
    );

    let backdrop = upload(
        fixture,
        &fixture.owner,
        &format!("{base}/images/backdrop/upload"),
        picture(fixture, "wide.png", "navy").await,
    )
    .await;
    assert_eq!(backdrop.status(), 200);
    let backdrop: Value = backdrop.json().await.unwrap();
    assert_eq!(backdrop["fingerprint"], poster["fingerprint"]);
    assert!(backdrop["backdrop_fingerprint"].is_string());
    assert_eq!(
        fixture.api(Method::GET, &selection, Value::Null).await["artwork"]["backdrop_fingerprint"],
        backdrop["backdrop_fingerprint"]
    );
    let backdrop_route = format!(
        "{base}?variant=backdrop&fingerprint={}",
        backdrop["backdrop_fingerprint"].as_str().unwrap()
    );
    let image = fixture
        .request(&fixture.owner, Method::GET, &backdrop_route, Value::Null)
        .await;
    assert_eq!(image.status(), 200);
    assert_eq!(image.headers()["content-type"], "image/jpeg");

    jobs::scan_library(&fixture.state, library).await.unwrap();
    assert_eq!(
        fixture.api(Method::GET, &selection, Value::Null).await["artwork"]["fingerprint"],
        poster["fingerprint"]
    );

    let removed = fixture
        .api(
            Method::DELETE,
            &format!("{base}/images/backdrop"),
            Value::Null,
        )
        .await;
    assert!(removed["backdrop_fingerprint"].is_null());
    assert_eq!(
        fixture
            .request(&fixture.owner, Method::GET, &backdrop_route, Value::Null)
            .await
            .status(),
        404
    );
    let poster_removal = fixture
        .request(
            &fixture.owner,
            Method::DELETE,
            &format!("{base}/images/poster"),
            Value::Null,
        )
        .await;
    assert_eq!(poster_removal.status(), 400);
    let unsupported = fixture
        .request(
            &fixture.owner,
            Method::GET,
            &format!(
                "{base}/images?integration_id={}&entity=movie&provider_id=1",
                uuid::Uuid::new_v4()
            ),
            Value::Null,
        )
        .await;
    assert_eq!(unsupported.status(), 404);

    fixture
        .api(Method::PUT, &selection, json!({"mode":"local"}))
        .await;
    jobs::scan_library(&fixture.state, library).await.unwrap();
    assert_eq!(
        fixture.api(Method::GET, &selection, Value::Null).await["artwork"]["fingerprint"],
        original
    );
    let blobs: i64 = sqlx::query_scalar("SELECT count(*) FROM artwork_blobs WHERE library_id=$1")
        .bind(library)
        .fetch_one(&fixture.state.db)
        .await
        .unwrap();
    assert_eq!(blobs, 1);
    let missing = fixture
        .request(
            &fixture.owner,
            Method::DELETE,
            &format!(
                "/api/v1/artwork/movie/{}/images/backdrop",
                uuid::Uuid::new_v4()
            ),
            Value::Null,
        )
        .await;
    assert_eq!(missing.status(), 404);
}

#[tokio::test]
#[ignore = "Uses configured PostgreSQL, Redis and FFmpeg with isolated library assets"]
async fn individual_artwork_images_can_be_uploaded_replaced_and_removed() {
    let fixture = Fixture::new().await;
    let result = std::panic::AssertUnwindSafe(verify(&fixture))
        .catch_unwind()
        .await;
    fixture.finish().await;
    if let Err(panic) = result {
        std::panic::resume_unwind(panic);
    }
}
