#[path = "support/job_dispatch.rs"]
mod job_dispatch;

#[path = "support/server.rs"]
mod server;

use futures_util::FutureExt;
use media_server::{
    auth::{self, AccountInput},
    config::Config,
    metadata::providers::{ContentScope, Reference, decode},
};
use reqwest::{Client, Method};
use serde_json::{Value, json};
use std::{path::Path, time::Duration};
use uuid::Uuid;

const BUNDLED_TMDB: &str = "18d277f9-f095-4ca3-a92e-deca44446e19";

async fn video(state: &media_server::AppState, path: &Path, width: u32, height: u32) {
    tokio::fs::create_dir_all(path.parent().unwrap())
        .await
        .unwrap();
    let status = tokio::process::Command::new(&state.config.ffmpeg)
        .args([
            "-hide_banner",
            "-loglevel",
            "error",
            "-y",
            "-f",
            "lavfi",
            "-i",
        ])
        .arg(format!("testsrc2=size={width}x{height}:rate=10:duration=1"))
        .args(["-c:v", "libx264", "-pix_fmt", "yuv420p", "-threads", "1"])
        .arg(path)
        .status()
        .await
        .unwrap();
    assert!(status.success());
}

async fn run_kind(state: &media_server::AppState, kind: &str) {
    sqlx::query("UPDATE jobs SET available_at=CASE WHEN kind=$1 THEN now() ELSE now()+interval '1 day' END WHERE state='queued'")
        .bind(kind)
        .execute(&state.db)
        .await
        .unwrap();
    assert!(
        job_dispatch::run_next(state).await.unwrap(),
        "No {kind} job ran"
    );
}

async fn files(root: &Path) -> Vec<String> {
    let root = root.to_owned();
    tokio::task::spawn_blocking(move || {
        let mut found: Vec<String> = walkdir::WalkDir::new(&root)
            .into_iter()
            .filter_map(Result::ok)
            .filter(|entry| entry.file_type().is_file())
            .map(|entry| {
                entry
                    .path()
                    .strip_prefix(&root)
                    .unwrap()
                    .to_string_lossy()
                    .replace('\\', "/")
            })
            .collect();
        found.sort();
        found
    })
    .await
    .unwrap()
}

#[tokio::test]
#[ignore = "Uses configured PostgreSQL/Redis, ffmpeg and temporary folders"]
async fn standard_libraries_create_disk_layout_and_place_uploads_automatically() {
    dotenvy::dotenv().ok();
    let directory = tempfile::tempdir().unwrap();
    let mut config = Config::load().unwrap();
    config.schema = format!("standard_{}", Uuid::new_v4().simple());
    config.data_root = directory.path().into();
    config.library_roots = vec![directory.path().into()];
    config.local_http = true;
    let schema = config.schema.clone();
    let state = media_server::connect(config, true).await.unwrap();
    auth::insert_account(
        &state,
        AccountInput {
            name: "owner".into(),
            child: false,
            birth_year: None,
            rating_offset: 0,
            adult: true,
            admin: true,
        },
    )
    .await
    .unwrap();
    let (account, profile): (Uuid, Uuid) = sqlx::query_as("SELECT account_id,id FROM profiles")
        .fetch_one(&state.db)
        .await
        .unwrap();
    let (token, _) = auth::new_session(&state, account, profile, "Layout tests", false)
        .await
        .unwrap();
    let (state, origin, api) = server::serve(state).await;
    let outcome = std::panic::AssertUnwindSafe(async {
        let state = &state;
        let client = Client::builder()
            .timeout(Duration::from_secs(30))
            .build()
            .unwrap();
        let call = |method, path: String, body: Value| {
            client
                .request(method, format!("{origin}/api/v1{path}"))
                .bearer_auth(&token)
                .json(&body)
                .send()
        };
        let call = &call;
        let disks: Value = call(Method::GET, "/disks".into(), Value::Null)
            .await
            .unwrap()
            .json()
            .await
            .unwrap();
        let disks = disks["items"].as_array().unwrap();
        assert_eq!(disks.len(), 1, "{disks:?}");
        let disk = disks[0]["path"].as_str().unwrap().to_owned();
        let unknown = call(
            Method::POST,
            "/libraries".into(),
            json!({"name":"Media","roots":[{"disk":directory.path().join("elsewhere"),"folder":"Media"}]}),
        )
        .await
        .unwrap();
        assert_eq!(unknown.status(), 422);
        let escaping = call(
            Method::POST,
            "/libraries".into(),
            json!({"name":"Media","roots":[{"disk":disk,"folder":"../Media"}]}),
        )
        .await
        .unwrap();
        assert_eq!(escaping.status(), 422);
        let created = call(
            Method::POST,
            "/libraries".into(),
            json!({"name":"Media","roots":[{"disk":disk,"folder":"Media"}]}),
        )
        .await
        .unwrap();
        assert_eq!(created.status(), 201);
        let root = Path::new(&disk).join("Media");
        let library: Value = created.json().await.unwrap();
        let library = library["id"].as_str().unwrap().to_owned();
        for section in [
            "Movies/TV",
            "Movies/Anime",
            "Movies/Adult",
            "Movies/Hentai",
            "Series/TV",
            "Series/Anime",
            "Series/Adult",
            "Series/Hentai",
            "Books/Books",
            "Books/Children",
            "Books/Comics",
            "Books/Manga",
            "Music",
        ] {
            assert!(root.join(section).is_dir(), "{section} missing");
        }
        let browse = |path: &str| {
            client
                .get(format!("{origin}/api/v1/disks/folders"))
                .bearer_auth(&token)
                .query(&[("disk", disk.as_str()), ("path", path)])
                .send()
        };
        let folders = |page: Value| -> Vec<String> { serde_json::from_value(page["items"].clone()).unwrap() };
        let top = folders(browse("").await.unwrap().json().await.unwrap());
        assert!(top.contains(&"Media".to_owned()), "{top:?}");
        let mut inside = folders(browse("Media").await.unwrap().json().await.unwrap());
        inside.sort();
        assert_eq!(inside, ["Books", "Movies", "Music", "Series"]);
        assert_eq!(browse("../Media").await.unwrap().status(), 422);
        let listed = || async {
            call(Method::GET, "/libraries".into(), Value::Null)
                .await
                .unwrap()
                .json::<Value>()
                .await
                .unwrap()["items"]
                .as_array()
                .unwrap()
                .clone()
        };
        assert!(listed().await.iter().all(|entry| entry["parentId"].is_null()));
        sqlx::query("UPDATE sessions SET unlocked_until=now()+interval '1 hour'")
            .execute(&state.db)
            .await
            .unwrap();
        let libraries = listed().await;
        let media = libraries.iter().find(|entry| entry["id"] == library.as_str()).unwrap();
        assert_eq!(media["folders"].as_array().unwrap().len(), 9);
        assert!(media["kinds"].as_array().unwrap().contains(&json!("comic")));
        assert_eq!(media["protected"], false);
        let private = libraries
            .iter()
            .find(|entry| entry["parentId"] == library.as_str())
            .expect("private library");
        assert_eq!(private["name"], "Media (Private)");
        assert_eq!(private["protected"], true);
        let sections: Vec<&str> = private["folders"]
            .as_array()
            .unwrap()
            .iter()
            .map(|folder| folder["section"].as_str().unwrap())
            .collect();
        assert_eq!(
            sections,
            ["movies_adult", "movies_hentai", "series_adult", "series_hentai"]
        );
        let integration: media_server::integrations::Integration = sqlx::query_as(
            "SELECT id,kind,base_url,encrypted_secret,options FROM integrations WHERE id=$1::uuid",
        )
        .bind(BUNDLED_TMDB)
        .fetch_one(&state.db)
        .await
        .unwrap();
        let reference = Reference {
            entity: "movie".into(),
            id: "603".into(),
            locale: "en-US".into(),
        };
        let patch = decode(
            "tmdb",
            &reference,
            json!({"id":603,"adult":false,"title":"The Lattice","original_title":"The Lattice","release_date":"1999-03-31","original_language":"en","genres":[{"name":"Action"}],"external_ids":{"imdb_id":"tt10000007"}}),
            ContentScope::General,
        )
        .unwrap();
        sqlx::query("INSERT INTO provider_cache(integration_id,entity,external_id,locale,patch,expires_at,configuration_signature) VALUES($1,'movie','603','en-US',$2,now()+interval '1 hour',$3)")
            .bind(integration.id)
            .bind(json!(patch))
            .bind(integration.configuration_signature())
            .execute(&state.db)
            .await
            .unwrap();

        let (client, origin, token) = (&client, &origin, &token);
        let upload = |name: &'static str, source: std::path::PathBuf, target: Value| async move {
            let bytes = tokio::fs::read(&source).await.unwrap();
            let created = call(
                Method::POST,
                "/uploads".into(),
                json!({"name":name,"size":bytes.len(),"target":target}),
            )
            .await
            .unwrap();
            assert_eq!(created.status(), 201);
            let created: Value = created.json().await.unwrap();
            let id = created["id"].as_str().unwrap().to_owned();
            assert_eq!(created["state"], "receiving");
            let half = bytes.len() / 2;
            let chunk = |offset: usize, end: usize| {
                client
                    .put(format!("{origin}/api/v1/uploads/{id}/content?offset={offset}"))
                    .bearer_auth(token)
                    .header("Content-Type", "application/octet-stream")
                    .body(bytes[offset..end].to_vec())
                    .send()
            };
            assert_eq!(chunk(0, half).await.unwrap().status(), 200);
            let stale = chunk(0, half).await.unwrap();
            assert_eq!(stale.status(), 409);
            let stale: Value = stale.json().await.unwrap();
            assert_eq!(stale["reason"], "upload_offset_mismatch");
            let done: Value = chunk(half, bytes.len()).await.unwrap().json().await.unwrap();
            assert_eq!(done["state"], "queued");
            run_kind(state, "upload_import").await;
            let finished: Value = call(Method::GET, format!("/uploads/{id}"), Value::Null)
                .await
                .unwrap()
                .json()
                .await
                .unwrap();
            finished
        };

        let incoming = directory.path().join("from-desktop");
        video(state, &incoming.join("matrix.mkv"), 1920, 804).await;
        let finished = upload(
            "The.Lattice.1999.1080p.BluRay.x264-GRP.mkv",
            incoming.join("matrix.mkv"),
            json!({"type":"title","kind":"movie","tmdbId":"603","protected":false}),
        )
        .await;
        assert_eq!(finished["state"], "imported", "{finished}");
        assert!(finished["itemId"].is_string());
        assert_eq!(
            files(&root.join("Movies").join("TV")).await,
            ["The Lattice (1999) [tmdbid=603] [imdbid=tt10000007]/The Lattice (1999) [tmdbid=603] [imdbid=tt10000007] - Bluray-1080p - x264-GRP.mkv"]
        );
        let movie: Uuid = sqlx::query_scalar("SELECT m.movie_id FROM movie_items m WHERE m.item_id=$1::uuid")
            .bind(finished["itemId"].as_str().unwrap())
            .fetch_one(&state.db)
            .await
            .unwrap();
        video(state, &incoming.join("open-matte.mkv"), 640, 352).await;
        let version = upload(
            "Open Matte.mkv",
            incoming.join("open-matte.mkv"),
            json!({"type":"movie","movieId":movie}),
        )
        .await;
        assert_eq!(version["state"], "imported", "{version}");
        let placed = files(&root.join("Movies").join("TV")).await;
        assert_eq!(placed.len(), 2);
        assert!(
            placed[0].starts_with("The Lattice (1999) [tmdbid=603] [imdbid=tt10000007]/The Lattice (1999) [tmdbid=603] [imdbid=tt10000007] - 640x352"),
            "{placed:?}"
        );
        let versions: i64 = sqlx::query_scalar("SELECT count(*) FROM movie_items WHERE movie_id=$1")
            .bind(movie)
            .fetch_one(&state.db)
            .await
            .unwrap();
        assert_eq!(versions, 2);
        assert!(incoming.join("matrix.mkv").exists());
        assert!(files(&directory.path().join("incoming").join("uploads")).await.is_empty());

        let request = Uuid::new_v4();
        sqlx::query("INSERT INTO requests(id,profile_id,kind,title,status,source_metadata) VALUES($1,$2,'movie','Your Name','monitoring',$3)")
            .bind(request)
            .bind(profile)
            .bind(json!({"provider":"tmdb","reference":{"entity":"movie","id":"372058","locale":"en-US"},"fields":{"title":"Your Name","year":2016,"original_language":"ja","genres":["Animation","Romance"]},"external_ids":{},"aliases":[],"fetched_at":chrono::Utc::now(),"attribution":"TMDB"}))
            .execute(&state.db)
            .await
            .unwrap();
        assert_eq!(
            call(
                Method::POST,
                "/integrations".into(),
                json!({"kind":"newznab","name":"Indexer","baseUrl":"http://127.0.0.1:9","secret":"key"}),
            )
            .await
            .unwrap()
            .status(),
            201
        );
        let saved = call(
            Method::PUT,
            format!("/requests/{request}/search-monitor"),
            json!({"generation":null,"enabled":true,"intervalSeconds":3600,"nextSearchAt":chrono::Utc::now()+chrono::Duration::hours(1),"automatic":true}),
        )
        .await
        .unwrap();
        assert_eq!(saved.status(), 200);
        let detail: Value = call(Method::GET, format!("/requests/{request}"), Value::Null)
            .await
            .unwrap()
            .json()
            .await
            .unwrap();
        assert_eq!(detail["request"]["automaticAcquisition"], true);
        assert_eq!(detail["request"]["activity"]["targetLibrary"], "Media");
    })
    .catch_unwind()
    .await;
    drop(api);
    sqlx::query(sqlx::AssertSqlSafe(format!("DROP SCHEMA {schema} CASCADE")))
        .execute(&state.db)
        .await
        .unwrap();
    state.db.close().await;
    if let Err(error) = outcome {
        std::panic::resume_unwind(error);
    }
}
