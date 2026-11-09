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
async fn standard_libraries_place_uploads_requests_and_migrated_titles_automatically() {
    dotenvy::dotenv().ok();
    let directory = tempfile::tempdir().unwrap();
    let mut config = Config::load().unwrap();
    config.schema = format!("standard_{}", Uuid::new_v4().simple());
    config.data_root = directory.path().into();
    config.library_roots = vec![directory.path().into()];
    config.download_roots = vec![directory.path().into()];
    config.local_http = true;
    let schema = config.schema.clone();
    let state = media_server::connect(config, true).await.unwrap();
    auth::insert_account(
        &state,
        AccountInput {
            name: None,
            child: false,
            username: "owner".into(),
            password: "Standard layout password".into(),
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
        let root = directory.path().join("Media");
        tokio::fs::create_dir_all(&root).await.unwrap();
        let created = call(
            Method::POST,
            "/libraries/standard".into(),
            json!({"name":"Media","roots":[root]}),
        )
        .await
        .unwrap();
        assert_eq!(created.status(), 200);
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
            "Books",
            "Music",
        ] {
            assert!(root.join(section).is_dir(), "{section} missing");
        }
        let listed = || async {
            call(Method::GET, "/libraries".into(), Value::Null)
                .await
                .unwrap()
                .json::<Vec<Value>>()
                .await
                .unwrap()
        };
        assert!(listed().await.iter().all(|entry| entry["parent_id"].is_null()));
        sqlx::query("UPDATE sessions SET unlocked_until=now()+interval '1 hour'")
            .execute(&state.db)
            .await
            .unwrap();
        let libraries = listed().await;
        let media = libraries.iter().find(|entry| entry["id"] == library.as_str()).unwrap();
        assert_eq!(media["folders"].as_array().unwrap().len(), 6);
        assert!(media["kinds"].as_array().unwrap().contains(&json!("comic")));
        assert_eq!(media["protected"], false);
        let private = libraries
            .iter()
            .find(|entry| entry["parent_id"] == library.as_str())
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
            ["movies/adult", "movies/hentai", "series/adult", "series/hentai"]
        );
        let folder_of = |section: &str| {
            media["folders"]
                .as_array()
                .unwrap()
                .iter()
                .find(|folder| folder["section"] == section)
                .unwrap()["id"]
                .as_str()
                .unwrap()
                .to_owned()
        };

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
            json!({"id":603,"adult":false,"title":"The Matrix","original_title":"The Matrix","release_date":"1999-03-31","original_language":"en","genres":[{"name":"Action"}],"external_ids":{"imdb_id":"tt0133093"}}),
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
            assert_eq!(created.status(), 200);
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
            assert_eq!(stale["error"], "upload_offset_mismatch");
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
            "The.Matrix.1999.1080p.BluRay.x264-GRP.mkv",
            incoming.join("matrix.mkv"),
            json!({"type":"title","kind":"movie","tmdb_id":"603","protected":false}),
        )
        .await;
        assert_eq!(finished["state"], "imported", "{finished}");
        assert!(finished["item_id"].is_string());
        assert_eq!(
            files(&root.join("Movies").join("TV")).await,
            ["The Matrix (1999) [tmdbid=603] [imdbid=tt0133093]/The Matrix (1999) [tmdbid=603] [imdbid=tt0133093] - Bluray-1080p - x264-GRP.mkv"]
        );
        let movie: Uuid = sqlx::query_scalar("SELECT m.movie_id FROM movie_items m WHERE m.item_id=$1::uuid")
            .bind(finished["item_id"].as_str().unwrap())
            .fetch_one(&state.db)
            .await
            .unwrap();
        video(state, &incoming.join("open-matte.mkv"), 640, 352).await;
        let version = upload(
            "Open Matte.mkv",
            incoming.join("open-matte.mkv"),
            json!({"type":"movie","movie_id":movie}),
        )
        .await;
        assert_eq!(version["state"], "imported", "{version}");
        let placed = files(&root.join("Movies").join("TV")).await;
        assert_eq!(placed.len(), 2);
        assert!(
            placed[0].starts_with("The Matrix (1999) [tmdbid=603] [imdbid=tt0133093]/The Matrix (1999) [tmdbid=603] [imdbid=tt0133093] - 640x352"),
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
        let downloads = directory.path().join("downloads");
        tokio::fs::create_dir_all(&downloads).await.unwrap();
        let downloader: Value = call(
            Method::POST,
            "/integrations".into(),
            json!({"kind":"sabnzbd","name":"Downloader","base_url":"http://127.0.0.1:9","secret":"key","options":{"download_path":{"remote_root":"/downloads","local_root":downloads}}}),
        )
        .await
        .unwrap()
        .json()
        .await
        .unwrap();
        assert_eq!(
            call(
                Method::POST,
                "/integrations".into(),
                json!({"kind":"newznab","name":"Indexer","base_url":"http://127.0.0.1:9","secret":"key"}),
            )
            .await
            .unwrap()
            .status(),
            200
        );
        let saved = call(
            Method::PUT,
            format!("/requests/{request}/search-monitor"),
            json!({"generation":null,"policy":{},"enabled":true,"interval_seconds":3600,"next_search_at":chrono::Utc::now()+chrono::Duration::hours(1),"automatic":{"downloader_id":downloader["id"]}}),
        )
        .await
        .unwrap();
        assert_eq!(saved.status(), 200);
        let saved: Value = saved.json().await.unwrap();
        assert_eq!(saved["automatic"]["library_id"], library.as_str());
        assert_eq!(saved["automatic"]["folder_id"], folder_of("movies/anime").as_str());

        let old = directory.path().join("Old");
        for name in ["Movies", "Movies 4K", "Series"] {
            tokio::fs::create_dir_all(old.join(name)).await.unwrap();
        }
        video(state, &old.join("Movies/Alien (1979) [tmdbid=348]/Alien.1979.1080p.BluRay.mkv"), 320, 180).await;
        video(state, &old.join("Movies 4K/Alien (1979) [tmdbid=348]/Alien.1979.2160p.UHD.BluRay.mkv"), 320, 180).await;
        video(state, &old.join("Series/Arcane (2021) [tmdbid=94605]/Arcane.S01E01.1080p.mkv"), 320, 180).await;
        let mut sources = Vec::new();
        for (name, kind) in [("Movies", "movie"), ("Movies 4K", "movie"), ("Series", "series")] {
            let created: Value = call(
                Method::POST,
                "/libraries".into(),
                json!({"name":name,"managed":true,"folders":[{"kind":kind,"path":old.join(name)}]}),
            )
            .await
            .unwrap()
            .json()
            .await
            .unwrap();
            let id: Uuid = created["id"].as_str().unwrap().parse().unwrap();
            media_server::jobs::scan_library(state, id).await.unwrap();
            sources.push(id);
        }
        let watched: Uuid = sqlx::query_scalar("SELECT item_id FROM media_files WHERE path LIKE '%Alien.1979.1080p%'")
            .fetch_one(&state.db)
            .await
            .unwrap();
        sqlx::query("INSERT INTO progress(profile_id,item_id,position,duration,watched) VALUES($1,$2,1,1,true)")
            .bind(profile)
            .bind(watched)
            .execute(&state.db)
            .await
            .unwrap();
        let episode: Uuid = sqlx::query_scalar("SELECT item_id FROM media_files WHERE path LIKE '%Arcane.S01E01%'")
            .fetch_one(&state.db)
            .await
            .unwrap();
        sqlx::query("INSERT INTO favorites(profile_id,item_id) VALUES($1,$2)")
            .bind(profile)
            .bind(episode)
            .execute(&state.db)
            .await
            .unwrap();
        let preview = call(
            Method::POST,
            format!("/libraries/{library}/migration/preview"),
            json!({"sources":sources}),
        )
        .await
        .unwrap();
        assert_eq!(preview.status(), 200);
        let preview: Value = preview.json().await.unwrap();
        assert_eq!(preview["total"], 3, "{preview}");
        assert_eq!(preview["merging"], 1, "{preview}");
        assert_eq!(preview["skipped"], 0, "{preview}");
        sqlx::query("UPDATE jobs SET state='done'")
            .execute(&state.db)
            .await
            .unwrap();
        let started = call(
            Method::POST,
            format!("/libraries/{library}/migration"),
            json!({"sources":sources}),
        )
        .await
        .unwrap();
        assert_eq!(started.status(), 200);
        run_kind(state, "library_migration").await;
        let status: Value = call(Method::GET, format!("/libraries/{library}/migration"), Value::Null)
            .await
            .unwrap()
            .json()
            .await
            .unwrap();
        assert_eq!(status["state"], "done", "{status}");
        assert_eq!(status["moved"], 3);
        let movies = files(&root.join("Movies").join("TV")).await;
        assert!(movies.contains(&"Alien (1979) [tmdbid=348]/Alien.1979.1080p.BluRay.mkv".to_owned()), "{movies:?}");
        assert!(movies.contains(&"Alien (1979) [tmdbid=348]/Alien.1979.2160p.UHD.BluRay.mkv".to_owned()), "{movies:?}");
        assert_eq!(
            files(&root.join("Series").join("TV")).await,
            ["Arcane (2021) [tmdbid=94605]/Arcane.S01E01.1080p.mkv"]
        );
        assert!(files(&old).await.is_empty());
        let remaining: i64 = sqlx::query_scalar("SELECT count(*) FROM libraries WHERE id=ANY($1)")
            .bind(&sources)
            .fetch_one(&state.db)
            .await
            .unwrap();
        assert_eq!(remaining, 0);
        let carried: bool = sqlx::query_scalar("SELECT p.watched FROM progress p JOIN media_files f ON f.item_id=p.item_id WHERE p.profile_id=$1 AND f.path LIKE '%Media%Alien.1979.1080p%'")
            .bind(profile)
            .fetch_one(&state.db)
            .await
            .unwrap();
        assert!(carried);
        let favorite: bool = sqlx::query_scalar("SELECT EXISTS(SELECT 1 FROM favorites v JOIN media_files f ON f.item_id=v.item_id JOIN items i ON i.id=f.item_id WHERE v.profile_id=$1 AND f.path LIKE '%Media%Arcane.S01E01%' AND i.library_id=$2::uuid)")
            .bind(profile)
            .bind(&library)
            .fetch_one(&state.db)
            .await
            .unwrap();
        assert!(favorite);
        let alien_versions: i64 = sqlx::query_scalar("SELECT count(*) FROM movie_items m JOIN movie_works w ON w.id=m.movie_id WHERE w.library_id=$1::uuid AND w.title ILIKE 'Alien%'")
            .bind(&library)
            .fetch_one(&state.db)
            .await
            .unwrap();
        assert_eq!(alien_versions, 2);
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
