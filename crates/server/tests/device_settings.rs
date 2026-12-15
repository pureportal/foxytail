#[path = "support/browser.rs"]
mod browser;
#[path = "support/server.rs"]
mod server;

use futures_util::FutureExt;
use media_server::{
    AppState,
    auth::{self, AccountInput},
    config::Config,
    jobs,
};
use reqwest::{Client, Method};
use serde_json::{Value, json};
use uuid::Uuid;

const PIN: &str = "4711";

async fn member(state: &AppState, username: &str, admin: bool, child: bool) -> (Uuid, Uuid) {
    let account = auth::insert_account(
        state,
        AccountInput {
            name: username.into(),
            admin,
            adult: !child,
            child,
            birth_year: child.then_some(2018),
            rating_offset: 0,
        },
    )
    .await
    .unwrap();
    let profile = sqlx::query_scalar("SELECT id FROM profiles WHERE account_id=$1")
        .bind(account)
        .fetch_one(&state.db)
        .await
        .unwrap();
    (account, profile)
}

async fn expect(
    client: &Client,
    origin: &str,
    token: &str,
    method: Method,
    path: &str,
    body: Value,
    status: u16,
) -> Value {
    let mut request = client
        .request(method, format!("{origin}{path}"))
        .bearer_auth(token);
    if !body.is_null() {
        request = request.json(&body);
    }
    let response = request.send().await.unwrap();
    let code = response.status().as_u16();
    let text = response.text().await.unwrap();
    assert_eq!(code, status, "{path}: {text}");
    serde_json::from_str(&text).unwrap_or(Value::Null)
}

fn playback(buffer_behind: u32) -> Value {
    json!({
        "autoplay_next": true,
        "skip_intros": false,
        "max_quality": 0,
        "subtitle_size": 100,
        "subtitle_position": "bottom",
        "subtitle_style": "system",
        "subtitle_color": "white",
        "subtitle_font": "sans-serif",
        "buffer_ahead": 30,
        "buffer_behind": buffer_behind
    })
}

#[tokio::test]
#[ignore = "Uses configured PostgreSQL/Redis and an isolated schema"]
async fn administrators_and_approved_viewers_configure_paired_devices() {
    dotenvy::dotenv().ok();
    let directory = tempfile::tempdir().unwrap();
    let mut config = Config::load().unwrap();
    config.schema = format!("test_{}", Uuid::new_v4().simple());
    config.data_root = directory.path().into();
    config.local_http = true;
    let schema = config.schema.clone();
    let state = media_server::connect(config, true).await.unwrap();
    let (state, origin, task) = server::serve(state).await;
    let outcome = std::panic::AssertUnwindSafe(async {
        let client = Client::new();
        let owner = member(&state, "owner", true, false).await;
        let bea = member(&state, "bea", false, false).await;
        let kid = member(&state, "kid", false, true).await;
        let pin = browser::sign_in(&state, owner.0)
            .await
            .sign(client.put(format!("{origin}/api/v1/protected/pin")))
            .json(&json!({"pin": PIN}))
            .send()
            .await
            .unwrap();
        assert_eq!(pin.status(), 204);
        let (owner_browser, _) = auth::new_session(&state, owner.0, owner.1, "Browser", false)
            .await
            .unwrap();
        let (bea_browser, _) = auth::new_session(&state, bea.0, bea.1, "Browser", false)
            .await
            .unwrap();
        let (tv, identity) = auth::new_session(&state, owner.0, owner.1, "Living room", true)
            .await
            .unwrap();
        sqlx::query("UPDATE sessions SET shared=true,locked=true WHERE id=$1")
            .bind(identity.session_id)
            .execute(&state.db)
            .await
            .unwrap();
        sqlx::query(
            "INSERT INTO shared_device_viewers(session_id,account_id) SELECT $1,unnest($2::uuid[])",
        )
        .bind(identity.session_id)
        .bind([owner.0, kid.0])
        .execute(&state.db)
        .await
        .unwrap();
        let watching = expect(
            &client,
            &origin,
            &tv,
            Method::PUT,
            "/api/v1/auth/session/viewers",
            json!({"accounts": [kid.0]}),
            200,
        )
        .await;
        assert_eq!(watching["device_settings"], "unavailable");

        let current = "/api/v1/device/settings";
        expect(
            &client,
            &origin,
            &owner_browser,
            Method::GET,
            current,
            Value::Null,
            403,
        )
        .await;
        assert!(
            expect(
                &client,
                &origin,
                &tv,
                Method::GET,
                current,
                Value::Null,
                200
            )
            .await
            .is_null()
        );
        let report = |settings: Value| json!({"platform": "android_tv", "settings": settings});
        let reported = expect(
            &client,
            &origin,
            &tv,
            Method::PUT,
            current,
            report(json!({"playback": playback(30), "updates": {"automatic": true}})),
            200,
        )
        .await;
        assert_eq!(reported["revision"], 1);
        expect(
            &client,
            &origin,
            &tv,
            Method::PUT,
            current,
            report(json!({"playback": playback(0)})),
            403,
        )
        .await;
        expect(
            &client,
            &origin,
            &tv,
            Method::POST,
            "/api/v1/auth/approve",
            json!({"pin": PIN}),
            403,
        )
        .await;

        let remote = format!("/api/v1/devices/{}/settings", identity.session_id);
        let devices = expect(
            &client,
            &origin,
            &owner_browser,
            Method::GET,
            "/api/v1/devices",
            Value::Null,
            200,
        )
        .await;
        let listed = devices
            .as_array()
            .unwrap()
            .iter()
            .find(|device| device["id"] == identity.session_id.to_string())
            .unwrap();
        assert_eq!(listed["settings"], "android_tv");
        expect(
            &client,
            &origin,
            &bea_browser,
            Method::GET,
            &remote,
            Value::Null,
            403,
        )
        .await;
        expect(
            &client,
            &origin,
            &owner_browser,
            Method::PUT,
            &remote,
            json!({"offline": {"quality": "original", "wifi_only": true, "smart_downloads": true}}),
            400,
        )
        .await;
        sqlx::query("UPDATE device_settings SET buffer_limited_at=now() WHERE session_id=$1")
            .bind(identity.session_id)
            .execute(&state.db)
            .await
            .unwrap();
        assert_eq!(
            expect(
                &client,
                &origin,
                &owner_browser,
                Method::GET,
                &remote,
                Value::Null,
                200
            )
            .await["buffer_limited"],
            true
        );
        let changed = expect(
            &client,
            &origin,
            &owner_browser,
            Method::PUT,
            &remote,
            json!({"playback": playback(0)}),
            200,
        )
        .await;
        assert_eq!(changed["revision"], 2);
        assert_eq!(changed["buffer_limited"], false);
        assert_eq!(changed["settings"]["playback"]["buffer_behind"], 0);
        assert_eq!(changed["settings"]["updates"]["automatic"], true);
        assert_eq!(
            expect(
                &client,
                &origin,
                &tv,
                Method::GET,
                current,
                Value::Null,
                200
            )
            .await["revision"],
            2
        );

        let watching = expect(
            &client,
            &origin,
            &tv,
            Method::PUT,
            "/api/v1/auth/session/viewers",
            json!({"accounts": [owner.0]}),
            200,
        )
        .await;
        assert_eq!(watching["device_settings"], "locked");
        expect(
            &client,
            &origin,
            &tv,
            Method::PUT,
            current,
            report(json!({"playback": playback(60)})),
            403,
        )
        .await;
        expect(
            &client,
            &origin,
            &tv,
            Method::POST,
            "/api/v1/auth/approve",
            json!({"pin": PIN}),
            200,
        )
        .await;
        let approved = expect(
            &client,
            &origin,
            &tv,
            Method::GET,
            "/api/v1/auth/me",
            Value::Null,
            200,
        )
        .await;
        assert_eq!(approved["device_settings"], "open");
        assert_eq!(approved["settings_approved"], false);
        let saved = expect(
            &client,
            &origin,
            &tv,
            Method::PUT,
            current,
            report(json!({"playback": playback(60)})),
            200,
        )
        .await;
        assert_eq!(saved["revision"], 3);
    })
    .catch_unwind()
    .await;
    drop(task);
    sqlx::query(sqlx::AssertSqlSafe(format!("DROP SCHEMA {schema} CASCADE")))
        .execute(&state.db)
        .await
        .unwrap();
    state.db.close().await;
    if let Err(error) = outcome {
        std::panic::resume_unwind(error);
    }
}

#[tokio::test]
#[ignore = "Uses configured PostgreSQL, Redis and FFmpeg in an isolated schema"]
async fn stalls_caused_by_keep_behind_flag_the_paired_device() {
    dotenvy::dotenv().ok();
    let directory = tempfile::tempdir().unwrap();
    let mut config = Config::load().unwrap();
    config.schema = format!("test_{}", Uuid::new_v4().simple());
    config.data_root = directory.path().into();
    config.library_roots = vec![directory.path().into()];
    config.local_http = true;
    let schema = config.schema.clone();
    let state = media_server::connect(config, true).await.unwrap();
    let (state, origin, task) = server::serve(state).await;
    let outcome = std::panic::AssertUnwindSafe(async {
        let client = Client::new();
        let owner = member(&state, "owner", true, false).await;
        let (browser, _) = auth::new_session(&state, owner.0, owner.1, "Browser", false)
            .await
            .unwrap();
        let (tv, _) = auth::new_session(&state, owner.0, owner.1, "Living room", true)
            .await
            .unwrap();
        let root = directory.path().join("movies");
        tokio::fs::create_dir_all(&root).await.unwrap();
        assert!(
            tokio::process::Command::new(&state.config.ffmpeg)
                .args([
                    "-hide_banner",
                    "-loglevel",
                    "error",
                    "-y",
                    "-f",
                    "lavfi",
                    "-i",
                    "testsrc2=size=64x64:rate=10:duration=4",
                    "-c:v",
                    "libx264",
                ])
                .arg(root.join("Stall Test (2020).mp4"))
                .status()
                .await
                .unwrap()
                .success()
        );
        let library = expect(
            &client,
            &origin,
            &browser,
            Method::POST,
            "/api/v1/libraries",
            json!({"name": "Movies", "folders": [{"kind": "movie", "path": root}]}),
            200,
        )
        .await;
        jobs::scan_library(&state, library["id"].as_str().unwrap().parse().unwrap())
            .await
            .unwrap();
        let items = expect(
            &client,
            &origin,
            &browser,
            Method::GET,
            &format!("/api/v1/items?library_id={}", library["id"].as_str().unwrap()),
            Value::Null,
            200,
        )
        .await;
        let item = items["items"][0]["id"].clone();
        let current = "/api/v1/device/settings";
        let stall = |behind: u32, sequence: u32, revision: Value| {
            let (client, origin, tv, item) = (&client, &origin, &tv, &item);
            async move {
                expect(
                    client,
                    origin,
                    tv,
                    Method::PUT,
                    current,
                    json!({"platform": "android_tv", "settings": {"playback": playback(behind)}}),
                    200,
                )
                .await;
                let session = expect(
                    client,
                    origin,
                    tv,
                    Method::POST,
                    "/api/v1/playback/sessions",
                    json!({"item_id": item, "capabilities": {"containers": ["mp4"], "video_codecs": ["h264"], "audio_codecs": []}}),
                    200,
                )
                .await;
                let progress = expect(
                    client,
                    origin,
                    tv,
                    Method::POST,
                    &format!(
                        "/api/v1/playback/sessions/{}/progress",
                        session["session_id"].as_str().unwrap()
                    ),
                    json!({"position": 1, "duration": 4, "sequence": sequence, "revision": revision, "telemetry": {"stalls": 1, "buffer_limited_stalls": 1}}),
                    200,
                )
                .await;
                let saved = expect(client, origin, tv, Method::GET, current, Value::Null, 200).await;
                (saved["buffer_limited"].as_bool().unwrap(), progress["revision"].clone())
            }
        };
        let (flagged, revision) = stall(0, 1, json!(0)).await;
        assert!(!flagged);
        let (flagged, _) = stall(30, 1, revision).await;
        assert!(flagged);
    })
    .catch_unwind()
    .await;
    drop(task);
    sqlx::query(sqlx::AssertSqlSafe(format!("DROP SCHEMA {schema} CASCADE")))
        .execute(&state.db)
        .await
        .unwrap();
    state.db.close().await;
    if let Err(error) = outcome {
        std::panic::resume_unwind(error);
    }
}
