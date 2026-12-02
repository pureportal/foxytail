#[path = "support/job_dispatch.rs"]
mod job_dispatch;

use futures_util::FutureExt;
use media_server::{
    AppState,
    auth::{self, AccountInput},
    config::Config,
    jobs, security,
};
use reqwest::{Client, Method};
use serde_json::{Value, json};
use std::path::Path;
use uuid::Uuid;

struct Browser {
    client: Client,
    origin: String,
    cookie: String,
    csrf: String,
}

impl Browser {
    async fn request(&self, method: Method, path: &str, body: Value) -> reqwest::Response {
        self.client
            .request(method, format!("{}{path}", self.origin))
            .header("Cookie", &self.cookie)
            .header("X-CSRF-Token", &self.csrf)
            .json(&body)
            .send()
            .await
            .unwrap()
    }
}

async fn acquisition(
    state: &AppState,
    profile: Uuid,
    integration: Uuid,
    library: Uuid,
    source: &str,
) -> (Uuid, Uuid) {
    let request = Uuid::new_v4();
    let id = Uuid::new_v4();
    sqlx::query("INSERT INTO requests(id,profile_id,kind,title,status) VALUES($1,$2,'movie','Caption import','validating')")
        .bind(request).bind(profile).execute(&state.db).await.unwrap();
    sqlx::query("INSERT INTO acquisitions(id,request_id,integration_id,library_id,fingerprint,download_id,status,source_directory) VALUES($1,$2,$3,$4,$5,$5,'validating',$6)")
        .bind(id).bind(request).bind(integration).bind(library).bind(id.to_string()).bind(source).execute(&state.db).await.unwrap();
    (id, request)
}

async fn movie(state: &AppState, path: &Path) {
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
                "testsrc2=size=128x128:rate=24:duration=3",
                "-c:v",
                "libx264",
                "-pix_fmt",
                "yuv420p",
                "-movflags",
                "+faststart",
            ])
            .arg(path)
            .status()
            .await
            .unwrap()
            .success()
    );
}

#[tokio::test]
#[ignore = "Uses configured PostgreSQL, Redis and FFmpeg in an isolated schema"]
async fn acquired_captions_are_manifest_bound_recoverable_and_protected() {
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
    let password = Uuid::new_v4().to_string();
    auth::insert_account(
        &state,
        AccountInput {
            name: None,
            child: false,
            birth_year: None,
            rating_offset: 0,
            username: "admin".into(),
            password: password.clone(),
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
        let client = Client::new();
        let login = client.post(format!("{origin}/api/v1/auth/login")).json(&json!({"username":"admin","password":password})).send().await.unwrap();
        let cookie = login.headers()["set-cookie"].to_str().unwrap().split(';').next().unwrap().to_owned();
        let identity: Value = login.json().await.unwrap();
        let profile: Uuid = serde_json::from_value(identity["profile_id"].clone()).unwrap();
        let browser = Browser { client: client.clone(), origin, cookie, csrf: identity["csrf"].as_str().unwrap().into() };
        let incoming = directory.path().join("downloads");
        let root = directory.path().join("movies");
        tokio::fs::create_dir(&incoming).await.unwrap();
        tokio::fs::create_dir(&root).await.unwrap();
        let incoming = jobs::safe_path(directory.path(), &incoming).await.unwrap();
        let root = jobs::safe_path(directory.path(), &root).await.unwrap();
        let library = Uuid::new_v4();
        sqlx::query("WITH library AS (INSERT INTO libraries(id,name) VALUES($1,'Movies') RETURNING id) INSERT INTO library_folders(id,library_id,kind,path,section,root) SELECT gen_random_uuid(),id,'movie',$2,'movies/tv',$2 FROM library").bind(library).bind(root.to_str().unwrap()).execute(&state.db).await.unwrap();
        let integration = Uuid::new_v4();
        sqlx::query("INSERT INTO integrations(id,kind,name,base_url,encrypted_secret,options) VALUES($1,'sabnzbd','Caption fixture','http://127.0.0.1:9',$2,$3)")
            .bind(integration).bind(security::encrypt("test", &state.config.master_key).unwrap())
            .bind(json!({"download_path":{"remote_root":"/downloads","local_root":incoming}})).execute(&state.db).await.unwrap();
        let (id, request) = acquisition(&state, profile, integration, library, "/downloads/placeholder").await;
        let folder = format!("foxytail-{id}");
        let source = incoming.join(&folder);
        let target = root.join(&folder);
        tokio::fs::create_dir(&source).await.unwrap();
        tokio::fs::create_dir(&target).await.unwrap();
        sqlx::query("UPDATE acquisitions SET source_directory=$2 WHERE id=$1").bind(id).bind(format!("/downloads/{folder}")).execute(&state.db).await.unwrap();
        movie(&state, &source.join("Film.mp4")).await;
        tokio::fs::copy(source.join("Film.mp4"), source.join("Film.Part.mp4")).await.unwrap();
        let srt = "1\n00:00:00,000 --> 00:00:03,000\nImported caption\n";
        let vtt = "WEBVTT\n\npositioned\n00:00:00.000 --> 00:00:03.000 line:20%\n<i>Imported VTT</i>\n\n";
        for (name, text) in [("Film.en.forced.srt", srt), ("Film.es.vtt", vtt), ("Film.Part.en.srt", srt), ("Orphan.srt", srt), ("Film.ja.ass", "[Script Info]\n"), ("Film.font.ttf", "Untrusted font"), ("Film.invalid.vtt", "WEBVTT\n\nSTYLE\n::cue{color:red}\n\n")] {
            tokio::fs::write(source.join(name), text).await.unwrap();
        }
        tokio::fs::write(source.join("Film.invalid.srt"), [0xff, 0xfe]).await.unwrap();
        std::fs::File::create(source.join("Film.large.srt")).unwrap().set_len(8 * 1024 * 1024 + 1).unwrap();
        tokio::fs::write(target.join("Film.en.forced.srt"), "Retain this conflicting file").await.unwrap();
        let original = jobs::fingerprint(&source.join("Film.mp4")).await.unwrap();
        let caption_hash = jobs::fingerprint(&source.join("Film.en.forced.srt")).await.unwrap();
        assert!(media_server::acquisition_import::run(&state, id).await.is_err());
        assert_eq!(tokio::fs::read_to_string(target.join("Film.en.forced.srt")).await.unwrap(), "Retain this conflicting file");
        let route = format!("/api/v1/integrations/{integration}/downloads/{id}/import-review");
        let response = browser.request(Method::GET, &route, Value::Null).await;
        assert_eq!(response.status(), 200);
        let review: Value = response.json().await.unwrap();
        let film = review["files"].as_array().unwrap().iter().find(|file| file["path"] == "Film.mp4").unwrap();
        assert_eq!(film["subtitles"].as_array().unwrap().len(), 2);
        assert_eq!(film["subtitles"][0]["fingerprint"], caption_hash);
        let part = review["files"].as_array().unwrap().iter().find(|file| file["path"] == "Film.Part.mp4").unwrap();
        assert_eq!(part["subtitles"][0]["path"], "Film.Part.en.srt");
        tokio::fs::write(source.join("Film.en.forced.srt"), srt.replace("Imported", "Changed")).await.unwrap();
        assert!(media_server::acquisition_import::run(&state, id).await.is_err());
        tokio::fs::write(source.join("Film.en.forced.srt"), srt).await.unwrap();
        tokio::fs::remove_file(target.join("Film.en.forced.srt")).await.unwrap();
        let confirmation = json!({"manifest_hash":review["manifest_hash"],"identity_confirmed":true,"files":review["files"].as_array().unwrap().iter().rev().map(|file| json!({"file_index":file["file_index"],"season":null,"episodes":[]})).collect::<Vec<_>>()});
        let mut changed_selection = confirmation.clone();
        changed_selection["files"].as_array_mut().unwrap().pop();
        assert_eq!(browser.request(Method::POST, &format!("/api/v1/integrations/{integration}/action"), json!({"action":"import","download_id":id,"confirmation":changed_selection})).await.status(), 409);
        assert_eq!(browser.request(Method::POST, &format!("/api/v1/integrations/{integration}/action"), json!({"action":"import","download_id":id,"confirmation":confirmation})).await.status(), 200);
        assert!(job_dispatch::run_next(&state).await.unwrap());
        assert_eq!(sqlx::query_scalar::<_, String>("SELECT status FROM requests WHERE id=$1").bind(request).fetch_one(&state.db).await.unwrap(), "available");
        assert_eq!(sqlx::query_scalar::<_, i64>("SELECT count(*) FROM import_journal WHERE acquisition_id=$1 AND state='published'").bind(id).fetch_one(&state.db).await.unwrap(), 5);
        assert_eq!(jobs::fingerprint(&target.join("Film.mp4")).await.unwrap(), original);
        assert_eq!(jobs::fingerprint(&source.join("Film.mp4")).await.unwrap(), original);
        assert_eq!(jobs::fingerprint(&target.join("Film.en.forced.srt")).await.unwrap(), caption_hash);
        for excluded in ["Orphan.srt", "Film.ja.ass", "Film.font.ttf", "Film.invalid.vtt", "Film.invalid.srt", "Film.large.srt"] { assert!(!target.join(excluded).exists()); }
        media_server::acquisition_import::run(&state, id).await.unwrap();
        assert_eq!(sqlx::query_scalar::<_, i64>("SELECT count(*) FROM import_journal WHERE acquisition_id=$1").bind(id).fetch_one(&state.db).await.unwrap(), 5);
        let item: Uuid = sqlx::query_scalar("SELECT item_id FROM media_files WHERE path=$1").bind(target.join("Film.mp4").to_str().unwrap()).fetch_one(&state.db).await.unwrap();
        let tracks: Value = browser.request(Method::GET, &format!("/api/v1/items/{item}/tracks"), Value::Null).await.json().await.unwrap();
        assert_eq!(tracks[0]["sidecars"].as_array().unwrap().len(), 2);
        let session: Value = browser.request(Method::POST, "/api/v1/playback/sessions", json!({"item_id":item,"file_id":tracks[0]["file_id"],"subtitle_file_id":tracks[0]["sidecars"][0]["id"],"capabilities":{"containers":["mp4"],"video_codecs":["h264"],"audio_codecs":[]}})).await.json().await.unwrap();
        assert!(jobs::run_one(&state, jobs::Workload::Subtitles).await.unwrap());
        let caption = session["subtitle_url"].as_str().unwrap();
        let delivered = client.get(caption).send().await.unwrap();
        assert_eq!(delivered.status(), 200);
        assert!(delivered.text().await.unwrap().contains("Imported caption"));
        sqlx::query("UPDATE libraries SET protected=true WHERE id=$1").bind(library).execute(&state.db).await.unwrap();
        for method in [Method::GET, Method::HEAD] { assert_eq!(client.request(method, caption).send().await.unwrap().status(), 404); }
        assert_eq!(browser.request(Method::GET, &format!("/api/v1/items/{item}/tracks"), Value::Null).await.status(), 404);
        sqlx::query("UPDATE libraries SET protected=false WHERE id=$1").bind(library).execute(&state.db).await.unwrap();
        let (single, _) = acquisition(&state, profile, integration, library, "/downloads/placeholder").await;
        let single_folder = format!("foxytail-{single}");
        let single_source = incoming.join(&single_folder);
        tokio::fs::create_dir(&single_source).await.unwrap();
        for name in ["Film.mp4", "Film.Part.mp4", "Film.en.forced.srt", "Film.Part.en.srt"] { tokio::fs::copy(source.join(name), single_source.join(name)).await.unwrap(); }
        sqlx::query("UPDATE acquisitions SET source_directory=$2 WHERE id=$1").bind(single).bind(format!("/downloads/{single_folder}/Film.Part.mp4")).execute(&state.db).await.unwrap();
        media_server::acquisition_import::run(&state, single).await.unwrap();
        assert_eq!(sqlx::query_scalar::<_, i64>("SELECT count(*) FROM import_journal WHERE acquisition_id=$1 AND state='published'").bind(single).fetch_one(&state.db).await.unwrap(), 2);
        assert!(!root.join(&single_folder).join("Film.en.forced.srt").exists());
        assert!(!root.join(&single_folder).join("Film.mp4").exists());
        let (bounded, _) = acquisition(&state, profile, integration, library, "/downloads/placeholder").await;
        let bounded_folder = format!("foxytail-{bounded}");
        let bounded_source = incoming.join(&bounded_folder);
        tokio::fs::create_dir(&bounded_source).await.unwrap();
        tokio::fs::copy(source.join("Film.mp4"), bounded_source.join("Film.mp4")).await.unwrap();
        for index in 0..33 { tokio::fs::write(bounded_source.join(format!("Film.{index}.srt")), srt).await.unwrap(); }
        sqlx::query("UPDATE acquisitions SET source_directory=$2 WHERE id=$1").bind(bounded).bind(format!("/downloads/{bounded_folder}")).execute(&state.db).await.unwrap();
        assert!(media_server::acquisition_import::run(&state, bounded).await.is_err());
        assert!(!root.join(&bounded_folder).exists());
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
