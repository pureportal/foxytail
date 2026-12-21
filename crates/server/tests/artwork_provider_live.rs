#[path = "support/job_dispatch.rs"]
mod job_dispatch;

#[path = "artwork_entities/fixture.rs"]
#[allow(dead_code)]
mod fixture;

use fixture::Fixture;
use futures_util::FutureExt;
use media_server::jobs;
use reqwest::Method;
use serde_json::{Value, json};
use uuid::Uuid;

async fn verify_cover_art(fixture: &Fixture) {
    let root = fixture.root.path().join("music");
    tokio::fs::create_dir_all(&root).await.unwrap();
    fixture
        .audio(&root.join("Opening.flac"), "First Light", None)
        .await;
    fixture.image(&root.join("cover.jpg"), "orange").await;
    let library = fixture.library(&root, "music").await;
    jobs::scan_library(&fixture.state, library).await.unwrap();
    let release = fixture
        .api(Method::GET, "/api/v1/albums", Value::Null)
        .await["items"][0]
        .clone();
    let id = release["id"].as_str().unwrap();
    let asset = format!("/api/v1/artwork/release/{id}");
    let route = format!("{asset}/selection");
    let provider=fixture.api(Method::POST,"/api/v1/integrations",json!({"kind":"musicbrainz","name":"Cover art qualification","baseUrl":"https://musicbrainz.org","secret":"","options":{"contact":"https://example.invalid/foxytail-integration-tests"}})).await["id"].as_str().unwrap().to_owned();
    let started=fixture.api(Method::PUT,&route,json!({"mode":"provider","integrationId":provider,"reference":{"entity":"release","id":"76df3287-6cda-33eb-8e9a-044b5e15ffdd","locale":"en"}})).await;
    let operation = started["operationId"]
        .as_str()
        .unwrap()
        .parse::<Uuid>()
        .unwrap();
    let result = tokio::time::timeout(std::time::Duration::from_secs(150), async {
        loop {
            let result = fixture
                .api(
                    Method::GET,
                    &format!("/api/v1/jobs/{operation}"),
                    Value::Null,
                )
                .await;
            if matches!(
                result["status"].as_str(),
                Some("completed" | "failed" | "cancelled")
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
    assert_eq!(result["status"], "completed", "{result}");
    let image = fixture.api(Method::GET, &route, Value::Null).await["artwork"].clone();
    let asset = format!(
        "{asset}?fingerprint={}",
        image["fingerprint"].as_str().unwrap()
    );
    let cache = fixture
        .root
        .path()
        .join("artwork")
        .join(fixture.state.server_id.to_string())
        .join(library.to_string())
        .join(format!("{}.jpg", image["fingerprint"].as_str().unwrap()));
    tokio::fs::write(&cache, b"corrupt").await.unwrap();
    assert_eq!(
        fixture
            .request(&fixture.owner, Method::GET, &asset, Value::Null)
            .await
            .status(),
        503
    );
    tokio::time::timeout(std::time::Duration::from_secs(90), async {
        loop {
            assert!(job_dispatch::run_next(&fixture.state).await.unwrap());
            let response = fixture
                .request(&fixture.owner, Method::GET, &asset, Value::Null)
                .await;
            if response.status() == 200 {
                assert_eq!(response.headers()["content-type"], "image/jpeg");
                break;
            }
            assert_eq!(response.status(), 503);
        }
    })
    .await
    .unwrap();
    assert_eq!(
        fixture
            .request(
                &fixture.owner,
                Method::PUT,
                &format!("/api/v1/integrations/{provider}/enabled"),
                json!({"enabled":false})
            )
            .await
            .status(),
        200
    );
    let credits = fixture
        .api(
            Method::GET,
            "/api/v1/metadata-providers/credits",
            Value::Null,
        )
        .await;
    assert!(
        credits
            .as_array()
            .unwrap()
            .iter()
            .any(|credit| credit["provider"] == "coverartarchive")
    );
    assert_eq!(
        fixture.api(Method::GET, &route, Value::Null).await["artwork"]["fingerprint"],
        image["fingerprint"]
    );
    assert_eq!(
        fixture
            .request(
                &fixture.owner,
                Method::PUT,
                &format!("/api/v1/integrations/{provider}/enabled"),
                json!({"enabled":true})
            )
            .await
            .status(),
        200
    );
    let key = format!("foxytail:{}:artwork_writer", fixture.state.config.schema);
    let mut writer = fixture.state.db.acquire().await.unwrap().detach();
    sqlx::query("SELECT pg_advisory_lock(hashtextextended($1,0))")
        .bind(&key)
        .execute(&mut writer)
        .await
        .unwrap();
    tokio::fs::write(&cache, b"corrupt").await.unwrap();
    assert_eq!(
        fixture
            .request(&fixture.owner, Method::GET, &asset, Value::Null)
            .await
            .status(),
        503
    );
    let state = fixture.state.clone();
    let mut worker = tokio::spawn(async move { job_dispatch::run_next(&state).await });
    tokio::time::timeout(std::time::Duration::from_secs(45),async {
        loop {
            let waiting:bool=sqlx::query_scalar("SELECT EXISTS(SELECT 1 FROM pg_locks WHERE locktype='advisory' AND NOT granted AND classid=((hashtextextended($1,0)>>32)&4294967295)::oid AND objid=(hashtextextended($1,0)&4294967295)::oid)").bind(&key).fetch_one(&fixture.state.db).await.unwrap();
            if waiting {break;}
            assert!(!worker.is_finished(),"Repair finished before the writer barrier");
            tokio::time::sleep(std::time::Duration::from_millis(100)).await;
        }
    }).await.unwrap();
    sqlx::query("UPDATE libraries SET protected=true WHERE id=$1")
        .bind(library)
        .execute(&fixture.state.db)
        .await
        .unwrap();
    let stopped = tokio::time::timeout(std::time::Duration::from_secs(5), &mut worker).await;
    sqlx::query("SELECT pg_advisory_unlock(hashtextextended($1,0))")
        .bind(&key)
        .execute(&mut writer)
        .await
        .unwrap();
    if stopped.is_err() {
        worker.abort();
    }
    assert!(stopped.unwrap().unwrap().unwrap());
    assert_eq!(
        fixture
            .request(&fixture.owner, Method::GET, &asset, Value::Null)
            .await
            .status(),
        404
    );
    assert_eq!(
        sqlx::query_scalar::<_, i64>(
            "SELECT count(*) FROM artwork_links WHERE library_id=$1 AND credit IS NOT NULL"
        )
        .bind(library)
        .fetch_one(&fixture.state.db)
        .await
        .unwrap(),
        0
    );
}

#[tokio::test]
#[ignore = "Uses configured services, FFmpeg and public Cover Art Archive redirects"]
async fn public_cover_art_archive_images_follow_https_redirects_and_repair_the_selected_cover() {
    let fixture = Fixture::new().await;
    let result = std::panic::AssertUnwindSafe(verify_cover_art(&fixture))
        .catch_unwind()
        .await;
    fixture.finish().await;
    if let Err(panic) = result {
        std::panic::resume_unwind(panic);
    }
}
