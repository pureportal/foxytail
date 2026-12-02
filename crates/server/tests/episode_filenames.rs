#[path = "support/job_dispatch.rs"]
mod job_dispatch;

#[path = "support/jobs.rs"]
mod queued;

#[path = "support/server.rs"]
mod server;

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

struct Api {
    client: Client,
    origin: String,
    token: String,
}

impl Api {
    async fn call(&self, method: Method, path: &str, body: Value) -> reqwest::Response {
        self.client
            .request(method, format!("{}{path}", self.origin))
            .bearer_auth(&self.token)
            .json(&body)
            .send()
            .await
            .unwrap()
    }

    async fn get(&self, path: &str) -> Value {
        let response = self.call(Method::GET, path, Value::Null).await;
        assert_eq!(response.status(), 200);
        response.json().await.unwrap()
    }
}

async fn video(state: &AppState, path: &Path) {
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
                "testsrc2=size=128x72:rate=10:duration=1",
                "-c:v",
                "libx264",
                "-pix_fmt",
                "yuv420p",
                "-movflags",
                "+faststart"
            ])
            .arg(path)
            .status()
            .await
            .unwrap()
            .success()
    );
}

async fn library(state: &AppState, root: &Path, kind: &str) -> Uuid {
    tokio::fs::create_dir_all(root).await.unwrap();
    let root = tokio::fs::canonicalize(root).await.unwrap();
    let id = Uuid::new_v4();
    sqlx::query("WITH library AS (INSERT INTO libraries(id,name) VALUES($1,$2) RETURNING id) INSERT INTO library_folders(id,library_id,kind,path,section,root) SELECT gen_random_uuid(),id,$2,$3,(CASE $2 WHEN 'movie' THEN 'movies/tv' WHEN 'series' THEN 'series/tv' WHEN 'anime' THEN 'series/anime' WHEN 'music' THEN 'music' WHEN 'book' THEN 'books/books' WHEN 'children' THEN 'books/children' WHEN 'comic' THEN 'books/comics' WHEN 'manga' THEN 'books/manga' END),$3 FROM library")
        .bind(id)
        .bind(kind)
        .bind(root.to_str().unwrap())
        .execute(&state.db)
        .await
        .unwrap();
    id
}

async fn verify_catalog(state: &AppState, api: &Api, original: &Path, root: &Path, kind: &str) {
    let id = library(state, root, kind).await;
    tokio::fs::write(
        root.join("tvshow.nfo"),
        "<tvshow><title>Filename series</title><uniqueid type='tmdb'>7001</uniqueid></tvshow>",
    )
    .await
    .unwrap();
    let filename = if kind == "anime" {
        "Series - 012-013 [1080p].mp4"
    } else {
        "Series.S01E02E03.mp4"
    };
    tokio::fs::copy(original, root.join(filename))
        .await
        .unwrap();
    let overridden = root.join("Series.S01E04.mp4");
    tokio::fs::copy(original, &overridden).await.unwrap();
    tokio::fs::write(overridden.with_extension("nfo"),
        "<episodedetails><title>Explicit special</title><season>0</season><episode>7</episode></episodedetails>")
        .await.unwrap();
    let partial = root.join("Series.S02E05.mp4");
    tokio::fs::copy(original, &partial).await.unwrap();
    tokio::fs::write(
        partial.with_extension("nfo"),
        "<episodedetails><title>Incomplete numbering</title><season>3</season></episodedetails>",
    )
    .await
    .unwrap();
    jobs::scan_library(state, id).await.unwrap();
    let series = api
        .get(&format!("/api/v1/television/series?library_id={id}"))
        .await;
    assert_eq!(series["items"].as_array().unwrap().len(), 1);
    let series_id = series["items"][0]["id"].as_str().unwrap();
    let episodes = api
        .get(&format!("/api/v1/television/series/{series_id}/episodes"))
        .await;
    assert_eq!(
        episodes["items"].as_array().unwrap().len(),
        if kind == "anime" { 2 } else { 3 },
        "{kind}: {episodes}"
    );
    let details: Vec<(String, Value, Value)> = sqlx::query_as(
        "SELECT title,metadata,metadata_provenance FROM items WHERE library_id=$1 ORDER BY title",
    )
    .bind(id)
    .fetch_all(&state.db)
    .await
    .unwrap();
    let combined = details
        .iter()
        .find(|(_, metadata, _)| {
            metadata["episode_numbers"] == json!([2, 3])
                || metadata["absolute_episode_numbers"] == json!([12, 13])
        })
        .unwrap();
    let field = if kind == "anime" {
        "absolute_episode_numbers"
    } else {
        "episode_numbers"
    };
    assert_eq!(combined.2[field]["source"], "file");
    let special = details
        .iter()
        .find(|(title, _, _)| title == "Explicit special")
        .unwrap();
    assert_eq!(special.1["season"], 0);
    assert_eq!(special.1["episode_numbers"], json!([7]));
    assert_eq!(special.2["episode_numbers"]["source"], "nfo");
    let reviews = api.get("/api/v1/television/reviews").await;
    assert!(
        reviews["items"]
            .as_array()
            .unwrap()
            .iter()
            .any(|review| review["item"]["library_id"] == id.to_string()
                && review["item"]["title"] == "Incomplete numbering")
    );
    jobs::scan_library(state, id).await.unwrap();
    assert_eq!(
        api.get(&format!("/api/v1/television/series/{series_id}/episodes"))
            .await["items"],
        episodes["items"]
    );
}

async fn verify_import(
    state: &AppState,
    api: &Api,
    profile: Uuid,
    integration: Uuid,
    incoming: &Path,
    original: &Path,
    kind: &str,
) {
    let destination = state.config.data_root.join(format!("import-{kind}"));
    let library = library(state, &destination, kind).await;
    let acquisition = Uuid::new_v4();
    let request = Uuid::new_v4();
    let folder = format!("foxytail-{acquisition}");
    let source = incoming.join(&folder);
    tokio::fs::create_dir(&source).await.unwrap();
    let absolute = kind == "anime";
    let filename = if absolute {
        "Anime - 012-013 [1080p].mp4"
    } else {
        "Series.S01E01E02.mp4"
    };
    let source_file = source.join(filename);
    tokio::fs::copy(original, &source_file).await.unwrap();
    let provider = if absolute { "anilist" } else { "tmdb" };
    let entity = if absolute { "anime" } else { "tv" };
    let snapshot = json!({"provider":provider,"reference":{"entity":entity,"id":"7002","locale":"en-US"},
        "fields":{"title":"Imported series"},"external_ids":{format!("{provider}:{entity}"):{"entity":entity,"id":"7002"}},
        "fetched_at":chrono::Utc::now(),"attribution":"Fixture provider"});
    let scope = if absolute {
        json!({"type":"title"})
    } else {
        json!({"type":"season","season":1})
    };
    sqlx::query("INSERT INTO requests(id,profile_id,kind,title,status,scope,source_metadata) VALUES($1,$2,$3,'Imported series','validating',$4,$5)")
        .bind(request).bind(profile).bind(kind).bind(scope).bind(snapshot).execute(&state.db).await.unwrap();
    for episode in if absolute { [12, 13] } else { [1, 2] } {
        sqlx::query("INSERT INTO request_episodes(request_id,season,episode) VALUES($1,$2,$3)")
            .bind(request)
            .bind(if absolute { 0i32 } else { 1 })
            .bind(episode)
            .execute(&state.db)
            .await
            .unwrap();
    }
    sqlx::query("INSERT INTO acquisitions(id,request_id,integration_id,library_id,fingerprint,download_id,status,source_directory) VALUES($1,$2,$3,$4,$5,$5,'validating',$6)")
        .bind(acquisition).bind(request).bind(integration).bind(library).bind(acquisition.to_string())
        .bind(format!("/downloads/{folder}")).execute(&state.db).await.unwrap();
    let action = format!("/api/v1/integrations/{integration}/action");
    let start = api
        .call(
            Method::POST,
            &action,
            json!({"action":"import","download_id":acquisition}),
        )
        .await;
    assert_eq!(start.status(), 200);
    queued::run(state, &format!("acquisition_import:{acquisition}")).await;
    let detail = api.get(&format!("/api/v1/requests/{request}")).await;
    assert_eq!(detail["request"]["status"], "needs_attention");
    assert_eq!(detail["request"]["reason"], "import_identity_review");
    let manifest: Value =
        sqlx::query_scalar("SELECT details->'import_manifest' FROM acquisitions WHERE id=$1")
            .bind(acquisition)
            .fetch_one(&state.db)
            .await
            .unwrap();
    let review = api
        .get(&format!(
            "/api/v1/integrations/{integration}/downloads/{acquisition}/import-review"
        ))
        .await;
    assert_eq!(review["files"][0]["claims"]["episodes"], json!([]));
    assert_eq!(review["files"][0]["claims"]["absolute_episodes"], json!([]));
    let numbers = if absolute {
        json!([12, 13])
    } else {
        json!([1, 2])
    };
    assert_eq!(
        review["files"][0]["numbering_hint"][if absolute {
            "absolute_episodes"
        } else {
            "episodes"
        }],
        numbers
    );
    assert_eq!(
        review["manifest_hash"],
        security::digest(&json!({"manifest":manifest,"revision":0}).to_string())
    );
    assert_eq!(
        manifest,
        sqlx::query_scalar::<_, Value>(
            "SELECT details->'import_manifest' FROM acquisitions WHERE id=$1"
        )
        .bind(acquisition)
        .fetch_one(&state.db)
        .await
        .unwrap()
    );
    let mut confirmation = json!({"manifest_hash":review["manifest_hash"],"identity_confirmed":false,
        "files":[{"file_index":0,"season":if absolute { Value::Null } else { json!(1) },"episodes":numbers}]});
    assert_eq!(
        api.call(
            Method::POST,
            &action,
            json!({"action":"import","download_id":acquisition,"confirmation":confirmation})
        )
        .await
        .status(),
        409
    );
    confirmation["identity_confirmed"] = json!(true);
    assert_eq!(
        api.call(
            Method::POST,
            &action,
            json!({"action":"import","download_id":acquisition,"confirmation":confirmation})
        )
        .await
        .status(),
        200
    );
    queued::run(state, &format!("acquisition_import:{acquisition}")).await;
    let detail = api.get(&format!("/api/v1/requests/{request}")).await;
    assert_eq!(detail["request"]["status"], "available", "{detail}");
    let mappings: Vec<Option<Uuid>> =
        sqlx::query_scalar("SELECT item_id FROM request_episode_items WHERE request_id=$1")
            .bind(request)
            .fetch_all(&state.db)
            .await
            .unwrap();
    assert_eq!(mappings.len(), 2);
    assert!(mappings[0].is_some() && mappings[0] == mappings[1]);
    let file: String =
        sqlx::query_scalar("SELECT path FROM media_files WHERE item_id=$1 AND available")
            .bind(mappings[0])
            .fetch_one(&state.db)
            .await
            .unwrap();
    assert_eq!(
        jobs::fingerprint(&source_file).await.unwrap(),
        jobs::fingerprint(Path::new(&file)).await.unwrap()
    );
    let started = api
        .call(
            Method::POST,
            "/api/v1/playback/sessions",
            json!({"item_id":mappings[0],
        "capabilities":{"containers":["mp4"],"video_codecs":["h264"],"audio_codecs":["aac"]}}),
        )
        .await;
    assert_eq!(started.status(), 200);
    let session: Value = started.json().await.unwrap();
    let served = api
        .client
        .get(session["media_url"].as_str().unwrap())
        .send()
        .await
        .unwrap();
    assert_eq!(served.status(), 200);
    assert_eq!(
        served.bytes().await.unwrap().as_ref(),
        tokio::fs::read(&source_file).await.unwrap()
    );
}

#[tokio::test]
#[ignore = "Uses configured PostgreSQL/Redis and actual FFmpeg media in an isolated schema"]
async fn filename_catalog_numbering_and_confirmed_imports_preserve_sources_and_identity() {
    dotenvy::dotenv().ok();
    let root = tempfile::tempdir().unwrap();
    let mut config = Config::load().unwrap();
    config.schema = format!("test_{}", Uuid::new_v4().simple());
    config.data_root = root.path().into();
    config.local_http = true;
    let schema = config.schema.clone();
    let state = media_server::connect(config, true).await.unwrap();
    let (state, origin, task) = server::serve(state).await;
    let outcome = std::panic::AssertUnwindSafe(async {
        let account = auth::insert_account(&state, AccountInput { name: None, child: false, birth_year: None, rating_offset: 0, username:"filename-admin".into(),
            password:security::token(), adult:true, admin:true }).await.unwrap();
        let profile = sqlx::query_scalar("SELECT id FROM profiles WHERE account_id=$1")
            .bind(account).fetch_one(&state.db).await.unwrap();
        let (token, _) = auth::new_session(&state, account, profile, "Filename checks", false).await.unwrap();
        let api = Api { client:Client::new(), origin, token };
        let original = root.path().join("original.mp4");
        video(&state, &original).await;
        for kind in ["series", "anime"] {
            verify_catalog(&state, &api, &original, &root.path().join(format!("catalog-{kind}")), kind).await;
        }
        let incoming = root.path().join("incoming");
        tokio::fs::create_dir(&incoming).await.unwrap();
        let integration = Uuid::new_v4();
        sqlx::query("INSERT INTO integrations(id,kind,name,base_url,encrypted_secret,options) VALUES($1,'sabnzbd','Filename imports','http://127.0.0.1:9',$2,$3)")
            .bind(integration).bind(security::encrypt("fixture", &state.config.master_key).unwrap())
            .bind(json!({"download_path":{"remote_root":"/downloads","local_root":incoming}}))
            .execute(&state.db).await.unwrap();
        for kind in ["series", "anime"] {
            verify_import(&state, &api, profile, integration, &incoming, &original, kind).await;
        }
    }).catch_unwind().await;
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
