use futures_util::FutureExt;
use media_server::{
    AppState,
    auth::{self, AccountInput},
    config::Config,
    jobs,
};
use reqwest::{Client, Method, Response};
use serde_json::{Value, json};
use uuid::Uuid;

struct Browser {
    client: Client,
    origin: String,
    cookie: String,
    identity: Value,
}
impl Browser {
    async fn login(origin: &str) -> Self {
        let client = Client::new();
        let response = client
            .post(format!("{origin}/api/v1/auth/login"))
            .json(&json!({"username":"queue-admin","password":"Queue integration password"}))
            .send()
            .await
            .unwrap();
        assert_eq!(response.status(), 200);
        let cookie = response.headers()["set-cookie"]
            .to_str()
            .unwrap()
            .split(';')
            .next()
            .unwrap()
            .to_owned();
        Self {
            client,
            origin: origin.into(),
            cookie,
            identity: response.json().await.unwrap(),
        }
    }
    async fn call(&self, method: Method, path: &str, body: Value) -> Response {
        self.client
            .request(method, format!("{}{path}", self.origin))
            .header("Cookie", &self.cookie)
            .header("X-CSRF-Token", self.identity["csrf"].as_str().unwrap())
            .json(&body)
            .send()
            .await
            .unwrap()
    }
    async fn value(&self, method: Method, path: &str, body: Value) -> Value {
        let response = self.call(method, path, body).await;
        let status = response.status();
        let value: Value = response.json().await.unwrap();
        assert_eq!(status, 200, "{path}: {value}");
        value
    }
}
fn control(playback: &Value) -> Value {
    json!({"queue_id":playback["queue"]["id"],"revision":playback["queue"]["revision"],"lease_id":playback["lease_id"]})
}
async fn attach(browser: &Browser, playback: &mut Value) -> Value {
    let session = browser.value(Method::POST,"/api/v1/playback/sessions",json!({"item_id":playback["item_id"],"capabilities":{"containers":["mp4"],"video_codecs":["h264"],"audio_codecs":[]}})).await;
    playback["queue"] = browser
        .value(
            Method::POST,
            "/api/v1/television/queue/attach",
            json!({"control":control(playback),"playback_session_id":session["session_id"]}),
        )
        .await;
    session
}
async fn fixture(
    state: &AppState,
    browser: &Browser,
    root: &std::path::Path,
) -> (Value, Value, String) {
    let series = root.join("Series").join("TV");
    tokio::fs::create_dir_all(&series).await.unwrap();
    let file = series.join("combined.mp4");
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
                "libx264"
            ])
            .arg(&file)
            .status()
            .await
            .unwrap()
            .success()
    );
    let fingerprint = jobs::fingerprint(&file).await.unwrap();
    tokio::fs::copy(&file, series.join("third.mp4"))
        .await
        .unwrap();
    tokio::fs::write(
        series.join("tvshow.nfo"),
        "<tvshow><title>Queue series</title></tvshow>",
    )
    .await
    .unwrap();
    tokio::fs::write(series.join("combined.nfo"),"<episodedetails><title>Combined</title><season>1</season><episode>1</episode><episode>2</episode></episodedetails>").await.unwrap();
    tokio::fs::write(series.join("third.nfo"),"<episodedetails><title>Third</title><season>1</season><episode>3</episode></episodedetails>").await.unwrap();
    let library = browser
        .value(
            Method::POST,
            "/api/v1/libraries",
            json!({"name":"Queue TV","roots":[{"folder":root}]}),
        )
        .await;
    jobs::scan_library(state, library["id"].as_str().unwrap().parse().unwrap())
        .await
        .unwrap();
    let page = browser
        .value(Method::GET, "/api/v1/television/series", Value::Null)
        .await;
    (library, page["items"][0].clone(), fingerprint)
}

#[tokio::test]
#[ignore = "Uses configured PostgreSQL, Redis and FFmpeg in an isolated schema"]
async fn durable_video_queue_completion_takeover_gaps_and_privacy() {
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
    auth::insert_account(
        &state,
        AccountInput {
            name: None,
            child: false,
            birth_year: None,
            rating_offset: 0,
            username: "queue-admin".into(),
            password: "Queue integration password".into(),
            admin: true,
            adult: true,
        },
    )
    .await
    .unwrap();
    let server_state = state.clone();
    let server = tokio::spawn(async move {
        axum::serve(listener, media_server::router(server_state))
            .await
            .unwrap();
    });
    let outcome = std::panic::AssertUnwindSafe(async {
        let browser = Browser::login(&origin).await;
        let media = directory.path().join("series");
        let (library,series,fingerprint) = fixture(&state,&browser,&media).await;
        let root = media.join("Series").join("TV");
        let series_id = series["id"].as_str().unwrap();
        let route = format!("/api/v1/television/series/{series_id}");
        let queue_route = "/api/v1/television/queue";
        assert_eq!(browser.call(Method::PUT,&format!("{route}/expected"),json!({"revision":0,"episodes":[{"season":1,"number":4,"title":"Missing fourth","air_date":"2100-01-01"}]})).await.status(),204);
        let queue = browser.value(Method::PUT,queue_route,json!({"revision":0,"series_id":series_id,"order":"aired"})).await;
        assert_eq!(queue["total"],4);
        assert_eq!(queue["status"],"ready");
        assert_eq!(queue["current"]["number"],1);
        assert_eq!(browser.call(Method::PUT,queue_route,json!({"revision":0,"series_id":series_id})).await.status(),409);
        let mut playback = browser.value(Method::POST,&format!("{queue_route}/claim"),json!({"queue_id":queue["id"],"revision":queue["revision"]})).await;
        let old_control = control(&playback);
        assert_eq!(browser.call(Method::POST,&format!("{queue_route}/navigate"),json!({"control":old_control,"direction":-1,"completed":false})).await.status(),409);
        assert_eq!(browser.call(Method::POST,&format!("{queue_route}/navigate"),json!({"control":control(&playback),"direction":1,"completed":true})).await.status(),409);
        let old_session = attach(&browser,&mut playback).await;
        let takeover = Browser::login(&origin).await;
        let mut replacement = takeover.value(Method::POST,&format!("{queue_route}/claim"),json!({"queue_id":playback["queue"]["id"],"revision":playback["queue"]["revision"]})).await;
        assert_ne!(replacement["lease_id"],playback["lease_id"]);
        assert_eq!(browser.client.get(old_session["media_url"].as_str().unwrap()).send().await.unwrap().status(),404);
        assert_eq!(browser.call(Method::POST,&format!("{queue_route}/navigate"),json!({"control":control(&playback),"direction":1,"completed":false})).await.status(),409);
        let session = attach(&takeover,&mut replacement).await;
        let progress_route = format!("/api/v1/playback/sessions/{}/progress",session["session_id"].as_str().unwrap());
        let saved = takeover.value(Method::POST,&progress_route,json!({"position":1,"duration":4,"sequence":1,"revision":0})).await;
        assert_eq!(takeover.call(Method::POST,&format!("{queue_route}/navigate"),json!({"control":control(&replacement),"direction":1,"completed":true})).await.status(),409);
        let saved = takeover.value(Method::POST,&progress_route,json!({"position":4,"duration":4,"sequence":2,"revision":saved["revision"]})).await;
        let other = takeover.value(Method::POST,"/api/v1/playback/sessions",json!({"item_id":replacement["item_id"],"capabilities":{"containers":["mp4"],"video_codecs":["h264"],"audio_codecs":[]}})).await;
        let changed = takeover.value(Method::POST,&format!("/api/v1/playback/sessions/{}/progress",other["session_id"].as_str().unwrap()),json!({"position":4,"duration":4,"sequence":1,"revision":saved["revision"]})).await;
        assert_eq!(takeover.call(Method::POST,&format!("{queue_route}/navigate"),json!({"control":control(&replacement),"direction":1,"completed":true})).await.status(),409);
        takeover.value(Method::POST,&progress_route,json!({"position":4,"duration":4,"sequence":3,"revision":changed["revision"]})).await;
        let third = takeover.value(Method::POST,&format!("{queue_route}/navigate"),json!({"control":control(&replacement),"direction":1,"completed":true})).await;
        assert_eq!(third["queue"]["current"]["number"],3);
        assert_eq!(third["queue"]["position"],2);
        let catalog = takeover.value(Method::GET,&format!("{route}/episodes"),Value::Null).await;
        assert_eq!(catalog["items"][0]["watched"],true);
        assert_eq!(catalog["items"][1]["watched"],true);
        assert_eq!(catalog["items"][2]["watched"],false);
        let mut third = third;
        let session = attach(&takeover,&mut third).await;
        takeover.value(Method::POST,&format!("/api/v1/playback/sessions/{}/progress",session["session_id"].as_str().unwrap()),json!({"position":4,"duration":4,"sequence":1,"revision":0})).await;
        let original_bytes = tokio::fs::read(root.join("combined.mp4")).await.unwrap();
        let mut changed_bytes = original_bytes.clone();
        changed_bytes.push(0);
        tokio::fs::write(root.join("third.mp4"),changed_bytes).await.unwrap();
        assert_eq!(takeover.call(Method::POST,&format!("{queue_route}/navigate"),json!({"control":control(&third),"direction":1,"completed":true})).await.status(),409);
        tokio::fs::write(root.join("third.mp4"),original_bytes).await.unwrap();
        jobs::scan_library(&state,library["id"].as_str().unwrap().parse().unwrap()).await.unwrap();
        let blocked = takeover.value(Method::POST,&format!("{queue_route}/navigate"),json!({"control":control(&third),"direction":1,"completed":true})).await;
        assert_eq!(blocked["queue"]["status"],"blocked");
        assert_eq!(blocked["queue"]["reason"],"episode_unavailable");
        assert!(blocked["item_id"].is_null());
        assert_eq!(blocked["queue"]["current"]["title"],"Missing fourth");
        let restored = browser.value(Method::GET,queue_route,Value::Null).await;
        assert_eq!(restored["position"],3);
        let order = browser.value(Method::POST,&format!("{route}/orders"),json!({"name":"Queue order","revision":0,"entries":[{"id":null,"season":1,"number":1,"special":false,"episode_ids":[catalog["items"][3]["id"]]}]})).await;
        let ordered = browser.value(Method::PUT,queue_route,json!({"revision":restored["revision"],"series_id":series_id,"order_id":order["id"],"order_revision":1})).await;
        assert_eq!(ordered["total"],1);
        let order_route = format!("/api/v1/television/orders/{}",order["id"].as_str().unwrap());
        let mut definition = browser.value(Method::GET,&order_route,Value::Null).await;
        definition["name"] = json!("Changed order");
        assert_eq!(browser.call(Method::PUT,&order_route,definition).await.status(),204);
        let pinned = browser.value(Method::GET,queue_route,Value::Null).await;
        assert_eq!(pinned["reason"],"order_changed");
        assert_eq!(browser.call(Method::POST,&format!("{queue_route}/claim"),json!({"queue_id":ordered["id"],"revision":ordered["revision"]})).await.status(),409);
        assert_eq!(browser.call(Method::DELETE,&order_route,Value::Null).await.status(),409);
        browser.value(Method::PUT,queue_route,json!({"revision":pinned["revision"],"series_id":series_id,"order":"aired"})).await;
        assert_eq!(browser.call(Method::DELETE,&order_route,Value::Null).await.status(),204);
        let library_id: Uuid = library["id"].as_str().unwrap().parse().unwrap();
        sqlx::query("UPDATE libraries SET protected=true WHERE id=$1").bind(library_id).execute(&state.db).await.unwrap();
        let hidden = browser.value(Method::GET,queue_route,Value::Null).await;
        assert_eq!(hidden["status"],"idle");
        assert!(hidden["id"].is_null());
        assert!(hidden["series"].is_null());
        assert!(hidden["current"].is_null());
        assert_eq!(jobs::fingerprint(&root.join("combined.mp4")).await.unwrap(),fingerprint);
        sqlx::query("DELETE FROM playback_sessions").execute(&state.db).await.unwrap();
        sqlx::query("DELETE FROM libraries WHERE id=$1").bind(library_id).execute(&state.db).await.unwrap();
    }).catch_unwind().await;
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
