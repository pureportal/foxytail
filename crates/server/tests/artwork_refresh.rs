#[path = "artwork_entities/fixture.rs"]
#[allow(dead_code)]
mod fixture;

use fixture::Fixture;
use futures_util::FutureExt;
use media_server::jobs;
use reqwest::Method;
use serde_json::{Value, json};
use uuid::Uuid;

async fn verify(fixture: &Fixture) {
    let root = fixture.root.path().join("movies");
    for name in ["Alpha", "Bravo", "Charlie"] {
        let folder = root.join(name);
        tokio::fs::create_dir_all(&folder).await.unwrap();
        fixture.video(&folder.join(format!("{name}.mp4"))).await;
        fixture.image(&folder.join("poster.jpg"), "teal").await;
    }
    let library = fixture.library(&root, "movie").await;
    jobs::scan_library(&fixture.state, library).await.unwrap();
    let movies = fixture
        .api(Method::GET, "/api/v1/movies", Value::Null)
        .await;
    let id = |title: &str| -> Uuid {
        movies["items"]
            .as_array()
            .unwrap()
            .iter()
            .find(|movie| movie["title"] == title)
            .unwrap()["id"]
            .as_str()
            .unwrap()
            .parse()
            .unwrap()
    };
    let (provider, custom, local) = (id("Alpha"), id("Bravo"), id("Charlie"));
    let integration = Uuid::new_v4();
    sqlx::query("INSERT INTO integrations(id,kind,name,base_url,encrypted_secret) VALUES($1,'anilist','AniList','https://graphql.anilist.co','')")
        .bind(integration)
        .execute(&fixture.state.db)
        .await
        .unwrap();
    for (movie, mode) in [(provider, "provider"), (custom, "custom")] {
        sqlx::query("INSERT INTO artwork_selections(movie_id,library_id,mode,generation,integration_id,reference,configuration_signature) VALUES($1,$2,$3,gen_random_uuid(),$4,$5,'stale') ON CONFLICT(target_kind,target_id) DO UPDATE SET mode=excluded.mode,integration_id=excluded.integration_id,reference=excluded.reference,configuration_signature=excluded.configuration_signature")
            .bind(movie)
            .bind(library)
            .bind(mode)
            .bind((mode == "provider").then_some(integration))
            .bind((mode == "provider").then(|| json!({"entity":"media","id":"1","locale":"en"})))
            .execute(&fixture.state.db)
            .await
            .unwrap();
    }
    sqlx::query(
        "UPDATE artwork_links SET refreshed_at=now()-interval '40 days' WHERE library_id=$1",
    )
    .bind(library)
    .execute(&fixture.state.db)
    .await
    .unwrap();
    let attempted = || async {
        let rows: Vec<(Uuid, bool, bool)> = sqlx::query_as("SELECT target_id,refresh_attempted_at IS NOT NULL,refreshed_at<now()-interval '39 days' FROM artwork_links WHERE library_id=$1 AND target_kind='movie'")
            .bind(library)
            .fetch_all(&fixture.state.db)
            .await
            .unwrap();
        rows.into_iter()
            .map(|(movie, attempted, old)| (movie, (attempted, old)))
            .collect::<std::collections::HashMap<_, _>>()
    };

    let status = fixture
        .api(Method::GET, "/api/v1/settings/artwork-refresh", Value::Null)
        .await;
    assert_eq!(status["policy"], json!({"intervalDays": 30, "revision": 0}));
    assert_eq!(
        (
            status["refreshing"].as_i64(),
            status["due"].as_i64(),
            status["kept"].as_i64()
        ),
        (Some(1), Some(1), Some(1))
    );
    let selection = fixture
        .api(
            Method::GET,
            &format!("/api/v1/artworks/{provider}/selection?kind=movie"),
            Value::Null,
        )
        .await;
    assert_eq!(selection["refreshes"], true);
    assert!(selection["refreshedAt"].is_string());
    let kept = fixture
        .api(
            Method::GET,
            &format!("/api/v1/artworks/{custom}/selection?kind=movie"),
            Value::Null,
        )
        .await;
    assert_eq!(kept["refreshes"], false);

    media_server::artwork::refresh::run(&fixture.state)
        .await
        .unwrap();
    let after = attempted().await;
    assert_eq!(after[&provider], (true, true));
    assert_eq!(after[&custom], (false, true));
    assert_eq!(after[&local], (false, true));
    sqlx::query("UPDATE artwork_links SET refresh_attempted_at=NULL WHERE library_id=$1")
        .bind(library)
        .execute(&fixture.state.db)
        .await
        .unwrap();

    let denied = fixture
        .request(
            &fixture.viewer,
            Method::PUT,
            "/api/v1/settings/artwork-refresh",
            json!({"intervalDays":0,"revision":0}),
        )
        .await;
    assert_eq!(denied.status(), 403);
    let disabled = fixture
        .api(
            Method::PUT,
            "/api/v1/settings/artwork-refresh",
            json!({"intervalDays":0,"revision":0}),
        )
        .await;
    assert_eq!(
        disabled["policy"],
        json!({"intervalDays": 0, "revision": 1})
    );
    assert_eq!(disabled["due"], 0);
    let stale = fixture
        .request(
            &fixture.owner,
            Method::PUT,
            "/api/v1/settings/artwork-refresh",
            json!({"intervalDays":7,"revision":0}),
        )
        .await;
    assert_eq!(stale.status(), 409);
    media_server::artwork::refresh::run(&fixture.state)
        .await
        .unwrap();
    assert_eq!(attempted().await[&provider], (false, true));

    fixture
        .api(
            Method::PUT,
            "/api/v1/settings/artwork-refresh",
            json!({"intervalDays":7,"revision":1}),
        )
        .await;
    sqlx::query("UPDATE artwork_links SET refreshed_at=now() WHERE library_id=$1")
        .bind(library)
        .execute(&fixture.state.db)
        .await
        .unwrap();
    let everything = fixture
        .api(Method::POST, "/api/v1/artworks/refresh-all", Value::Null)
        .await;
    assert_eq!(everything["due"], 1);
    let refreshed: Vec<(Uuid, bool)> = sqlx::query_as(
        "SELECT target_id,refreshed_at='-infinity' FROM artwork_links WHERE library_id=$1 AND target_kind='movie'",
    )
    .bind(library)
    .fetch_all(&fixture.state.db)
    .await
    .unwrap();
    for (movie, reset) in refreshed {
        assert_eq!(reset, movie == provider, "{movie}");
    }
    let queued: i64 = sqlx::query_scalar("SELECT count(*) FROM jobs WHERE kind='artwork_refresh' AND state='queued' AND available_at<=now()")
        .fetch_one(&fixture.state.db)
        .await
        .unwrap();
    assert_eq!(queued, 1);
    let one = fixture
        .request(
            &fixture.owner,
            Method::POST,
            &format!("/api/v1/artworks/{provider}/refresh?kind=movie"),
            Value::Null,
        )
        .await;
    assert_eq!(one.status(), 200);
    for movie in [custom, local] {
        let refused = fixture
            .request(
                &fixture.owner,
                Method::POST,
                &format!("/api/v1/artworks/{movie}/refresh?kind=movie"),
                Value::Null,
            )
            .await;
        assert_eq!(refused.status(), 409);
    }
}

#[tokio::test]
#[ignore = "Uses configured PostgreSQL, Redis and FFmpeg with isolated library assets"]
async fn provider_artwork_refreshes_on_schedule_and_keeps_chosen_and_local_images() {
    let fixture = Fixture::new().await;
    let result = std::panic::AssertUnwindSafe(verify(&fixture))
        .catch_unwind()
        .await;
    fixture.finish().await;
    if let Err(panic) = result {
        std::panic::resume_unwind(panic);
    }
}
