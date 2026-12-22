#[path = "support/server.rs"]
mod server;
#[path = "support/playback_cache.rs"]
#[allow(dead_code)]
mod support;
use media_server::{
    auth::{self, AccountInput},
    jobs,
};
use reqwest::{Method, header};
use serde_json::{Value, json};
use support::{remux, run_case};
use uuid::Uuid;

fn original() -> Value {
    json!({"capabilities":{"containers":["mkv"],"videoCodecs":["h264"],"audioCodecs":["aac"]}})
}

async fn prepare(fixture: &support::Fixture, body: Value, token: &str) -> Value {
    let mut body = body;
    body["itemId"] = json!(fixture.item);
    let response = fixture
        .call(Method::POST, "/api/v1/offline-downloads", body, token)
        .await;
    assert_eq!(response.status(), 201, "{}", response.text().await.unwrap());
    response.json().await.unwrap()
}

async fn sync(fixture: &support::Fixture, body: Value, token: &str) -> Value {
    let response = fixture
        .call(Method::POST, "/api/v1/offline-downloads/sync", body, token)
        .await;
    assert_eq!(response.status(), 200, "{}", response.text().await.unwrap());
    response.json().await.unwrap()
}

async fn status(fixture: &support::Fixture, url: &str) -> u16 {
    fixture
        .client
        .get(url)
        .send()
        .await
        .unwrap()
        .status()
        .as_u16()
}

#[tokio::test]
#[ignore = "Uses configured PostgreSQL, Redis and real FFmpeg in isolated storage"]
async fn original_copies_resume_rotate_tickets_and_follow_access() {
    run_case(|fixture| async move {
        let size = tokio::fs::metadata(&fixture.movie).await.unwrap().len() as i64;
        let first = prepare(&fixture, original(), &fixture.token).await;
        assert_eq!(first["delivery"], "original");
        assert_eq!(first["state"], "ready");
        assert_eq!(first["size"], size);
        assert_eq!(first["metadata"]["kind"], "movie");
        assert!(first["metadata"]["duration"].as_f64().unwrap() > 2.);
        let url = first["mediaUrl"].as_str().unwrap();
        let whole = fixture.client.get(url).send().await.unwrap();
        assert_eq!(whole.status(), 200);
        assert_eq!(whole.bytes().await.unwrap().len() as i64, size);
        let tail = fixture
            .client
            .get(url)
            .header(header::RANGE, format!("bytes={}-", size - 100))
            .send()
            .await
            .unwrap();
        assert_eq!(tail.status(), 206);
        assert_eq!(tail.bytes().await.unwrap().len(), 100);

        let renewed = prepare(&fixture, original(), &fixture.token).await;
        assert_eq!(renewed["id"], first["id"]);
        assert_eq!(status(&fixture, url).await, 404);
        let url = renewed["mediaUrl"].as_str().unwrap().to_owned();
        assert_eq!(status(&fixture, &url).await, 200);

        let copy = json!({"itemId":fixture.item,"fileId":renewed["fileId"],"sourceFingerprint":renewed["sourceFingerprint"]});
        let stored = sync(
            &fixture,
            json!({"copies":[copy.clone()],"progress":[{"itemId":fixture.item,"position":1.5,"duration":3.0,"watched":false,"updatedAt":"2030-01-01T00:00:00Z"}]}),
            &fixture.token,
        )
        .await;
        assert_eq!(stored["copies"][0]["status"], "active");
        assert_eq!(stored["progress"][0]["position"], 1.5);
        let older = sync(
            &fixture,
            json!({"copies":[],"progress":[{"itemId":fixture.item,"position":0.5,"duration":3.0,"watched":true,"updatedAt":"2001-01-01T00:00:00Z"}]}),
            &fixture.token,
        )
        .await;
        assert_eq!(older["progress"][0]["position"], 1.5);
        assert_eq!(older["progress"][0]["watched"], false);

        sqlx::query("UPDATE media_files SET fingerprint=repeat('a',64) WHERE item_id=$1")
            .bind(fixture.item)
            .execute(&fixture.state.db)
            .await
            .unwrap();
        let changed = sync(&fixture, json!({"copies":[copy],"progress":[]}), &fixture.token).await;
        assert_eq!(changed["copies"][0]["status"], "changed");
        assert_eq!(status(&fixture, &url).await, 404);

        let removed = fixture
            .call(
                Method::DELETE,
                &format!("/api/v1/offline-downloads/{}", renewed["id"].as_str().unwrap()),
                Value::Null,
                &fixture.token,
            )
            .await;
        assert_eq!(removed.status(), 204);
    })
    .await;
}

#[tokio::test]
#[ignore = "Uses configured PostgreSQL, Redis and real FFmpeg in isolated storage"]
async fn copies_respect_age_ratings_protection_and_shared_sessions() {
    run_case(|fixture| async move {
        let account = auth::insert_account(
            &fixture.state,
            AccountInput { name: "offline-child".into(), child: true, birth_year: Some(2016), rating_offset: 0, admin: false, adult: false },
        )
        .await
        .unwrap();
        let profile: Uuid = sqlx::query_scalar("SELECT id FROM profiles WHERE account_id=$1")
            .bind(account)
            .fetch_one(&fixture.state.db)
            .await
            .unwrap();
        let (child, _) = auth::new_session(&fixture.state, account, profile, "Child tablet", false)
            .await
            .unwrap();
        let denied = fixture
            .call(
                Method::POST,
                "/api/v1/offline-downloads",
                json!({"itemId":fixture.item,"capabilities":original()["capabilities"]}),
                &child,
            )
            .await;
        assert_eq!(denied.status(), 404);
        sqlx::query("UPDATE items SET external_ids=jsonb_build_object('tmdb:movie',jsonb_build_object('entity','movie','id','4242')) WHERE id=$1")
            .bind(fixture.item)
            .execute(&fixture.state.db)
            .await
            .unwrap();
        sqlx::query("INSERT INTO title_details(provider,entity,provider_id,details) VALUES('tmdb','movie','4242','{\"minimum_age\":6}')")
            .execute(&fixture.state.db)
            .await
            .unwrap();
        let granted = prepare(&fixture, original(), &child).await;
        let url = granted["mediaUrl"].as_str().unwrap().to_owned();
        assert_eq!(status(&fixture, &url).await, 200);
        let copy = json!({"itemId":fixture.item,"fileId":granted["fileId"],"sourceFingerprint":granted["sourceFingerprint"]});
        sqlx::query("UPDATE libraries SET protected=true WHERE id=$1")
            .bind(fixture.library)
            .execute(&fixture.state.db)
            .await
            .unwrap();
        assert_eq!(status(&fixture, &url).await, 404);
        let revoked = sync(&fixture, json!({"copies":[copy],"progress":[]}), &child).await;
        assert_eq!(revoked["copies"][0]["status"], "revoked");
        sqlx::query("UPDATE libraries SET protected=false WHERE id=$1")
            .bind(fixture.library)
            .execute(&fixture.state.db)
            .await
            .unwrap();

        sqlx::query("UPDATE sessions SET shared=true WHERE token_hash=$1")
            .bind(media_server::security::digest(&fixture.second))
            .execute(&fixture.state.db)
            .await
            .unwrap();
        let shared = fixture
            .call(
                Method::POST,
                "/api/v1/offline-downloads",
                json!({"itemId":fixture.item,"capabilities":original()["capabilities"]}),
                &fixture.second,
            )
            .await;
        assert_eq!(shared.status(), 403);

        sqlx::query("UPDATE libraries SET protected=true WHERE id=$1")
            .bind(fixture.library)
            .execute(&fixture.state.db)
            .await
            .unwrap();
        sqlx::query("UPDATE sessions SET unlocked_until=now()+interval '5 minutes' WHERE token_hash=$1")
            .bind(media_server::security::digest(&fixture.token))
            .execute(&fixture.state.db)
            .await
            .unwrap();
        let protected = fixture
            .call(
                Method::POST,
                "/api/v1/offline-downloads",
                json!({"itemId":fixture.item,"capabilities":original()["capabilities"]}),
                &fixture.token,
            )
            .await;
        assert_eq!(protected.status(), 403);
    })
    .await;
}

#[tokio::test]
#[ignore = "Uses configured PostgreSQL, Redis and real FFmpeg in isolated storage"]
async fn converted_copies_prepare_the_whole_title_before_delivery() {
    run_case(|fixture| async move {
        let pending = prepare(&fixture, remux(), &fixture.token).await;
        assert_eq!(pending["delivery"], "converted");
        assert_eq!(pending["state"], "preparing");
        assert!(pending["mediaUrl"].is_null());
        assert!(
            jobs::run_one(&fixture.state, jobs::Workload::Playback)
                .await
                .unwrap()
        );
        let ready = prepare(&fixture, remux(), &fixture.token).await;
        assert_eq!(ready["id"], pending["id"]);
        assert_eq!(ready["state"], "ready");
        assert!(ready["size"].as_i64().unwrap() > 0);
        let manifest_url = ready["mediaUrl"].as_str().unwrap();
        let manifest = fixture
            .client
            .get(manifest_url)
            .send()
            .await
            .unwrap()
            .text()
            .await
            .unwrap();
        assert!(manifest.contains("#EXT-X-ENDLIST"));
        let ticket = manifest_url.split("ticket=").nth(1).unwrap();
        let segment = manifest
            .lines()
            .find(|line| !line.is_empty() && !line.starts_with('#'))
            .unwrap();
        assert!(segment.ends_with(&format!("?ticket={ticket}")));
        let base = manifest_url.split("index.m3u8").next().unwrap();
        assert_eq!(status(&fixture, &format!("{base}{segment}")).await, 200);
        assert_eq!(
            status(&fixture, &format!("{base}init.mp4?ticket={ticket}")).await,
            200
        );
        let completed = fixture
            .call(
                Method::POST,
                &format!(
                    "/api/v1/offline-downloads/{}/complete",
                    ready["id"].as_str().unwrap()
                ),
                Value::Null,
                &fixture.token,
            )
            .await;
        assert_eq!(completed.status(), 200);
        let cancelled: bool =
            sqlx::query_scalar("SELECT bool_and(cancelled) FROM playback_sessions")
                .fetch_one(&fixture.state.db)
                .await
                .unwrap();
        assert!(cancelled);
        assert_eq!(status(&fixture, manifest_url).await, 404);
    })
    .await;
}
