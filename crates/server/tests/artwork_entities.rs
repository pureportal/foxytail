#[path = "artwork_entities/fixture.rs"]
mod fixture;

use fixture::Fixture;
use futures_util::FutureExt;
use media_server::jobs;
use reqwest::Method;
use serde_json::{Value, json};
use uuid::Uuid;

fn route(reference: &Value) -> String {
    format!(
        "/api/v1/artwork/{}/{}?fingerprint={}",
        reference["kind"].as_str().unwrap(),
        reference["id"].as_str().unwrap(),
        reference["fingerprint"].as_str().unwrap()
    )
}

async fn verify(fixture: &Fixture) {
    let root = fixture.root.path();
    let movies_root = root.join("movies");
    let movies = movies_root.join("Movies").join("TV");
    let shows_root = root.join("shows");
    let shows = shows_root.join("Series").join("TV");
    let series = shows.join("Echoes");
    let season = series.join("Season 01");
    let music_root = root.join("music");
    let music = music_root.join("Music");
    let artist = music.join("East Wind");
    let album = artist.join("First Light");
    let embedded = artist.join("Skyline");
    for directory in [&movies, &season, &album, &embedded] {
        tokio::fs::create_dir_all(directory).await.unwrap();
    }
    fixture.video(&movies.join("Feature.mp4")).await;
    fixture.image(&movies.join("poster.jpg"), "teal").await;
    tokio::fs::write(
        movies.join("movie.nfo"),
        "<movie><title>Northpoint</title><year>2024</year></movie>",
    )
    .await
    .unwrap();
    tokio::fs::copy(movies.join("Feature.mp4"), season.join("Echoes S01E01.mp4"))
        .await
        .unwrap();
    fixture.image(&series.join("poster.jpg"), "blue").await;
    fixture
        .image(&season.join("Echoes S01E01-poster.jpg"), "red")
        .await;
    tokio::fs::write(
        series.join("tvshow.nfo"),
        "<tvshow><title>Echoes</title></tvshow>",
    )
    .await
    .unwrap();
    tokio::fs::write(season.join("Echoes S01E01.nfo"),"<episodedetails><title>First Orbit</title><season>1</season><episode>1</episode></episodedetails>").await.unwrap();
    fixture.image(&artist.join("artist.jpg"), "green").await;
    fixture.image(&album.join("cover.jpg"), "orange").await;
    fixture
        .audio(&album.join("Opening.flac"), "First Light", None)
        .await;
    fixture
        .audio(
            &embedded.join("Skyline.mp3"),
            "Skyline",
            Some((
                &season.join("Echoes S01E01-poster.jpg"),
                &album.join("cover.jpg"),
            )),
        )
        .await;
    let original = jobs::fingerprint(&album.join("Opening.flac"))
        .await
        .unwrap();
    let movie_library = fixture.library(&movies_root, "Movies").await;
    let series_library = fixture.library(&shows_root, "Series").await;
    let music_library = fixture.library(&music_root, "Music").await;
    for library in [movie_library, series_library, music_library] {
        jobs::scan_library(&fixture.state, library).await.unwrap();
    }
    let movie = fixture
        .api(Method::GET, "/api/v1/movies", Value::Null)
        .await["items"][0]
        .clone();
    let series = fixture
        .api(Method::GET, "/api/v1/television/series", Value::Null)
        .await["items"][0]
        .clone();
    let albums = fixture
        .api(Method::GET, "/api/v1/music/releases", Value::Null)
        .await;
    let first = albums["items"]
        .as_array()
        .unwrap()
        .iter()
        .find(|release| release["title"] == "First Light")
        .unwrap();
    let skyline = albums["items"]
        .as_array()
        .unwrap()
        .iter()
        .find(|release| release["title"] == "Skyline")
        .unwrap();
    let musician = fixture
        .api(Method::GET, "/api/v1/music/artists", Value::Null)
        .await["items"][0]
        .clone();
    for (kind, entity) in [
        ("movie", &movie),
        ("series", &series),
        ("release", first),
        ("release", skyline),
        ("artist", &musician),
    ] {
        assert_eq!(entity["artwork"]["kind"], kind);
        assert_eq!(entity["artwork"]["id"], entity["id"]);
        let response = fixture
            .request(
                &fixture.owner,
                Method::GET,
                &route(&entity["artwork"]),
                Value::Null,
            )
            .await;
        assert_eq!(response.status(), 200, "{kind}");
        assert_eq!(response.headers()["cache-control"], "private, no-store");
        assert_eq!(response.headers()["content-type"], "image/jpeg");
        assert!(response.bytes().await.unwrap().starts_with(&[0xff, 0xd8]));
        assert_eq!(
            fixture
                .request(
                    &fixture.viewer,
                    Method::GET,
                    &route(&entity["artwork"]),
                    Value::Null
                )
                .await
                .status(),
            404
        );
    }
    let episodes = fixture
        .api(
            Method::GET,
            &format!(
                "/api/v1/television/series/{}/episodes",
                series["id"].as_str().unwrap()
            ),
            Value::Null,
        )
        .await;
    let episode = &episodes["items"][0]["versions"][0];
    assert_eq!(episode["artwork"]["kind"], "item");
    assert_ne!(
        episode["artwork"]["fingerprint"],
        series["artwork"]["fingerprint"]
    );
    assert_ne!(
        musician["artwork"]["fingerprint"],
        first["artwork"]["fingerprint"]
    );
    assert_eq!(
        first["artwork"]["fingerprint"],
        skyline["artwork"]["fingerprint"]
    );
    let tracks = fixture
        .api(
            Method::GET,
            &format!(
                "/api/v1/music/releases/{}/tracks",
                first["id"].as_str().unwrap()
            ),
            Value::Null,
        )
        .await;
    let track = &tracks["items"][0]["item"];
    assert_eq!(track["artwork"]["kind"], "item");
    assert_eq!(track["artwork"]["id"], track["id"]);
    assert_eq!(
        track["artwork"]["fingerprint"],
        first["artwork"]["fingerprint"]
    );
    let playlist = fixture
        .api(
            Method::POST,
            "/api/v1/music/playlists",
            json!({"name":"Artwork selection","definition":{"kind":"manual","items":[track["id"]]}}),
        )
        .await;
    let selection = fixture
        .api(
            Method::GET,
            &format!(
                "/api/v1/music/playlists/{}",
                playlist["id"].as_str().unwrap()
            ),
            Value::Null,
        )
        .await;
    assert_eq!(selection["items"][0]["artwork"], track["artwork"]);
    assert_eq!(
        fixture
            .request(
                &fixture.owner,
                Method::GET,
                &format!(
                    "/api/v1/artwork/series/{}?fingerprint={}",
                    movie["id"].as_str().unwrap(),
                    movie["artwork"]["fingerprint"].as_str().unwrap()
                ),
                Value::Null
            )
            .await
            .status(),
        404
    );
    sqlx::query("INSERT INTO library_grants(library_id,profile_id) VALUES($1,$2)")
        .bind(movie_library)
        .bind(fixture.viewer_profile)
        .execute(&fixture.state.db)
        .await
        .unwrap();
    assert_eq!(
        fixture
            .request(
                &fixture.viewer,
                Method::GET,
                &route(&movie["artwork"]),
                Value::Null
            )
            .await
            .status(),
        200
    );
    sqlx::query("DELETE FROM library_grants WHERE library_id=$1 AND profile_id=$2")
        .bind(movie_library)
        .bind(fixture.viewer_profile)
        .execute(&fixture.state.db)
        .await
        .unwrap();
    assert_eq!(
        fixture
            .request(
                &fixture.viewer,
                Method::HEAD,
                &route(&movie["artwork"]),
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
                Method::PUT,
                "/api/v1/protected/pin",
                json!({"pin":"789123","password":fixture.password})
            )
            .await
            .status(),
        204
    );
    sqlx::query("UPDATE libraries SET protected=true WHERE id=$1")
        .bind(movie_library)
        .execute(&fixture.state.db)
        .await
        .unwrap();
    assert_eq!(
        fixture
            .request(
                &fixture.owner,
                Method::GET,
                &route(&movie["artwork"]),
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
                Method::POST,
                "/api/v1/protected/unlock",
                json!({"pin":"789123"})
            )
            .await
            .status(),
        200
    );
    assert_eq!(
        fixture
            .request(
                &fixture.owner,
                Method::GET,
                &route(&movie["artwork"]),
                Value::Null
            )
            .await
            .status(),
        200
    );
    assert_eq!(
        fixture
            .request(
                &fixture.owner,
                Method::POST,
                "/api/v1/protected/lock",
                Value::Null
            )
            .await
            .status(),
        204
    );
    assert_eq!(
        fixture
            .request(
                &fixture.owner,
                Method::HEAD,
                &route(&movie["artwork"]),
                Value::Null
            )
            .await
            .status(),
        404
    );
    tokio::fs::remove_file(&artist.join("artist.jpg"))
        .await
        .unwrap();
    jobs::scan_library(&fixture.state, music_library)
        .await
        .unwrap();
    let removed = fixture
        .api(
            Method::GET,
            &format!("/api/v1/music/artists/{}", musician["id"].as_str().unwrap()),
            Value::Null,
        )
        .await;
    assert!(removed["artwork"].is_null());
    assert_eq!(
        fixture
            .request(
                &fixture.owner,
                Method::GET,
                &route(&musician["artwork"]),
                Value::Null
            )
            .await
            .status(),
        404
    );
    assert_eq!(
        jobs::fingerprint(&album.join("Opening.flac"))
            .await
            .unwrap(),
        original
    );
    assert!(sqlx::query_scalar::<_,bool>("SELECT used_bytes=(SELECT coalesce(sum(bytes),0)::bigint FROM artwork_blobs) FROM artwork_storage WHERE id").fetch_one(&fixture.state.db).await.unwrap());
    fixture.image(&artist.join("artist.jpg"), "green").await;
    let duplicate = Uuid::new_v4();
    sqlx::query("INSERT INTO music_artists(id,library_id,identity_key,source_fields,identity_review) VALUES($1,$2,$3,'{\"name\":\"East Wind\"}',false)").bind(duplicate).bind(music_library).bind(format!("fixture:{duplicate}")).execute(&fixture.state.db).await.unwrap();
    sqlx::query("INSERT INTO music_credits(item_id,library_id,artist_id,role,position,credited_name,joinphrase) SELECT item_id,library_id,$1,'performer',99,'East Wind','' FROM music_tracks WHERE library_id=$2 LIMIT 1").bind(duplicate).bind(music_library).execute(&fixture.state.db).await.unwrap();
    jobs::scan_library(&fixture.state, music_library)
        .await
        .unwrap();
    let ambiguous = fixture
        .api(Method::GET, "/api/v1/music/artists", Value::Null)
        .await;
    assert_eq!(ambiguous["items"].as_array().unwrap().len(), 2);
    assert!(
        ambiguous["items"]
            .as_array()
            .unwrap()
            .iter()
            .all(|artist| artist["artwork"].is_null())
    );
}

#[tokio::test]
#[ignore = "Uses configured PostgreSQL, Redis and FFmpeg with an isolated schema"]
async fn canonical_artwork_keeps_posters_portraits_and_covers_distinct_and_authorized() {
    let fixture = Fixture::new().await;
    let outcome = std::panic::AssertUnwindSafe(verify(&fixture))
        .catch_unwind()
        .await;
    fixture.finish().await;
    if let Err(panic) = outcome {
        std::panic::resume_unwind(panic);
    }
}
