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
use std::{
    fs::FileTimes,
    path::Path,
    sync::Arc,
    time::{Duration, UNIX_EPOCH},
};
use uuid::Uuid;

async fn call(origin: &str, token: &str, method: Method, route: &str, body: Value) -> Response {
    Client::new()
        .request(method, format!("{origin}{route}"))
        .bearer_auth(token)
        .json(&body)
        .send()
        .await
        .unwrap()
}

fn modified(path: &Path, time: std::time::SystemTime) {
    std::fs::OpenOptions::new()
        .write(true)
        .open(path)
        .unwrap()
        .set_times(FileTimes::new().set_modified(time))
        .unwrap();
}

async fn session(origin: &str, token: &str, item: Uuid) -> Value {
    let response=call(origin,token,Method::POST,"/api/v1/playback/sessions",json!({"item_id":item,"music_only":true,"capabilities":{"containers":["flac"],"audio_codecs":["flac"],"video_codecs":[]}})).await;
    assert_eq!(response.status(), 200);
    response.json().await.unwrap()
}

async fn record(state: &AppState, item: Uuid) -> (Uuid, String, String, Value) {
    sqlx::query_as("SELECT id,fingerprint,file_revision,probe FROM media_files WHERE item_id=$1")
        .bind(item)
        .fetch_one(&state.db)
        .await
        .unwrap()
}

#[tokio::test]
#[ignore = "Uses configured PostgreSQL, Redis and FFmpeg in an isolated schema"]
async fn revision_scans_detect_changes_preserve_item_state_and_invalidate_stale_playback() {
    dotenvy::dotenv().ok();
    let mut config = Config::load().unwrap();
    config.schema = format!("test_{}", Uuid::new_v4().simple());
    let schema = config.schema.clone();
    let temporary = tempfile::tempdir().unwrap();
    let root = tokio::fs::canonicalize(temporary.path()).await.unwrap();
    let media_root = root.join("music");
    let library_root = media_root.join("Music");
    tokio::fs::create_dir_all(&library_root).await.unwrap();
    config.data_root = root.clone();
    config.library_roots = vec![root.clone()];
    config.artwork_root = "artwork".into();
    config.local_http = true;
    let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
    let origin = format!("http://{}", listener.local_addr().unwrap());
    config.public_url = Some(origin.parse().unwrap());
    let state = media_server::connect(config, true).await.unwrap();
    let account = auth::insert_account(
        &state,
        AccountInput {
            name: None,
            child: false,
            birth_year: None,
            rating_offset: 0,
            username: "revision-owner".into(),
            password: Uuid::new_v4().simple().to_string(),
            admin: true,
            adult: true,
        },
    )
    .await
    .unwrap();
    let profile = sqlx::query_scalar("SELECT id FROM profiles WHERE account_id=$1")
        .bind(account)
        .fetch_one(&state.db)
        .await
        .unwrap();
    let (token, _) = auth::new_session(&state, account, profile, "File revision test", false)
        .await
        .unwrap();
    let server = tokio::spawn(
        axum::serve(
            listener,
            media_server::router(state.clone()).into_make_service(),
        )
        .into_future(),
    );
    let outcome=std::panic::AssertUnwindSafe(async {
        let path=library_root.join("Track.flac");
        assert!(tokio::process::Command::new(&state.config.ffmpeg)
            .args(["-hide_banner","-loglevel","error","-f","lavfi","-i","sine=duration=1","-c:a","flac","-metadata","title=First track"])
            .arg(&path).status().await.unwrap().success());
        let time=UNIX_EPOCH+Duration::from_secs(1_700_000_000)+Duration::from_millis(100);
        modified(&path,time);
        tokio::fs::write(library_root.join("Track.txt"),"Original verse").await.unwrap();
        let response=call(&origin,&token,Method::POST,"/api/v1/libraries",json!({"name":"Precise revisions","roots":[{"folder":media_root}]})).await;
        assert_eq!(response.status(),200);
        let library:Uuid=response.json::<Value>().await.unwrap()["id"].as_str().unwrap().parse().unwrap();
        for _ in 0..2 { assert!(job_dispatch::run_next(&state).await.unwrap()); }
        let item:Uuid=sqlx::query_scalar("SELECT id FROM items WHERE library_id=$1").bind(library).fetch_one(&state.db).await.unwrap();
        let original=record(&state,item).await;
        assert_eq!(original.3["format"]["tags"]["title"],"First track");
        sqlx::query("INSERT INTO favorites(profile_id,item_id) VALUES($1,$2)").bind(profile).bind(item).execute(&state.db).await.unwrap();
        sqlx::query("INSERT INTO progress(profile_id,item_id,position,duration,watched,revision) VALUES($1,$2,0.25,1,true,10)").bind(profile).bind(item).execute(&state.db).await.unwrap();
        let first=session(&origin,&token,item).await;
        let old_url=first["media_url"].as_str().unwrap();
        let old=Client::new().get(old_url).send().await.unwrap();
        assert_eq!(old.status(),200);
        let etag=old.headers()["etag"].clone();
        let original_bytes=old.bytes().await.unwrap();
        let mut no_probe=state.clone();
        let mut configuration=(*state.config).clone();
        configuration.ffprobe=root.join("missing-probe").to_string_lossy().into_owned();
        no_probe.config=Arc::new(configuration);
        jobs::scan_library(&no_probe,library).await.unwrap();
        assert_eq!(record(&state,item).await,original);
        let precise=time+Duration::from_millis(100);
        modified(&path,precise);
        jobs::scan_library(&state,library).await.unwrap();
        let metadata_only=record(&state,item).await;
        assert_eq!(metadata_only.0,original.0);
        assert_ne!(metadata_only.1,original.1);
        assert_eq!(metadata_only.3,original.3);
        assert_ne!(metadata_only.2,original.2);
        assert_eq!(Client::new().get(old_url).send().await.unwrap().status(),404);
        let refreshed=session(&origin,&token,item).await;
        let refreshed_url=refreshed["media_url"].as_str().unwrap();
        let changed_etag=Client::new().get(refreshed_url).header("If-None-Match",&etag).header("If-Range",&etag).header("Range","bytes=0-15").send().await.unwrap();
        assert_eq!(changed_etag.status(),200);
        assert_ne!(changed_etag.headers()["etag"],etag);
        assert_eq!(changed_etag.bytes().await.unwrap(),original_bytes);
        let mut edited=original_bytes.to_vec();
        let tag=edited.windows(11).position(|value| value==b"First track").unwrap();
        edited[tag..tag+11].copy_from_slice(b"Other track");
        tokio::fs::write(&path,&edited).await.unwrap();
        modified(&path,precise);
        assert_eq!(tokio::fs::metadata(&path).await.unwrap().modified().unwrap(),precise);
        assert_eq!(Client::new().head(refreshed_url).send().await.unwrap().status(),409);
        assert_eq!(Client::new().get(old_url).send().await.unwrap().status(),404);
        let pending:bool=sqlx::query_scalar("SELECT EXISTS(SELECT 1 FROM jobs WHERE idempotency_key=$1 AND state='queued')").bind(format!("scan:{library}")).fetch_one(&state.db).await.unwrap();
        assert!(pending);
        jobs::scan_library(&state,library).await.unwrap();
        let revised=record(&state,item).await;
        assert_eq!(revised.0,original.0);
        assert_ne!(revised.1,original.1);
        assert_ne!(revised.2,metadata_only.2);
        assert_eq!(revised.3["format"]["tags"]["title"],"Other track");
        assert_eq!(Client::new().head(old_url).send().await.unwrap().status(),404);
        let saved:(f64,bool,i64,bool)=sqlx::query_as("SELECT position,watched,revision,EXISTS(SELECT 1 FROM favorites WHERE profile_id=$1 AND item_id=$2) FROM progress WHERE profile_id=$1 AND item_id=$2").bind(profile).bind(item).fetch_one(&state.db).await.unwrap();
        assert_eq!(saved,(0.25,true,10,true));
        let second=session(&origin,&token,item).await;
        let url=second["media_url"].as_str().unwrap();
        let delivered=Client::new().get(url).send().await.unwrap();
        assert_eq!(delivered.status(),200);
        assert_eq!(delivered.bytes().await.unwrap().as_ref(),edited.as_slice());
        let replacement=root.join("replacement.flac");
        tokio::fs::write(&replacement,&edited).await.unwrap();
        modified(&replacement,precise);
        tokio::fs::rename(&replacement,&path).await.unwrap();
        assert_eq!(Client::new().get(url).header("Range","bytes=0-15").send().await.unwrap().status(),409);
        jobs::scan_library(&state,library).await.unwrap();
        let replaced=record(&state,item).await;
        assert_eq!(replaced.0,revised.0);
        assert_ne!(replaced.1,revised.1);
        assert_ne!(replaced.2,revised.2);
        assert_eq!(Client::new().get(url).send().await.unwrap().status(),404);
        let replacement_session=session(&origin,&token,item).await;
        let valid=Client::new().get(replacement_session["media_url"].as_str().unwrap()).send().await.unwrap();
        assert_eq!(valid.status(),200);
        assert_eq!(valid.bytes().await.unwrap().as_ref(),edited.as_slice());
        let after=tokio::fs::read(&path).await.unwrap();
        assert_eq!(after,edited);
        #[cfg(windows)]
        {
            use std::os::windows::fs::OpenOptionsExt;
            let locked_path = library_root.join("A-locked.flac");
            let readable_path = library_root.join("B-readable.flac");
            tokio::fs::write(&locked_path, &edited).await.unwrap();
            tokio::fs::write(&readable_path, &edited).await.unwrap();
            let locked = std::fs::OpenOptions::new().read(true).share_mode(0).open(&locked_path).unwrap();
            assert!(jobs::scan_library(&state, library).await.is_err());
            let available: i64 = sqlx::query_scalar("SELECT count(*) FROM media_files WHERE available")
                .fetch_one(&state.db).await.unwrap();
            assert_eq!(available, 2, "An unreadable file must not prevent other files from being indexed");
            drop(locked);
            jobs::scan_library(&state, library).await.unwrap();
            let available: i64 = sqlx::query_scalar("SELECT count(*) FROM media_files WHERE available")
                .fetch_one(&state.db).await.unwrap();
            assert_eq!(available, 3);
        }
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
