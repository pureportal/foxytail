#[path = "support/browser.rs"]
mod browser;
use futures_util::FutureExt;
use media_server::{
    AppState,
    auth::{self, AccountInput},
    config::Config,
    jobs::{self, Workload},
};
use reqwest::Client;
use serde_json::{Value, json};
use std::path::Path;
use uuid::Uuid;

const THEME: u32 = 1;
const CREDITS: u32 = 2;

async fn episode(state: &AppState, path: &Path, number: u32, before_theme: u32) {
    let story = 100 - before_theme;
    let audio: Vec<String> = [
        (number * 10, before_theme),
        (THEME, 20),
        (number * 10 + 1, story),
        (CREDITS, 25),
        (number * 10 + 2, 5),
    ]
    .iter()
    .enumerate()
    .map(|(index, (seed, seconds))| {
        format!(
            "anoisesrc=color=pink:sample_rate=16000:seed={seed}:duration={seconds}[part{index}]"
        )
    })
    .collect();
    let graph = format!(
        "{};[part0][part1][part2][part3][part4]concat=n=5:v=0:a=1[audio]",
        audio.join(";")
    );
    let status = tokio::process::Command::new(&state.config.ffmpeg)
        .args(["-hide_banner", "-loglevel", "error", "-y"])
        .args([
            "-f",
            "lavfi",
            "-i",
            "testsrc2=size=64x64:rate=2:duration=150",
        ])
        .args(["-filter_complex", &graph, "-map", "0:v", "-map", "[audio]"])
        .args(["-c:v", "libx264", "-c:a", "aac"])
        .arg(path)
        .status()
        .await
        .unwrap();
    assert!(status.success());
}

async fn detect(state: &AppState) {
    for _ in 0..10 {
        if !jobs::run_one(state, Workload::Analysis).await.unwrap() {
            return;
        }
        sqlx::query("UPDATE jobs SET available_at=now() WHERE kind='segment_detection'")
            .execute(&state.db)
            .await
            .unwrap();
    }
    panic!("Detection did not finish");
}

fn starts_and_ends(segment: &Value, kind: &str, start: f64, end: f64) {
    assert_eq!(segment["kind"], kind);
    let near = |field: &str, expected: f64| {
        let value = segment[field].as_f64().unwrap();
        assert!(
            (value - expected).abs() < 1.5,
            "{kind} {field} {value} instead of {expected}"
        );
    };
    near("start", start);
    near("end", end);
}

#[tokio::test]
#[ignore = "Uses configured PostgreSQL, Redis and FFmpeg in an isolated schema"]
async fn intros_and_credits_are_found_by_comparing_episodes() {
    dotenvy::dotenv().ok();
    let mut config = Config::load().unwrap();
    config.schema = format!("test_{}", Uuid::new_v4().simple());
    let schema = config.schema.clone();
    let directory = tempfile::tempdir().unwrap();
    config.data_root = directory.path().into();
    config.library_roots = Vec::new();
    config.local_http = true;
    let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
    let origin = format!("http://{}", listener.local_addr().unwrap());
    config.public_url = Some(origin.parse().unwrap());
    let state = media_server::connect(config, true).await.unwrap();
    auth::insert_account(
        &state,
        AccountInput {
            name: "admin".into(),
            child: false,
            birth_year: None,
            rating_offset: 0,
            admin: true,
            adult: true,
        },
    )
    .await
    .unwrap();
    let router = media_server::router(state.clone()).unwrap();
    let server = tokio::spawn(async move { axum::serve(listener, router).await.unwrap() });
    let outcome = std::panic::AssertUnwindSafe(async {
        let client = Client::new();
        let login = browser::login(&state, "admin").await;
        let cookie = login.headers()["set-cookie"].to_str().unwrap().split(';').next().unwrap().to_owned();
        let identity: Value = login.json().await.unwrap();
        let send = |request: reqwest::RequestBuilder| {
            request
                .header("Cookie", &cookie)
                .header("X-CSRF-Token", identity["csrf"].as_str().unwrap())
                .header("Origin", &origin)
                .send()
        };
        let media = directory.path().join("media");
        let season = media.join("Series").join("TV").join("Test Series").join("Season 01");
        tokio::fs::create_dir_all(&season).await.unwrap();
        let path = |number: u32| season.join(format!("Test Series - S01E{number:02}.mkv"));
        episode(&state, &path(1), 1, 5).await;
        episode(&state, &path(2), 2, 17).await;
        let created = send(client.post(format!("{origin}/api/v1/libraries")).json(&json!({"name":"TV","roots":[{"folder":media}]}))).await.unwrap();
        assert_eq!(created.status(), 201);
        let library: Uuid = created.json::<Value>().await.unwrap()["id"].as_str().unwrap().parse().unwrap();
        jobs::scan_library(&state, library).await.unwrap();
        detect(&state).await;
        let item = |number: i32| {
            sqlx::query_scalar::<_, Uuid>("SELECT ei.item_id FROM tv_episode_items ei JOIN tv_episodes e ON e.id=ei.episode_id WHERE e.number=$1")
                .bind(number)
                .fetch_one(&state.db)
        };
        let segments = async |number: i32| {
            let id = item(number).await.unwrap();
            let tracks: Value = send(client.get(format!("{origin}/api/v1/items/{id}/tracks"))).await.unwrap().json().await.unwrap();
            tracks["files"][0]["segments"].as_array().unwrap().clone()
        };
        assert!(segments(1).await.is_empty(), "Two episodes are not enough to be sure");

        episode(&state, &path(3), 3, 11).await;
        jobs::scan_library(&state, library).await.unwrap();
        detect(&state).await;
        for (number, start) in [(1, 5.), (2, 17.), (3, 11.)] {
            let found = segments(number).await;
            assert_eq!(found.len(), 2);
            starts_and_ends(&found[0], "intro", start, start + 20.);
            starts_and_ends(&found[1], "credits", 120., 145.);
        }

        let id = item(3).await.unwrap();
        let tracks = async || -> Value {
            send(client.get(format!("{origin}/api/v1/items/{id}/tracks"))).await.unwrap().json().await.unwrap()
        };
        let file = tracks().await["files"][0]["fileId"].as_str().unwrap().to_owned();
        let times = format!("{origin}/api/v1/media-files/{file}/segments");
        let refused = send(client.put(&times).json(&json!({"intro":{"start":140.,"end":200.},"credits":null}))).await.unwrap();
        assert_eq!(refused.status(), 422);
        let corrected = send(client.put(&times).json(&json!({"intro":{"start":10.,"end":30.},"credits":null}))).await.unwrap();
        assert_eq!(corrected.status(), 200);
        detect(&state).await;
        let file = tracks().await["files"][0].clone();
        assert_eq!(file["segmentsCorrected"], true);
        assert_eq!(file["segments"].as_array().unwrap().len(), 1);
        starts_and_ends(&file["segments"][0], "intro", 10., 30.);
        assert_eq!(send(client.delete(&times)).await.unwrap().status(), 204);
        detect(&state).await;
        let file = tracks().await["files"][0].clone();
        assert_eq!(file["segmentsCorrected"], false);
        starts_and_ends(&file["segments"][0], "intro", 11., 31.);
        starts_and_ends(&file["segments"][1], "credits", 120., 145.);

        let playback = send(client.post(format!("{origin}/api/v1/playback-sessions")).json(&json!({"itemId":id,"capabilities":{"containers":["matroska"],"videoCodecs":["h264"],"audioCodecs":["aac"],"hls":true,"maxWidth":1920,"maxHeight":1080,"maxBitrate":20_000_000}}))).await.unwrap();
        assert_eq!(playback.status(), 200);
        let playback: Value = playback.json().await.unwrap();
        let progress = format!("{origin}/api/v1/playback-sessions/{}/progress", playback["sessionId"].as_str().unwrap());
        for (sequence, position, watched) in [(1, 100., false), (2, 124., true)] {
            let saved = send(client.post(&progress).json(&json!({"position":position,"duration":150.,"sequence":sequence,"revision":sequence - 1}))).await.unwrap();
            assert_eq!(saved.status(), 200);
            let stored: bool = sqlx::query_scalar("SELECT watched FROM progress WHERE item_id=$1").bind(id).fetch_one(&state.db).await.unwrap();
            assert_eq!(stored, watched, "at {position}");
        }

        tokio::fs::write(path(4), b"not a video").await.unwrap();
        sqlx::query("INSERT INTO media_files(id,item_id,path,size,file_revision,fingerprint,probe) SELECT gen_random_uuid(),$1,$2,1,repeat('a',64),repeat('b',64),jsonb_build_object('format',jsonb_build_object('duration','150'))")
            .bind(id)
            .bind(path(4).to_str().unwrap())
            .execute(&state.db)
            .await
            .unwrap();
        jobs::enqueue(&state, "segment_detection", json!({}), "segment_detection".into()).await.unwrap();
        detect(&state).await;
        let retried: i64 = sqlx::query_scalar("SELECT count(*) FROM media_segments WHERE retry_at>now()").fetch_one(&state.db).await.unwrap();
        assert_eq!(retried, 1, "An unreadable file is tried again later without blocking the others");
        assert_eq!(segments(1).await.len(), 2);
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
