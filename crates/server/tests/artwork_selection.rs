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

async fn subject(fixture: &Fixture) -> (Uuid, String, String) {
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
    let asset = format!("/api/v1/artwork/movie/{id}");
    (library, format!("{asset}/selection"), asset)
}

async fn integration(fixture: &Fixture) -> Uuid {
    fixture.api(Method::POST, "/api/v1/integrations", json!({"kind":"anilist","name":"AniList","base_url":"https://graphql.anilist.co","secret":""})).await["id"].as_str().unwrap().parse().unwrap()
}

async fn verify_local(fixture: &Fixture) {
    let (library, selection, asset) = subject(fixture).await;
    let initial = fixture.api(Method::GET, &selection, Value::Null).await;
    assert_eq!(initial["mode"], "local");
    let original = initial["artwork"]["fingerprint"].clone();
    assert!(original.is_string());
    for method in [Method::GET, Method::PUT] {
        let denied = fixture
            .request(&fixture.viewer, method, &selection, json!({"mode":"none"}))
            .await;
        assert_eq!(denied.status(), 403);
    }
    fixture
        .api(Method::PUT, &selection, json!({"mode":"none"}))
        .await;
    assert!(fixture.api(Method::GET, &selection, Value::Null).await["artwork"].is_null());
    jobs::scan_library(&fixture.state, library).await.unwrap();
    assert_eq!(
        fixture.api(Method::GET, &selection, Value::Null).await["mode"],
        "none"
    );
    assert!(fixture.api(Method::GET, &selection, Value::Null).await["artwork"].is_null());
    fixture
        .api(Method::PUT, &selection, json!({"mode":"local"}))
        .await;
    jobs::scan_library(&fixture.state, library).await.unwrap();
    assert_eq!(
        fixture.api(Method::GET, &selection, Value::Null).await["artwork"]["fingerprint"],
        original
    );
    let provider = integration(fixture).await;
    assert!(
        fixture.api(Method::GET, &selection, Value::Null).await["providers"]
            .as_array()
            .unwrap()
            .is_empty()
    );
    let mismatch = fixture.request(&fixture.owner, Method::PUT, &selection, json!({"mode":"provider","integration_id":provider,"reference":{"entity":"media","id":"1","locale":"en"}})).await;
    assert_eq!(mismatch.status(), 400);
    assert_eq!(
        fixture.api(Method::GET, &selection, Value::Null).await["artwork"]["fingerprint"],
        original
    );
    sqlx::query("UPDATE artwork_links SET credit=$2 WHERE target_kind='movie' AND target_id=$1")
        .bind(initial["artwork"]["id"].as_str().unwrap().parse::<Uuid>().unwrap())
        .bind(json!({"provider":"anilist","attribution":"AniList","source_url":"https://anilist.co/anime/1","terms_url":"https://docs.anilist.co/guide/terms-of-use"}))
        .execute(&fixture.state.db).await.unwrap();
    sqlx::query("UPDATE artwork_selections SET mode='provider',integration_id=$2,reference=$3 WHERE library_id=$1").bind(library).bind(provider).bind(json!({"entity":"media","id":"1","locale":"en"})).execute(&fixture.state.db).await.unwrap();
    sqlx::query("UPDATE libraries SET protected=true WHERE id=$1")
        .bind(library)
        .execute(&fixture.state.db)
        .await
        .unwrap();
    let mode: String =
        sqlx::query_scalar("SELECT mode FROM artwork_selections WHERE library_id=$1")
            .bind(library)
            .fetch_one(&fixture.state.db)
            .await
            .unwrap();
    assert_eq!(mode, "local");
    let remote: i64 = sqlx::query_scalar(
        "SELECT count(*) FROM artwork_links WHERE library_id=$1 AND credit IS NOT NULL",
    )
    .bind(library)
    .fetch_one(&fixture.state.db)
    .await
    .unwrap();
    assert_eq!(remote, 0);
    assert_eq!(
        fixture
            .request(
                &fixture.owner,
                Method::GET,
                &format!("{asset}?fingerprint={}", original.as_str().unwrap()),
                Value::Null
            )
            .await
            .status(),
        404
    );
    assert!(sqlx::query_scalar::<_,bool>("SELECT used_bytes=(SELECT coalesce(sum(bytes),0)::bigint FROM artwork_blobs) FROM artwork_storage WHERE id").fetch_one(&fixture.state.db).await.unwrap());
}

async fn anime_subject(fixture: &Fixture) -> (Uuid, String, String) {
    let root = fixture.root.path().join("anime");
    let season = root.join("Cowboy Bebop").join("Season 01");
    tokio::fs::create_dir_all(&season).await.unwrap();
    fixture.video(&season.join("Cowboy Bebop S01E01.mp4")).await;
    tokio::fs::write(
        root.join("Cowboy Bebop").join("tvshow.nfo"),
        "<tvshow><title>Cowboy Bebop</title><uniqueid type='anilist' entity='anime'>1</uniqueid></tvshow>",
    )
    .await
    .unwrap();
    tokio::fs::write(season.join("Cowboy Bebop S01E01.nfo"), "<episodedetails><title>Asteroid Blues</title><season>1</season><episode>1</episode></episodedetails>").await.unwrap();
    fixture
        .image(&root.join("Cowboy Bebop").join("poster.jpg"), "teal")
        .await;
    let library = fixture.library(&root, "anime").await;
    jobs::scan_library(&fixture.state, library).await.unwrap();
    let series = fixture
        .api(Method::GET, "/api/v1/television/series", Value::Null)
        .await["items"][0]
        .clone();
    let id = series["id"].as_str().unwrap();
    let asset = format!("/api/v1/artwork/series/{id}");
    let route = format!("{asset}/selection");
    (library, route, asset)
}

async fn operation(fixture: &Fixture, id: Uuid) -> Value {
    tokio::time::timeout(std::time::Duration::from_secs(150), async {
        loop {
            let current: Value = sqlx::query_scalar("SELECT jsonb_build_object('id',id,'state',state,'result',result,'error_code',error_code) FROM provider_operations WHERE id=$1").bind(id).fetch_one(&fixture.state.db).await.unwrap();
            if matches!(current["state"].as_str(), Some("ready" | "failed" | "cancelled")) { break current; }
            if !job_dispatch::run_next(&fixture.state).await.unwrap() { tokio::time::sleep(std::time::Duration::from_millis(200)).await; }
        }
    }).await.unwrap()
}

async fn verify_scope(fixture: &Fixture) {
    let (library, route, _) = anime_subject(fixture).await;
    let provider = integration(fixture).await;
    let choices = fixture.api(Method::GET, &route, Value::Null).await;
    assert!(
        choices["providers"]
            .as_array()
            .unwrap()
            .iter()
            .any(|choice| choice["integration_id"] == provider.to_string()
                && choice["references"]
                    .as_array()
                    .unwrap()
                    .iter()
                    .any(|reference| reference["entity"] == "media" && reference["id"] == "1"))
    );
    let input = json!({"mode":"provider","integration_id":provider,"reference":{"entity":"media","id":"1","locale":"en"}});
    let original =
        fixture.api(Method::GET, &route, Value::Null).await["artwork"]["fingerprint"].clone();
    let start = || async {
        fixture.api(Method::PUT, &route, input.clone()).await["operation_id"]
            .as_str()
            .unwrap()
            .parse::<Uuid>()
            .unwrap()
    };
    let cancelled = start().await;
    assert_eq!(
        fixture.api(Method::GET, &route, Value::Null).await["pending"]["id"],
        cancelled.to_string()
    );
    assert_eq!(
        fixture
            .request(
                &fixture.viewer,
                Method::GET,
                &format!("/api/v1/provider-operations/{cancelled}"),
                Value::Null
            )
            .await
            .status(),
        404
    );
    assert_eq!(
        fixture
            .request(
                &fixture.owner,
                Method::DELETE,
                &format!("/api/v1/provider-operations/{cancelled}"),
                Value::Null
            )
            .await
            .status(),
        204
    );
    assert_eq!(operation(fixture, cancelled).await["state"], "cancelled");
    let stale = start().await;
    sqlx::query("UPDATE artwork_selections SET generation=$2 WHERE library_id=$1")
        .bind(library)
        .bind(Uuid::new_v4())
        .execute(&fixture.state.db)
        .await
        .unwrap();
    let result = operation(fixture, stale).await;
    assert_eq!(result["state"], "failed");
    assert_eq!(result["error_code"], "artwork_selection_changed");
    assert_eq!(
        fixture.api(Method::GET, &route, Value::Null).await["artwork"]["fingerprint"],
        original
    );
    let replaced = start().await;
    fixture
        .api(Method::PUT, &route, json!({"mode":"none"}))
        .await;
    assert_eq!(operation(fixture, replaced).await["state"], "cancelled");
    fixture
        .api(Method::PUT, &route, json!({"mode":"local"}))
        .await;
    jobs::scan_library(&fixture.state, library).await.unwrap();
    let protected = start().await;
    sqlx::query("UPDATE libraries SET protected=true WHERE id=$1")
        .bind(library)
        .execute(&fixture.state.db)
        .await
        .unwrap();
    assert_eq!(
        fixture
            .request(
                &fixture.owner,
                Method::GET,
                &format!("/api/v1/provider-operations/{protected}"),
                Value::Null
            )
            .await
            .status(),
        404
    );
    let listed = fixture.api(Method::GET, "/api/v1/jobs", Value::Null).await;
    assert!(!listed.to_string().contains(&protected.to_string()));
    let result = operation(fixture, protected).await;
    assert_eq!(result["state"], "failed");
    assert!(result["result"].is_null());
}

async fn verify_live(fixture: &Fixture) {
    let (library, route, asset) = anime_subject(fixture).await;
    let original =
        fixture.api(Method::GET, &route, Value::Null).await["artwork"]["fingerprint"].clone();
    let provider = integration(fixture).await;
    let started = fixture.api(Method::PUT, &route, json!({"mode":"provider","integration_id":provider,"reference":{"entity":"media","id":"1","locale":"en"}})).await;
    let id = started["operation_id"].as_str().unwrap().parse().unwrap();
    assert_eq!(
        fixture.api(Method::GET, &route, Value::Null).await["artwork"]["fingerprint"],
        original
    );
    let result = operation(fixture, id).await;
    assert_eq!(result["state"], "ready", "{result}");
    assert_eq!(result["result"]["type"], "artwork_updated");
    let selected = fixture.api(Method::GET, &route, Value::Null).await;
    assert_eq!(selected["mode"], "provider");
    let fingerprint = selected["artwork"]["fingerprint"].clone();
    assert_ne!(fingerprint, original);
    let credit: Value = sqlx::query_scalar(
        "SELECT credit FROM artwork_links WHERE target_kind='series' AND target_id=$1",
    )
    .bind(
        selected["artwork"]["id"]
            .as_str()
            .unwrap()
            .parse::<Uuid>()
            .unwrap(),
    )
    .fetch_one(&fixture.state.db)
    .await
    .unwrap();
    assert_eq!(credit["provider"], "anilist");
    let image = fixture
        .request(
            &fixture.owner,
            Method::GET,
            &format!("{asset}?fingerprint={}", fingerprint.as_str().unwrap()),
            Value::Null,
        )
        .await;
    assert_eq!(image.status(), 200);
    assert_eq!(image.headers()["content-type"], "image/jpeg");
    assert!(image.bytes().await.unwrap().starts_with(&[0xff, 0xd8]));
    jobs::scan_library(&fixture.state, library).await.unwrap();
    assert_eq!(
        fixture.api(Method::GET, &route, Value::Null).await["artwork"]["fingerprint"],
        fingerprint
    );
    fixture
        .api(Method::PUT, &route, json!({"mode":"none"}))
        .await;
    assert!(fixture.api(Method::GET, &route, Value::Null).await["artwork"].is_null());
}

#[tokio::test]
#[ignore = "Uses configured PostgreSQL, Redis and FFmpeg with queued provider operations"]
async fn artwork_operations_keep_session_ownership_and_reject_cancelled_stale_or_protected_choices()
{
    let fixture = Fixture::new().await;
    let result = std::panic::AssertUnwindSafe(verify_scope(&fixture))
        .catch_unwind()
        .await;
    fixture.finish().await;
    if let Err(panic) = result {
        std::panic::resume_unwind(panic);
    }
}

#[tokio::test]
#[ignore = "Uses configured PostgreSQL, Redis and FFmpeg with isolated library assets"]
async fn artwork_preferences_survive_scans_and_remove_provider_assets_on_protection() {
    let fixture = Fixture::new().await;
    let result = std::panic::AssertUnwindSafe(verify_local(&fixture))
        .catch_unwind()
        .await;
    fixture.finish().await;
    if let Err(panic) = result {
        std::panic::resume_unwind(panic);
    }
}

#[tokio::test]
#[ignore = "Uses configured services, FFmpeg, and the public AniList API/CDN"]
async fn public_anilist_artwork_is_queued_normalized_credited_and_preserved_by_scanning() {
    let fixture = Fixture::new().await;
    let result = std::panic::AssertUnwindSafe(verify_live(&fixture))
        .catch_unwind()
        .await;
    fixture.finish().await;
    if let Err(panic) = result {
        std::panic::resume_unwind(panic);
    }
}
