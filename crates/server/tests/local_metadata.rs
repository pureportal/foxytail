use futures_util::FutureExt;
use media_server::{
    auth::{self, AccountInput},
    config::Config,
    jobs,
};
use reqwest::{Client, Method};
use serde_json::{Value, json};
use std::sync::Arc;
use uuid::Uuid;

#[tokio::test]
#[ignore = "Uses configured PostgreSQL, Redis and FFmpeg in an isolated schema"]
async fn local_metadata_rescans_overrides_history_and_protected_access() {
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
            name: None,
            child: false,
            birth_year: None,
            rating_offset: 0,
            username: "admin".into(),
            password: "Metadata test password".into(),
            adult: true,
            admin: true,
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
        let login = client.post(format!("{origin}/api/v1/auth/login")).json(&json!({"username":"admin","password":"Metadata test password"})).send().await.unwrap();
        assert_eq!(login.status(), 200);
        let cookie = login.headers()["set-cookie"].to_str().unwrap().split(';').next().unwrap().to_owned();
        let identity: Value = login.json().await.unwrap();
        let call = |method, path: String, body: Value| client.request(method, format!("{origin}{path}")).header("Cookie", &cookie).header("X-CSRF-Token", identity["csrf"].as_str().unwrap()).json(&body).send();
        let path = directory.path().join("track.flac");
        assert!(tokio::process::Command::new(&state.config.ffmpeg).args(["-hide_banner","-loglevel","error","-y","-f","lavfi","-i","sine=frequency=440:duration=1","-c:a","flac","-metadata","title=Embedded Track","-metadata","album=Embedded Album"]).arg(&path).status().await.unwrap().success());
        let nfo = path.with_extension("nfo");
        tokio::fs::write(&nfo, "<song><title>NFO Track</title><album>Local Album</album><uniqueid type='musicbrainz'>local-recording</uniqueid></song>").await.unwrap();
        let library = Uuid::new_v4();
        sqlx::query("WITH library AS (INSERT INTO libraries(id,name) VALUES($1,'Music') RETURNING id) INSERT INTO library_folders(id,library_id,kind,path,section,root) SELECT gen_random_uuid(),id,'music',$2,'music',$2 FROM library").bind(library).bind(directory.path().to_string_lossy().as_ref()).execute(&state.db).await.unwrap();
        jobs::scan_library(&state, library).await.unwrap();
        let item: Uuid = sqlx::query_scalar("SELECT id FROM items WHERE library_id=$1").bind(library).fetch_one(&state.db).await.unwrap();
        let route = format!("/api/v1/items/{item}/metadata");
        let metadata: Value = call(Method::GET, route.clone(), Value::Null).await.unwrap().json().await.unwrap();
        assert_eq!(metadata["title"], "NFO Track");
        assert_eq!(metadata["metadata"]["album"], "Local Album");
        assert_eq!(metadata["provenance"]["album"]["source"], "nfo");
        assert_eq!(metadata["external_ids"]["musicbrainz:recording"]["entity"], "recording");
        let count: i64 = sqlx::query_scalar("SELECT count(*) FROM metadata_history WHERE item_id=$1").bind(item).fetch_one(&state.db).await.unwrap();
        let mut cached = state.clone();
        let mut cached_config = (*state.config).clone();
        cached_config.ffprobe = "foxytail-test-missing-ffprobe".into();
        cached.config = Arc::new(cached_config);
        jobs::scan_library(&cached, library).await.unwrap();
        assert_eq!(sqlx::query_scalar::<_, i64>("SELECT count(*) FROM metadata_history WHERE item_id=$1").bind(item).fetch_one(&state.db).await.unwrap(), count);
        tokio::fs::write(&nfo, "<song><title>Updated NFO</title><album>Updated Album</album><uniqueid type='musicbrainz'>before-edit</uniqueid></song>").await.unwrap();
        jobs::scan_library(&cached, library).await.unwrap();
        let updated: Value = call(Method::GET, route.clone(), Value::Null).await.unwrap().json().await.unwrap();
        assert_eq!(updated["title"], "Updated NFO");
        assert_eq!(updated["metadata"]["album"], "Updated Album");
        let response = call(Method::PATCH, format!("/api/v1/items/{item}"), json!({"title":"Manual title","metadata":{"album":"Manual album"},"locked_fields":["title","album"]})).await.unwrap();
        assert_eq!(response.status(), 204);
        tokio::fs::write(&nfo, "<song><title>Conflicting NFO</title><album>Conflicting Album</album><genre>Jazz</genre><uniqueid type='musicbrainz'>after-edit</uniqueid></song>").await.unwrap();
        jobs::scan_library(&cached, library).await.unwrap();
        let manual: Value = call(Method::GET, route.clone(), Value::Null).await.unwrap().json().await.unwrap();
        assert_eq!(manual["title"], "Manual title");
        assert_eq!(manual["metadata"]["album"], "Manual album");
        assert_eq!(manual["metadata"]["genres"], json!(["Jazz"]));
        assert_eq!(manual["external_ids"]["musicbrainz:recording"]["id"], "after-edit");
        let history: Value = call(Method::GET, format!("{route}/history"), Value::Null).await.unwrap().json().await.unwrap();
        let revision = history.as_array().unwrap().iter().find(|entry| entry["previous"]["title"] == "Updated NFO").unwrap()["id"].as_i64().unwrap();
        assert_eq!(call(Method::POST, format!("{route}/history/{revision}/restore"), Value::Null).await.unwrap().status(), 204);
        jobs::scan_library(&cached, library).await.unwrap();
        let restored: Value = call(Method::GET, route.clone(), Value::Null).await.unwrap().json().await.unwrap();
        assert_eq!(restored["title"], "Updated NFO");
        assert_eq!(restored["metadata"]["album"], "Updated Album");
        assert_eq!(restored["external_ids"]["musicbrainz:recording"]["id"], "before-edit");
        tokio::fs::write(&nfo, "<song><title>Next refresh</title><uniqueid type='musicbrainz'>after-restore</uniqueid></song>").await.unwrap();
        jobs::scan_library(&cached, library).await.unwrap();
        let preserved: Value = call(Method::GET, route.clone(), Value::Null).await.unwrap().json().await.unwrap();
        assert_eq!(preserved["external_ids"]["musicbrainz:recording"]["id"], "before-edit");
        assert_eq!(call(Method::PATCH, format!("/api/v1/items/{item}"), json!({"title":"Bad metadata","metadata":{},"locked_fields":["../path"]})).await.unwrap().status(), 400);
        sqlx::query("UPDATE libraries SET protected=true WHERE id=$1").bind(library).execute(&state.db).await.unwrap();
        for suffix in ["", "/history"] { assert_eq!(call(Method::GET, format!("{route}{suffix}"), Value::Null).await.unwrap().status(), 404); }
        assert_eq!(call(Method::POST, format!("{route}/history/{revision}/restore"), Value::Null).await.unwrap().status(), 404);
        tokio::fs::write(&nfo, "<!DOCTYPE song [<!ENTITY secret SYSTEM 'file:///secret'>]><song><title>&secret;</title></song>").await.unwrap();
        jobs::scan_library(&cached, library).await.unwrap();
        assert_eq!(sqlx::query_scalar::<_, String>("SELECT title FROM items WHERE id=$1").bind(item).fetch_one(&state.db).await.unwrap(), "Updated NFO");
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
