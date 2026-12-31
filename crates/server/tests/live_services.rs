#[path = "support/browser.rs"]
mod browser;
#[path = "support/job_dispatch.rs"]
mod job_dispatch;

use futures_util::FutureExt;
use media_server::{
    auth::{self, AccountInput},
    config::Config,
    jobs,
};
use reqwest::{Client, Method, Response};
use serde_json::{Value, json};
use std::{path::Path, time::Duration};
use uuid::Uuid;

#[path = "live/requests.rs"]
mod requests_flow;

struct Browser {
    client: Client,
    origin: String,
    cookie: String,
    csrf: String,
}
impl Browser {
    async fn call(&self, method: Method, path: &str, body: Value) -> Response {
        self.client
            .request(method, format!("{}{path}", self.origin))
            .header("Cookie", &self.cookie)
            .header("X-CSRF-Token", &self.csrf)
            .header("Origin", &self.origin)
            .json(&body)
            .send()
            .await
            .unwrap()
    }
    async fn login(state: &media_server::AppState, origin: &str, username: &str) -> Self {
        let client = Client::new();
        let response = browser::login(state, username).await;
        assert_eq!(response.status(), 200);
        let cookie = response.headers()["set-cookie"]
            .to_str()
            .unwrap()
            .split(';')
            .next()
            .unwrap()
            .to_owned();
        let identity: Value = response.json().await.unwrap();
        Self {
            client,
            origin: origin.into(),
            cookie,
            csrf: identity["csrf"].as_str().unwrap().into(),
        }
    }
    async fn json(&self, method: Method, path: &str, body: Value) -> Value {
        let response = self.call(method, path, body).await;
        assert!(response.status().is_success(), "{}", response.status());
        response.json().await.unwrap()
    }
}
async fn fixture(ffmpeg: &str, path: &Path, audio: bool) {
    let mut command = tokio::process::Command::new(ffmpeg);
    command.args(["-hide_banner", "-loglevel", "error", "-y", "-f", "lavfi"]);
    if audio {
        command.args([
            "-i",
            "sine=frequency=440:duration=2",
            "-c:a",
            "flac",
            "-metadata",
            "title=Synthetic Track",
            "-metadata",
            "artist=Test Artist",
            "-metadata",
            "album=Test Album",
        ]);
    } else {
        command.args([
            "-i",
            "testsrc2=size=320x180:rate=24:duration=2",
            "-f",
            "lavfi",
            "-i",
            "sine=frequency=440:duration=2",
            "-c:v",
            "libx264",
            "-pix_fmt",
            "yuv420p",
            "-c:a",
            "aac",
            "-movflags",
            "+faststart",
        ]);
    }
    assert!(command.arg(path).status().await.unwrap().success());
}
#[tokio::test]
#[ignore = "Uses configured PostgreSQL, Redis, FFmpeg and an isolated schema"]
async fn complete_live_workflows() {
    dotenvy::dotenv().ok();
    let mut config = Config::load().unwrap();
    config.schema = format!("test_{}", Uuid::new_v4().simple());
    let schema = config.schema.clone();
    let directory = tempfile::tempdir().unwrap();
    config.data_root = directory.path().to_owned();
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
            adult: true,
            admin: true,
        },
    )
    .await
    .unwrap();
    let server_state = state.clone();
    let server = tokio::spawn(async move {
        axum::serve(listener, media_server::router(server_state).unwrap())
            .await
            .unwrap()
    });
    let outcome = std::panic::AssertUnwindSafe(async {
    let admin = Browser::login(&state, &origin, "admin").await;
    let locked_identity = admin
        .json(Method::GET, "/api/v1/me", Value::Null)
        .await;
    assert_eq!(locked_identity["unlocked"], false);
    assert!(locked_identity["unlockedUntil"].is_null());
    assert_eq!(
        Client::new()
            .get(format!("{origin}/health/ready"))
            .send()
            .await
            .unwrap()
            .status(),
        200
    );
    assert_eq!(
        Client::new()
            .get(format!("{origin}/api/v1/items"))
            .send()
            .await
            .unwrap()
            .status(),
        401
    );
    assert_eq!(
        admin
            .client
            .post(format!("{origin}/api/v1/requests"))
            .header("Cookie", &admin.cookie)
            .json(&json!({"kind":"movie","title":"CSRF"}))
            .send()
            .await
            .unwrap()
            .status(),
        403
    );
    assert_eq!(
        admin
            .client
            .post(format!("{origin}/api/v1/requests"))
            .header("Origin", "https://attacker.example")
            .json(&json!({"kind":"movie","title":"CSRF"}))
            .send()
            .await
            .unwrap()
            .status(),
        403
    );
    let media = directory.path().join("media");
    let movies = media.join("Movies").join("TV");
    let adult = media.join("Movies").join("Adult");
    let music = media.join("Music");
    for path in [&movies, &adult, &music] {
        tokio::fs::create_dir_all(path).await.unwrap();
    }
    fixture(
        &state.config.ffmpeg,
        &movies.join("Synthetic Movie.mp4"),
        false,
    )
    .await;
    tokio::fs::copy(
        movies.join("Synthetic Movie.mp4"),
        adult.join("Private Fixture.mp4"),
    )
    .await
    .unwrap();
    fixture(&state.config.ffmpeg, &music.join("track.flac"), true).await;
    admin
        .json(
            Method::POST,
            "/api/v1/libraries",
            json!({"name":"Media","roots":[{"folder":media}]}),
        )
        .await;
    assert!(!jobs::run_one(&state, jobs::Workload::Playback).await.unwrap());
    for _ in 0..2 {
        assert!(job_dispatch::run_next(&state).await.unwrap());
    }
    let catalog = admin.json(Method::GET, "/api/v1/items", Value::Null).await;
    assert_eq!(catalog["items"].as_array().unwrap().len(), 2);
    assert!(!catalog.to_string().contains("Private Fixture"));
    let private_job: Uuid = sqlx::query_scalar("SELECT j.id FROM jobs j JOIN libraries l ON l.id::text=j.payload->>'library_id' WHERE l.protected").fetch_one(&state.db).await.unwrap();
    assert!(
        !admin
            .json(Method::GET, "/api/v1/worker-jobs", Value::Null)
            .await
            .to_string()
            .contains(&private_job.to_string())
    );
    let movie = &catalog["items"]
        .as_array()
        .unwrap()
        .iter()
        .find(|v| v["kind"] == "movie")
        .unwrap();
    let movie_id = movie["id"].as_str().unwrap();
    let caps = json!({"containers":["mp4","flac"],"videoCodecs":["h264"],"audioCodecs":["aac","flac"],"hdr":false,"maxBitrate":0,"maxWidth":1920,"maxHeight":1080});
    let playback = admin
        .json(
            Method::POST,
            "/api/v1/playback-sessions",
            json!({"itemId":movie_id,"capabilities":caps}),
        )
        .await;
    assert_eq!(playback["plan"]["mode"], "direct");
    let renewed = admin
        .json(
            Method::POST,
            &format!(
                "/api/v1/playback-sessions/{}/renew",
                playback["sessionId"].as_str().unwrap()
            ),
            Value::Null,
        )
        .await;
    assert!(renewed["expiresAt"].as_str().unwrap() > playback["expiresAt"].as_str().unwrap());
    let url = playback["mediaUrl"].as_str().unwrap();
    let original = Client::new().get(url).send().await.unwrap();
    assert_eq!(original.status(), 200);
    let etag = original.headers()["etag"].clone();
    let total = original.headers()["content-length"]
        .to_str()
        .unwrap()
        .parse::<usize>()
        .unwrap();
    let bytes = original.bytes().await.unwrap();
    assert_eq!(bytes.len(), total);
    let mut remux_caps = caps.clone();
    remux_caps["containers"] = json!(["mkv"]);
    let remux = admin
        .json(
            Method::POST,
            "/api/v1/playback-sessions",
            json!({"itemId":movie_id,"capabilities":remux_caps}),
        )
        .await;
    assert_eq!(remux["plan"]["mode"], "remux");
    assert!(jobs::run_one(&state, jobs::Workload::Playback).await.unwrap());
    let remux_url = reqwest::Url::parse(remux["mediaUrl"].as_str().unwrap()).unwrap();
    let manifest_response = Client::new().get(remux_url.clone()).send().await.unwrap();
    assert_eq!(manifest_response.status(), 200);
    let manifest = manifest_response.text().await.unwrap();
    assert!(manifest.contains("#EXT-X-ENDLIST"));
    let init = manifest
        .lines()
        .find_map(|line| line.strip_prefix("#EXT-X-MAP:URI=\""))
        .unwrap()
        .trim_end_matches('"');
    let segment = manifest
        .lines()
        .find(|line| !line.is_empty() && !line.starts_with('#'))
        .unwrap();
    for asset in [init, segment] {
        let response = Client::new()
            .get(remux_url.join(asset).unwrap())
            .header("Range", "bytes=0-15")
            .send()
            .await
            .unwrap();
        assert_eq!(response.status(), 206);
        assert_eq!(response.bytes().await.unwrap().len(), 16);
    }
    assert_eq!(
        Client::new()
            .get(remux_url.join("init.mp4?ticket=incorrect").unwrap())
            .send()
            .await
            .unwrap()
            .status(),
        404
    );
    admin
        .call(
            Method::DELETE,
            &format!(
                "/api/v1/playback-sessions/{}",
                remux["sessionId"].as_str().unwrap()
            ),
            Value::Null,
        )
        .await;
    assert_eq!(
        Client::new()
            .get(remux_url.join(init).unwrap())
            .send()
            .await
            .unwrap()
            .status(),
        404
    );
    let mut limited_caps = caps.clone();
    limited_caps["maxWidth"] = json!(160);
    limited_caps["maxHeight"] = json!(90);
    limited_caps["maxBitrate"] = json!(500_000);
    let converted = admin
        .json(
            Method::POST,
            "/api/v1/playback-sessions",
            json!({"itemId":movie_id,"capabilities":limited_caps}),
        )
        .await;
    assert_eq!(converted["plan"]["mode"], "video-transcode");
    assert!(jobs::run_one(&state, jobs::Workload::Playback).await.unwrap());
    let (artifact,generation):(Uuid,Uuid)=sqlx::query_as("SELECT a.id,a.generation FROM playback_artifacts a JOIN playback_sessions p ON p.artifact_id=a.id WHERE p.id=$1").bind(converted["sessionId"].as_str().unwrap().parse::<Uuid>().unwrap()).fetch_one(&state.db).await.unwrap();
    let converted_path = directory
        .path()
        .join("cache")
        .join(state.server_id.to_string())
        .join(artifact.to_string())
        .join(generation.to_string())
        .join("init.mp4");
    let converted_probe = jobs::probe(&state, &converted_path).await.unwrap();
    let converted_video = converted_probe["streams"]
        .as_array()
        .unwrap()
        .iter()
        .find(|stream| stream["codec_type"] == "video")
        .unwrap();
    assert_eq!(converted_video["width"], 160);
    assert_eq!(converted_video["height"], 90);
    assert_eq!(converted_video["codec_name"], "h264");
    let suffix = Client::new()
        .get(url)
        .header("Range", "bytes=-16")
        .send()
        .await
        .unwrap();
    assert_eq!(suffix.status(), 206);
    assert_eq!(suffix.bytes().await.unwrap().as_ref(), &bytes[total - 16..]);
    let head = Client::new()
        .head(url)
        .header("Range", "bytes=0-7")
        .send()
        .await
        .unwrap();
    assert_eq!(head.status(), 206);
    assert_eq!(head.headers()["content-length"], "8");
    assert_eq!(head.bytes().await.unwrap().len(), 0);
    assert_eq!(
        Client::new()
            .get(url)
            .header("Range", format!("bytes={total}-"))
            .send()
            .await
            .unwrap()
            .status(),
        416
    );
    assert_eq!(
        Client::new()
            .get(url)
            .header("If-None-Match", etag.clone())
            .send()
            .await
            .unwrap()
            .status(),
        304
    );
    assert_eq!(
        Client::new()
            .get(url)
            .header("Range", "bytes=0-7")
            .header("If-Range", "\"different\"")
            .send()
            .await
            .unwrap()
            .status(),
        200
    );
    let progress_path = format!(
        "/api/v1/playback-sessions/{}/progress",
        playback["sessionId"].as_str().unwrap()
    );
    let progress = admin
        .json(
            Method::POST,
            &progress_path,
            json!({"position":1,"duration":2,"sequence":1,"revision":0}),
        )
        .await;
    assert_eq!(progress["revision"], 1);
    assert_eq!(
        admin
            .call(
                Method::POST,
                &progress_path,
                json!({"position":1,"duration":2,"sequence":1,"revision":1})
            )
            .await
            .status(),
        409
    );
    assert_eq!(
        admin
            .call(
                Method::PUT,
                &format!("/api/v1/items/{movie_id}/favorite"),
                Value::Null
            )
            .await
            .status(),
        200
    );
    assert_eq!(
        admin
            .json(Method::GET, "/api/v1/items?favorites=true", Value::Null)
            .await["items"]
            .as_array()
            .unwrap()
            .len(),
        1
    );
    assert_eq!(
        admin
            .call(
                Method::PUT,
                "/api/v1/settings/protected-pin",
                json!({"pin":"12345678"})
            )
            .await
            .status(),
        200
    );
    assert_eq!(
        admin
            .call(
                Method::POST,
                "/api/v1/protected-libraries/unlock",
                json!({"pin":"wrong"})
            )
            .await
            .status(),
        403
    );
    admin
        .json(
            Method::POST,
            "/api/v1/protected-libraries/unlock",
            json!({"pin":"12345678"}),
        )
        .await;
    let all = admin.json(Method::GET, "/api/v1/items", Value::Null).await;
    let unlocked_identity = admin
        .json(Method::GET, "/api/v1/me", Value::Null)
        .await;
    let expires_at =
        chrono::DateTime::parse_from_rfc3339(unlocked_identity["unlockedUntil"].as_str().unwrap())
            .unwrap();
    let server_time = chrono::DateTime::parse_from_rfc3339(unlocked_identity["serverTime"].as_str().unwrap()).unwrap();
    assert!(expires_at > server_time);
    assert!(expires_at <= server_time + chrono::Duration::minutes(15));
    assert_eq!(all["items"].as_array().unwrap().len(), 3);
    assert!(
        admin
            .json(Method::GET, "/api/v1/worker-jobs", Value::Null)
            .await
            .to_string()
            .contains(&private_job.to_string())
    );
    let private_id = all["items"]
        .as_array()
        .unwrap()
        .iter()
        .find(|v| v["protected"] == true)
        .unwrap()["id"]
        .as_str()
        .unwrap();
    let private_play = admin
        .json(
            Method::POST,
            "/api/v1/playback-sessions",
            json!({"itemId":private_id,"capabilities":caps}),
        )
        .await;
    let private_url = private_play["mediaUrl"].as_str().unwrap();
    assert_eq!(
        Client::new()
            .head(private_url)
            .send()
            .await
            .unwrap()
            .status(),
        200
    );
    sqlx::query("UPDATE sessions SET unlocked_until=now()-interval '1 second' WHERE id=$1")
        .bind(Uuid::parse_str(unlocked_identity["sessionId"].as_str().unwrap()).unwrap())
        .execute(&state.db)
        .await
        .unwrap();
    let expired_identity = admin
        .json(Method::GET, "/api/v1/me", Value::Null)
        .await;
    assert_eq!(expired_identity["unlocked"], false);
    assert!(expired_identity["unlockedUntil"].is_null());
    assert_eq!(
        Client::new()
            .head(private_url)
            .send()
            .await
            .unwrap()
            .status(),
        404
    );
    assert_eq!(
        admin
            .call(Method::POST, "/api/v1/protected-libraries/lock", Value::Null)
            .await
            .status(),
        200
    );
    assert_eq!(
        Client::new()
            .get(private_url)
            .header("Range", "bytes=0-1")
            .send()
            .await
            .unwrap()
            .status(),
        404
    );
    assert_eq!(
        admin
            .call(
                Method::POST,
                &format!(
                    "/api/v1/playback-sessions/{}/renew",
                    private_play["sessionId"].as_str().unwrap()
                ),
                Value::Null
            )
            .await
            .status(),
        404
    );
    assert_eq!(
        Client::new()
            .head(private_url)
            .send()
            .await
            .unwrap()
            .status(),
        404
    );
    assert_eq!(
        admin
            .call(
                Method::GET,
                &format!("/api/v1/items/{private_id}"),
                Value::Null
            )
            .await
            .status(),
        404
    );
    admin
        .json(
            Method::POST,
            "/api/v1/accounts",
            json!({"name":"viewer","adult":false}),
        )
        .await;
    let viewer = Browser::login(&state, &origin, "viewer").await;
    assert_eq!(
        viewer.json(Method::GET, "/api/v1/items", Value::Null).await["items"]
            .as_array()
            .unwrap()
            .len(),
        0
    );
    assert_eq!(
        viewer
            .call(
                Method::POST,
                "/api/v1/protected-libraries/unlock",
                json!({"pin":"12345678"})
            )
            .await
            .status(),
        403
    );
    requests_flow::verify(&admin, &viewer, &state).await;
    let device_authorization = |device_name: &'static str| {
        Client::new()
            .post(format!("{origin}/oauth/device_authorization"))
            .form(&[("client_id", "foxytail-tv"), ("device_name", device_name)])
    };
    let poll = |device_code: &Value| {
        Client::new().post(format!("{origin}/oauth/token")).form(&[
            ("grant_type", "urn:ietf:params:oauth:grant-type:device_code"),
            ("client_id", "foxytail-tv"),
            ("device_code", device_code.as_str().unwrap()),
        ])
    };
    let challenge: Value = device_authorization("Test TV")
        .send()
        .await
        .unwrap()
        .json()
        .await
        .unwrap();
    admin
        .json(
            Method::POST,
            "/api/v1/device-pairings/approve",
            json!({"userCode":challenge["user_code"]}),
        )
        .await;
    let approved: Value = poll(&challenge["device_code"])
        .send()
        .await
        .unwrap()
        .json()
        .await
        .unwrap();
    assert_eq!(approved["token_type"], "Bearer");
    assert_eq!(
        poll(&challenge["device_code"]).send().await.unwrap().status(),
        400
    );
    let token = approved["access_token"].as_str().unwrap();
    let device: Value = Client::new()
        .get(format!("{origin}/api/v1/me"))
        .bearer_auth(token)
        .send()
        .await
        .unwrap()
        .json()
        .await
        .unwrap();
    assert_eq!(device["admin"], false);
    assert_eq!(
        Client::new()
            .put(format!("{origin}/api/v1/settings/protected-pin"))
            .bearer_auth(token)
            .json(&json!({"pin":"87654321"}))
            .send()
            .await
            .unwrap()
            .status(),
        401
    );
    assert_eq!(
        Client::new()
            .get(format!("{origin}/api/v1/integrations"))
            .bearer_auth(token)
            .send()
            .await
            .unwrap()
            .status(),
        403
    );
    let pending: Value = device_authorization("Privilege escalation probe")
        .send()
        .await
        .unwrap()
        .error_for_status()
        .unwrap()
        .json()
        .await
        .unwrap();
    assert_eq!(
        Client::new()
            .post(format!("{origin}/api/v1/device-pairings/approve"))
            .bearer_auth(token)
            .json(&json!({"userCode":pending["user_code"]}))
            .send()
            .await
            .unwrap()
            .status(),
        403
    );
    let unchanged: Value = poll(&pending["device_code"])
        .send()
        .await
        .unwrap()
        .json()
        .await
        .unwrap();
    assert_eq!(unchanged["error"], "authorization_pending");
    assert_eq!(
        admin
            .call(
                Method::DELETE,
                &format!("/api/v1/devices/{}", device["sessionId"].as_str().unwrap()),
                Value::Null
            )
            .await
            .status(),
        204
    );
    assert_eq!(
        Client::new()
            .get(format!("{origin}/api/v1/items"))
            .bearer_auth(token)
            .send()
            .await
            .unwrap()
            .status(),
        401
    );
    let track_id = all["items"]
        .as_array()
        .unwrap()
        .iter()
        .find(|v| v["kind"] == "music")
        .unwrap()["id"]
        .as_str()
        .unwrap();
    let playlist = admin
        .json(
            Method::POST,
            "/api/v1/playlists",
            json!({"name":"Test playlist","definition":{"kind":"manual","items":[track_id]}}),
        )
        .await;
    for ids in [json!([movie_id]), json!([track_id, track_id])] {
        assert_eq!(
            admin
                .call(
                    Method::POST,
                    "/api/v1/playlists",
                    json!({"name":"Invalid playlist", "definition":{"kind":"manual","items":ids}})
                )
                .await
                .status(),
            422
        );
    }
    assert_eq!(
        admin
            .call(
                Method::PUT,
                "/api/v1/music-queues/current",
                json!({"items":[movie_id],"position":0,"repeatMode":"off","shuffle":false,"revision":0})
            )
            .await
            .status(),
        422
    );
    let playlist_path = format!(
        "/api/v1/playlists/{}",
        playlist["id"].as_str().unwrap()
    );
    assert_eq!(
        viewer
            .call(Method::GET, &playlist_path, Value::Null)
            .await
            .status(),
        404
    );
    assert_eq!(
        admin.json(Method::GET, &playlist_path, Value::Null).await["items"]
            .as_array()
            .unwrap()
            .len(),
        1
    );
    let incoming = directory.path().join("incoming");
    let viewer_identity = viewer.json(Method::GET, "/api/v1/me", Value::Null).await;
    let music_library = all["items"].as_array().unwrap().iter().find(|item| item["kind"] == "music").unwrap()["libraryId"].as_str().unwrap();
    let grant_path = format!("/api/v1/libraries/{music_library}/grants");
    for allow in [true, false] {
        assert_eq!(admin.call(Method::PUT, &grant_path, json!({"profileId":viewer_identity["profileId"],"allow":allow})).await.status(), 204);
        if allow {
            assert_eq!(viewer.call(Method::PUT, "/api/v1/music-queues/current", json!({"items":[track_id],"position":0,"repeatMode":"all","shuffle":true,"revision":0})).await.status(), 200);
            let queue = viewer.json(Method::GET, "/api/v1/music-queues/current", Value::Null).await;
            assert_eq!(queue["items"], json!([track_id]));
            assert_eq!(queue["repeatMode"], "all");
            assert_eq!(queue["shuffle"], true);
            let tracks = viewer.json(Method::GET, "/api/v1/music-queues/current/tracks?offset=0&limit=50", Value::Null).await;
            assert_eq!(tracks["revision"], queue["revision"]);
            assert_eq!(tracks["items"][0]["id"], json!(track_id));
            let beyond = viewer.json(Method::GET, "/api/v1/music-queues/current/tracks?offset=1&limit=50", Value::Null).await;
            assert_eq!(beyond["items"], json!([]));
            assert_eq!(viewer.call(Method::GET, "/api/v1/music-queues/current/tracks?offset=0&limit=101", Value::Null).await.status(), 422);
            let rejected=viewer.call(Method::PUT,"/api/v1/music-queues/current",json!({"items":[],"position":0,"repeatMode":"off","shuffle":false,"revision":0})).await;assert_eq!(rejected.status(),409);
            let navigation=viewer.json(Method::POST,"/api/v1/music-queues/navigate",json!({"revision":queue["revision"],"action":{"type":"advance","direction":1,"ended":true}})).await;
            assert_eq!(navigation["itemId"],track_id);assert_eq!(navigation["queue"]["revision"],2);
            let scoped=viewer.client.get(format!("{}/api/v1/music-queues/current",viewer.origin)).header("Cookie",&viewer.cookie).header("X-Foxytail-Profile",Uuid::new_v4().to_string()).send().await.unwrap();assert_eq!(scoped.status(),409);
            let revision=navigation["queue"]["revision"].clone();
            let first=viewer.call(Method::PUT,"/api/v1/music-queues/current",json!({"items":[track_id],"position":0,"repeatMode":"off","shuffle":false,"revision":revision}));
            let second=viewer.call(Method::POST,"/api/v1/music-queues/navigate",json!({"revision":revision,"action":{"type":"repeat","mode":"one"}}));
            let (first,second)=tokio::join!(first,second);let mut statuses=[first.status().as_u16(),second.status().as_u16()];statuses.sort();assert_eq!(statuses,[200,409]);
            let music=viewer.json(Method::POST,"/api/v1/playback-sessions",json!({"itemId":track_id,"capabilities":caps,"musicOnly":true})).await;
            let music_session=music["sessionId"].as_str().unwrap();
            assert_eq!(viewer.call(Method::POST,"/api/v1/playback-sessions",json!({"itemId":movie_id,"capabilities":caps,"musicOnly":true})).await.status(),404);
            sqlx::query("UPDATE libraries SET protected=true WHERE id=$1").bind(music_library.parse::<Uuid>().unwrap()).execute(&state.db).await.unwrap();
            assert_eq!(viewer.client.get(music["mediaUrl"].as_str().unwrap()).send().await.unwrap().status(),404);
            assert_eq!(viewer.call(Method::POST,&format!("/api/v1/playback-sessions/{music_session}/renew"),Value::Null).await.status(),404);
            sqlx::query("UPDATE libraries SET protected=false WHERE id=$1").bind(music_library.parse::<Uuid>().unwrap()).execute(&state.db).await.unwrap();
            assert_eq!(viewer.call(Method::DELETE,&format!("/api/v1/playback-sessions/{music_session}"),Value::Null).await.status(),204);

        } else {
            let queue = viewer.json(Method::GET, "/api/v1/music-queues/current", Value::Null).await;
            assert_eq!(queue["items"], json!([]));
            assert_eq!(queue["position"], 0);
            let tracks = viewer.json(Method::GET, "/api/v1/music-queues/current/tracks?offset=0&limit=50", Value::Null).await;
            assert_eq!(tracks["items"], json!([]));
        }
    }
    assert_eq!(viewer.call(Method::PUT, "/api/v1/music-queues/current", json!({"items":[],"position":1,"repeatMode":"off","shuffle":false,"revision":0})).await.status(), 422);
    let managed = directory.path().join("managed");
    tokio::fs::create_dir(&incoming).await.unwrap();
    tokio::fs::create_dir(&managed).await.unwrap();
    let downloaded = incoming.join("Imported Movie.mkv");
    assert!(
        tokio::process::Command::new(&state.config.ffmpeg)
            .args(["-hide_banner", "-loglevel", "error", "-nostdin", "-i"])
            .arg(movies.join("Synthetic Movie.mp4"))
            .args(["-c:v", "copy", "-c:a", "flac"])
            .arg(&downloaded)
            .status()
            .await
            .unwrap()
            .success()
    );
    let managed_library = admin
        .json(
            Method::POST,
            "/api/v1/libraries",
            json!({"name":"Managed","roots":[{"folder":managed}]}),
        )
        .await;
    assert!(job_dispatch::run_next(&state).await.unwrap());
    let import = admin
        .json(
            Method::POST,
            "/api/v1/imports",
            json!({"libraryId":managed_library["id"],"source":downloaded}),
        )
        .await;
    assert!(job_dispatch::run_next(&state).await.unwrap());
    let published: String = sqlx::query_scalar("SELECT state FROM import_journal WHERE id=$1")
        .bind(Uuid::parse_str(import["id"].as_str().unwrap()).unwrap())
        .fetch_one(&state.db)
        .await
        .unwrap();
    assert_eq!(published, "published");
    assert!(downloaded.exists());
    assert_eq!(
        jobs::fingerprint(&downloaded).await.unwrap(),
        jobs::fingerprint(&managed.join("Movies").join("TV").join("Imported Movie.mkv"))
            .await
            .unwrap()
    );
    let imported = admin
        .json(Method::GET, "/api/v1/items?query=Imported", Value::Null)
        .await;
    let audio_convert = admin
        .json(
            Method::POST,
            "/api/v1/playback-sessions",
            json!({"itemId":imported["items"][0]["id"],"capabilities":caps}),
        )
        .await;
    assert_eq!(audio_convert["plan"]["mode"], "audio-transcode");
    assert_eq!(audio_convert["plan"]["videoCodec"], "h264");
    assert!(jobs::run_one(&state, jobs::Workload::Playback).await.unwrap());
    let old_count: i64 = sqlx::query_scalar("SELECT count(*) FROM items")
        .fetch_one(&state.db)
        .await
        .unwrap();
    let exhausted = Uuid::new_v4();
    sqlx::query("INSERT INTO jobs(id,kind,payload,idempotency_key,state,attempts,lease_until) VALUES($1,'scan','{}',$2,'running',5,now()-interval '1 minute')").bind(exhausted).bind(format!("exhausted:{exhausted}")).execute(&state.db).await.unwrap();
    assert!(!job_dispatch::run_next(&state).await.unwrap());
    assert_eq!(
        sqlx::query_scalar::<_, String>("SELECT state FROM jobs WHERE id=$1")
            .bind(exhausted)
            .fetch_one(&state.db)
            .await
            .unwrap(),
        "failed"
    );
    let mut capacity = state.db.begin().await.unwrap();
    sqlx::query("SELECT pg_advisory_xact_lock(hashtextextended($1,0))")
        .bind(format!("foxytail:{}:Background", state.config.schema))
        .execute(&mut *capacity)
        .await
        .unwrap();
    let queued = jobs::enqueue(
        &state,
        "scan",
        json!({"libraryId":managed_library["id"]}),
        "capacity-regression".into(),
    )
    .await
    .unwrap();
    assert!(!job_dispatch::run_next(&state).await.unwrap());
    assert_eq!(
        sqlx::query_scalar::<_, String>("SELECT state FROM jobs WHERE id=$1")
            .bind(queued)
            .fetch_one(&state.db)
            .await
            .unwrap(),
        "queued"
    );
    capacity.commit().await.unwrap();
    assert!(job_dispatch::run_next(&state).await.unwrap());
    let library: Uuid = sqlx::query_scalar("SELECT id FROM libraries WHERE name='Movies'")
        .fetch_one(&state.db)
        .await
        .unwrap();
    jobs::scan_library(&state, library).await.unwrap();
    assert_eq!(
        sqlx::query_scalar::<_, i64>("SELECT count(*) FROM items")
            .fetch_one(&state.db)
            .await
            .unwrap(),
        old_count
    );
    tokio::fs::rename(&movies, directory.path().join("unmounted"))
        .await
        .unwrap();
    jobs::scan_library(&state, library).await.unwrap();
    assert_eq!(
        sqlx::query_scalar::<_, i64>("SELECT count(*) FROM items")
            .fetch_one(&state.db)
            .await
            .unwrap(),
        old_count
    );
    let mut redis = state.redis.clone();
    admin
        .json(
            Method::POST,
            "/api/v1/accounts",
            json!({"name":"kids","adult":false,"child":true}),
        )
        .await;
    let child = Browser::login(&state, &origin, "kids").await;
    let identity = child.json(Method::GET, "/api/v1/me", Value::Null).await;
    assert_eq!(identity["admin"], false);
    assert_eq!(identity["child"], true);
    assert_eq!(identity["unlocked"], false);
    assert_eq!(
        child
            .call(Method::GET, "/api/v1/featured-titles?kind=movie", Value::Null)
            .await
            .status(),
        403
    );
    assert_eq!(
        child
            .call(
                Method::POST,
                "/api/v1/accounts",
                json!({"name":"escalation","adult":true})
            )
            .await
            .status(),
        403
    );
    let pong: String = redis::cmd("PING").query_async(&mut redis).await.unwrap();
    assert_eq!(pong, "PONG");
    }).catch_unwind().await;
    server.abort();
    tokio::time::sleep(Duration::from_millis(20)).await;
    sqlx::query(sqlx::AssertSqlSafe(format!("DROP SCHEMA {schema} CASCADE")))
        .execute(&state.db)
        .await
        .unwrap();
    state.db.close().await;
    if let Err(panic) = outcome {
        std::panic::resume_unwind(panic);
    }
}
