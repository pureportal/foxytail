#[path = "support/job_dispatch.rs"]
mod job_dispatch;

use futures_util::FutureExt;
use media_server::{
    AppState,
    auth::{self, AccountInput},
    config::Config,
    jobs,
};
use reqwest::{Client, Method, Response};
use serde_json::{Value, json};
use std::path::Path;
use uuid::Uuid;

async fn request(origin: &str, token: &str, method: Method, route: &str, body: Value) -> Response {
    Client::new()
        .request(method, format!("{origin}{route}"))
        .bearer_auth(token)
        .json(&body)
        .send()
        .await
        .unwrap()
}

async fn value(origin: &str, token: &str, method: Method, route: &str, body: Value) -> Value {
    let response = request(origin, token, method, route, body).await;
    assert_eq!(response.status(), 200, "{route}");
    response.json().await.unwrap()
}

fn artwork_route(reference: &Value) -> String {
    format!(
        "/api/v1/artwork/item/{}?fingerprint={}",
        reference["id"].as_str().unwrap(),
        reference["fingerprint"].as_str().unwrap()
    )
}

async fn artwork(origin: &str, token: &str, library: Uuid, title: &str) -> Value {
    let items = value(
        origin,
        token,
        Method::GET,
        &format!("/api/v1/items?library_id={library}"),
        Value::Null,
    )
    .await;
    items["items"]
        .as_array()
        .unwrap()
        .iter()
        .find(|item| item["title"] == title)
        .unwrap()["artwork"]
        .clone()
}

async fn jpeg(response: Response) -> Vec<u8> {
    assert_eq!(response.status(), 200);
    assert_eq!(response.headers()["cache-control"], "private, no-store");
    assert_eq!(response.headers()["content-type"], "image/jpeg");
    let bytes = response.bytes().await.unwrap().to_vec();
    assert!(bytes.starts_with(&[0xff, 0xd8]));
    bytes
}

async fn image(state: &AppState, path: &Path, color: &str) {
    assert!(
        tokio::process::Command::new(&state.config.ffmpeg)
            .args([
                "-hide_banner",
                "-loglevel",
                "error",
                "-y",
                "-f",
                "lavfi",
                "-i"
            ])
            .arg(format!("color=c={color}:s=768x1152"))
            .args(["-frames:v", "1", "-threads", "2"])
            .arg(path)
            .status()
            .await
            .unwrap()
            .success()
    );
}

async fn audio(state: &AppState, path: &Path, picture: Option<&Path>) {
    let mut command = tokio::process::Command::new(&state.config.ffmpeg);
    command.args([
        "-hide_banner",
        "-loglevel",
        "error",
        "-y",
        "-f",
        "lavfi",
        "-i",
        "sine=frequency=440:duration=1",
    ]);
    if let Some(picture) = picture {
        command.arg("-i").arg(picture).args([
            "-map",
            "0:a",
            "-map",
            "1:v",
            "-c:a",
            "libmp3lame",
            "-c:v",
            "copy",
            "-id3v2_version",
            "3",
            "-disposition:v",
            "attached_pic",
        ]);
    } else {
        command.args(["-c:a", "flac"]);
    }
    assert!(command.arg(path).status().await.unwrap().success());
}

#[tokio::test]
#[ignore = "Uses configured PostgreSQL, Redis and FFmpeg with an isolated schema"]
async fn artwork_scans_cache_recovers_and_obeys_session_library_and_storage_boundaries() {
    dotenvy::dotenv().ok();
    let mut config = Config::load().unwrap();
    config.schema = format!("test_{}", Uuid::new_v4().simple());
    let schema = config.schema.clone();
    let directory = tempfile::tempdir().unwrap();
    config.data_root = directory.path().into();
    config.local_http = true;
    let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
    let origin = format!("http://{}", listener.local_addr().unwrap());
    config.public_url = Some(origin.parse().unwrap());
    let state = media_server::connect(config, true).await.unwrap();
    let server =
        tokio::spawn(axum::serve(listener, media_server::router(state.clone())).into_future());
    let outcome = std::panic::AssertUnwindSafe(async {
        let password = Uuid::new_v4().simple().to_string();
        let mut sessions = Vec::new();
        for (name, admin) in [("artwork-owner", true), ("artwork-viewer", false)] {
            let account = auth::insert_account(
                &state,
                AccountInput { name: None, child: false, birth_year: None, rating_offset: 0,
                    username: name.into(),
                    password: password.clone(),
                    admin,
                    adult: admin,
                },
            )
            .await
            .unwrap();
            let profile: Uuid = sqlx::query_scalar("SELECT id FROM profiles WHERE account_id=$1")
                .bind(account)
                .fetch_one(&state.db)
                .await
                .unwrap();
            sessions.push(
                auth::new_session(&state, account, profile, "Artwork test", false)
                    .await
                    .unwrap(),
            );
        }
        let token = &sessions[0].0;
        let music_root = directory.path().join("music");
        let music = music_root.join("Music");
        for folder in [
            music.clone(),
            music.join("embedded"),
            music.join("missing"),
            music.join("invalid"),
        ] {
            tokio::fs::create_dir_all(&folder).await.unwrap();
        }
        let shared = music.join("cover.jpg");
        image(&state, &shared, "red").await;
        image(&state, &music.join("Specific-poster.png"), "blue").await;
        let embedded = directory.path().join("embedded.jpg");
        image(&state, &embedded, "green").await;
        for name in ["One", "Two", "Specific"] {
            audio(&state, &music.join(format!("{name}.flac")), None).await;
        }
        audio(
            &state,
            &music.join("embedded/Embedded.mp3"),
            Some(&embedded),
        )
        .await;
        audio(&state, &music.join("missing/Absent.flac"), None).await;
        audio(&state, &music.join("invalid/Invalid.flac"), None).await;
        tokio::fs::write(
            music.join("invalid/poster.jpg"),
            b"<svg xmlns='http://www.w3.org/2000/svg'></svg>",
        )
        .await
        .unwrap();
        let original = jobs::fingerprint(&music.join("One.flac")).await.unwrap();
        let library: Uuid = value(
            &origin,
            token,
            Method::POST,
            "/api/v1/libraries",
            json!({"name":"Artwork","roots":[{"folder":music_root}]}),
        )
        .await["id"]
            .as_str()
            .unwrap()
            .parse()
            .unwrap();
        jobs::scan_library(&state, library).await.unwrap();
        let items = value(
            &origin,
            token,
            Method::GET,
            &format!("/api/v1/items?library_id={library}"),
            Value::Null,
        )
        .await;
        let items = items["items"].as_array().unwrap();
        assert_eq!(items.len(), 6);
        let item = |title: &str| items.iter().find(|item| item["title"] == title).unwrap();
        assert_eq!(item("One")["artwork"]["fingerprint"], item("Two")["artwork"]["fingerprint"]);
        assert_ne!(item("One")["artwork"]["fingerprint"], item("Specific")["artwork"]["fingerprint"]);
        assert!(item("Embedded")["artwork"]["fingerprint"].is_string());
        assert!(item("Absent")["artwork"].is_null());
        assert!(item("Invalid")["artwork"].is_null());
        let first = item("One")["artwork"].clone();
        let route = artwork_route(&first);
        let first_bytes = jpeg(request(&origin, token, Method::GET, &route, Value::Null).await).await;
        let head = request(&origin, token, Method::HEAD, &route, Value::Null).await;
        assert_eq!(head.status(), 200);
        assert!(head.bytes().await.unwrap().is_empty());
        assert_eq!(
            request(&origin, "", Method::GET, &route, Value::Null)
                .await
                .status(),
            401
        );
        assert_eq!(
            request(&origin, &sessions[1].0, Method::GET, &route, Value::Null)
                .await
                .status(),
            404
        );
        let count: i64 = sqlx::query_scalar("SELECT count(*) FROM artwork_blobs")
            .fetch_one(&state.db)
            .await
            .unwrap();
        assert_eq!(count, 3);
        let cached = directory
            .path()
            .join("artwork")
            .join(state.server_id.to_string())
            .join(library.to_string())
            .join(format!("{}.jpg", first["fingerprint"].as_str().unwrap()));
        let before = tokio::fs::metadata(&cached)
            .await
            .unwrap()
            .modified()
            .unwrap();
        jobs::scan_library(&state, library).await.unwrap();
        assert_eq!(
            tokio::fs::metadata(&cached)
                .await
                .unwrap()
                .modified()
                .unwrap(),
            before
        );
        let length = tokio::fs::metadata(&cached).await.unwrap().len() as usize;
        tokio::fs::write(&cached, vec![0; length]).await.unwrap();
        assert_eq!(
            request(&origin, token, Method::GET, &route, Value::Null)
                .await
                .status(),
            503
        );
        jobs::scan_library(&state, library).await.unwrap();
        assert_eq!(artwork(&origin, token, library, "One").await, first);
        assert_eq!(
            jpeg(request(&origin, token, Method::GET, &route, Value::Null).await).await,
            first_bytes
        );
        image(&state, &shared, "yellow").await;
        jobs::scan_library(&state, library).await.unwrap();
        let changed = artwork(&origin, token, library, "One").await;
        assert_ne!(changed["fingerprint"], first["fingerprint"]);
        assert!(!tokio::fs::try_exists(&cached).await.unwrap());
        assert_eq!(
            request(&origin, token, Method::GET, &route, Value::Null)
                .await
                .status(),
            404
        );
        let route = artwork_route(&changed);
        let changed_bytes = jpeg(request(&origin, token, Method::GET, &route, Value::Null).await).await;
        let two = artwork(&origin, token, library, "Two").await;
        assert_eq!(two["fingerprint"], changed["fingerprint"]);
        assert_eq!(
            jpeg(request(&origin, token, Method::GET, &artwork_route(&two), Value::Null).await).await,
            changed_bytes
        );
        sqlx::query("INSERT INTO library_grants(library_id,profile_id) VALUES($1,$2)")
            .bind(library)
            .bind(sessions[1].1.profile_id)
            .execute(&state.db)
            .await
            .unwrap();
        assert_eq!(
            request(&origin, &sessions[1].0, Method::GET, &route, Value::Null)
                .await
                .status(),
            200
        );
        sqlx::query("DELETE FROM library_grants WHERE library_id=$1 AND profile_id=$2")
            .bind(library)
            .bind(sessions[1].1.profile_id)
            .execute(&state.db)
            .await
            .unwrap();
        assert_eq!(
            request(&origin, &sessions[1].0, Method::HEAD, &route, Value::Null)
                .await
                .status(),
            404
        );
        assert_eq!(
            request(
                &origin,
                token,
                Method::PUT,
                "/api/v1/protected/pin",
                json!({"pin":"123456", "password":password})
            )
            .await
            .status(),
            204
        );
        sqlx::query("INSERT INTO library_grants(library_id,profile_id) VALUES($1,$2) ON CONFLICT DO NOTHING")
            .bind(library)
            .bind(sessions[0].1.profile_id)
            .execute(&state.db)
            .await
            .unwrap();
        sqlx::query("UPDATE libraries SET protected=true WHERE id=$1")
            .bind(library)
            .execute(&state.db)
            .await
            .unwrap();
        assert_eq!(
            request(&origin, token, Method::GET, &route, Value::Null)
                .await
                .status(),
            404
        );
        assert_eq!(
            request(
                &origin,
                token,
                Method::POST,
                "/api/v1/protected/unlock",
                json!({"pin":"123456"})
            )
            .await
            .status(),
            200
        );
        assert_eq!(
            request(&origin, token, Method::GET, &route, Value::Null)
                .await
                .status(),
            200
        );
        assert_eq!(
            request(
                &origin,
                token,
                Method::POST,
                "/api/v1/protected/lock",
                Value::Null
            )
            .await
            .status(),
            204
        );
        assert_eq!(
            request(&origin, token, Method::GET, &route, Value::Null)
                .await
                .status(),
            404
        );
        sqlx::query("UPDATE libraries SET protected=false WHERE id=$1")
            .bind(library)
            .execute(&state.db)
            .await
            .unwrap();
        image(&state, &music.join("missing/poster.jpg"), "purple").await;
        jobs::scan_library(&state, library).await.unwrap();
        let absent = artwork(&origin, token, library, "Absent").await;
        jpeg(request(&origin, token, Method::GET, &artwork_route(&absent), Value::Null).await).await;
        tokio::fs::remove_file(&shared).await.unwrap();
        jobs::scan_library(&state, library).await.unwrap();
        assert!(artwork(&origin, token, library, "One").await.is_null());
        assert_eq!(
            request(&origin, token, Method::GET, &route, Value::Null)
                .await
                .status(),
            404
        );
        assert_eq!(
            jobs::fingerprint(&music.join("One.flac")).await.unwrap(),
            original
        );
        let cache = directory.path().join("artwork").join(state.server_id.to_string()).join(library.to_string());
        let interrupted = "0".repeat(64);
        let unregistered = "1".repeat(64);
        sqlx::query("INSERT INTO artwork_blobs(library_id,fingerprint,bytes,width,height) VALUES($1,$2,16,1,1)").bind(library).bind(&interrupted).execute(&state.db).await.unwrap();
        let interrupted_path = cache.join(format!("{interrupted}.jpg"));
        let unregistered_path = cache.join(format!("{unregistered}.jpg"));
        tokio::fs::write(&interrupted_path, [0;16]).await.unwrap();
        tokio::fs::write(&unregistered_path, [0;16]).await.unwrap();
        jobs::scan_library(&state, library).await.unwrap();
        assert!(!tokio::fs::try_exists(&interrupted_path).await.unwrap());
        assert!(!tokio::fs::try_exists(&unregistered_path).await.unwrap());
        assert_eq!(sqlx::query_scalar::<_,i64>("SELECT count(*) FROM artwork_blobs WHERE NOT ready").fetch_one(&state.db).await.unwrap(), 0);
        let other_root = directory.path().join("other-music");
        let other = other_root.join("Music");
        tokio::fs::create_dir_all(&other).await.unwrap();
        tokio::fs::copy(music.join("One.flac"), other.join("Foreign.flac")).await.unwrap();
        tokio::fs::copy(&embedded, other.join("cover.jpg")).await.unwrap();
        let foreign: Uuid = value(&origin, token, Method::POST, "/api/v1/libraries", json!({"name":"Other artwork","roots":[{"folder":other_root}]})).await["id"].as_str().unwrap().parse().unwrap();
        jobs::scan_library(&state, foreign).await.unwrap();
        let (fingerprint, foreign_bytes): (String, i64) = sqlx::query_as("SELECT fingerprint,bytes FROM artwork_blobs WHERE library_id=$1").bind(foreign).fetch_one(&state.db).await.unwrap();
        let foreign_cache = directory.path().join("artwork").join(state.server_id.to_string()).join(foreign.to_string());
        let foreign_image = foreign_cache.join(format!("{fingerprint}.jpg"));
        let foreign_orphan = foreign_cache.join(format!("{}.jpg", "2".repeat(64)));
        tokio::fs::write(&foreign_orphan, [0;16]).await.unwrap();
        let charged: i64 = sqlx::query_scalar("SELECT used_bytes FROM artwork_storage WHERE id").fetch_one(&state.db).await.unwrap();
        sqlx::query("DELETE FROM jobs WHERE kind='scan'").execute(&state.db).await.unwrap();
        sqlx::query("DELETE FROM libraries WHERE id=$1").bind(foreign).execute(&state.db).await.unwrap();
        jobs::scan_library(&state, library).await.unwrap();
        assert!(tokio::fs::try_exists(&foreign_orphan).await.unwrap());
        assert!(tokio::fs::try_exists(&foreign_image).await.unwrap());
        assert_eq!(sqlx::query_scalar::<_, i64>("SELECT used_bytes FROM artwork_storage WHERE id").fetch_one(&state.db).await.unwrap(), charged);
        jobs::enqueue(&state,"scan",json!({"library_id":library}),format!("scan:{library}")).await.unwrap();
        let (first, second) = tokio::join!(media_server::artwork::maintenance::enqueue_due(&state), media_server::artwork::maintenance::enqueue_due(&state));
        assert_ne!(first.unwrap(), second.unwrap());
        assert_eq!(sqlx::query_scalar::<_, i64>("SELECT count(*) FROM jobs WHERE kind='artwork_maintenance' AND state='queued'").fetch_one(&state.db).await.unwrap(), 1);
        assert!(job_dispatch::run_next(&state).await.unwrap());
        assert!(tokio::fs::try_exists(&foreign_orphan).await.unwrap());
        assert!(job_dispatch::run_next(&state).await.unwrap());
        assert!(!tokio::fs::try_exists(&foreign_cache).await.unwrap());
        assert_eq!(sqlx::query_scalar::<_, i64>("SELECT used_bytes FROM artwork_storage WHERE id").fetch_one(&state.db).await.unwrap(), charged-foreign_bytes);
        assert!(sqlx::query_scalar::<_, bool>("SELECT used_bytes=(SELECT coalesce(sum(bytes),0)::bigint FROM artwork_blobs) FROM artwork_storage WHERE id").fetch_one(&state.db).await.unwrap());
        assert!(!media_server::artwork::maintenance::enqueue_due(&state).await.unwrap());
        assert_eq!(jobs::fingerprint(&other.join("Foreign.flac")).await.unwrap(), original);
        let reserved = directory.path().join("artwork");
        assert_eq!(
            request(
                &origin,
                token,
                Method::POST,
                "/api/v1/libraries",
                json!({"name":"Reserved","roots":[{"folder":reserved}]})
            )
            .await
            .status(),
            409
        );
    })
    .catch_unwind()
    .await;
    server.abort();
    sqlx::query(sqlx::AssertSqlSafe(format!("DROP SCHEMA {schema} CASCADE")))
        .execute(&state.db)
        .await
        .unwrap();
    state.db.close().await;
    if let Err(panic) = outcome {
        std::panic::resume_unwind(panic);
    }
}
