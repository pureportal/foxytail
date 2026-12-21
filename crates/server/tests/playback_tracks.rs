#[path = "support/browser.rs"]
mod browser;
use futures_util::FutureExt;
use media_server::{
    auth::{self, AccountInput},
    config::Config,
    jobs,
};
use reqwest::{Client, Method};
use serde_json::{Value, json};
use uuid::Uuid;

#[tokio::test]
#[ignore = "Uses configured PostgreSQL, Redis and FFmpeg in an isolated schema"]
async fn selected_tracks_remux_and_protected_subtitle_authorization() {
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
    let server_state = state.clone();
    let server = tokio::spawn(async move {
        axum::serve(listener, media_server::router(server_state).unwrap())
            .await
            .unwrap();
    });
    let outcome = std::panic::AssertUnwindSafe(async {
        let client = Client::new();
        let login = browser::login(&state, "admin").await;
        assert_eq!(login.status(),200);
        let cookie = login.headers()["set-cookie"].to_str().unwrap().split(';').next().unwrap().to_owned();
        let identity: Value = login.json().await.unwrap();
        let call = |method, path: String, body: Value| client.request(method,format!("{origin}{path}")).header("Cookie",&cookie).header("X-CSRF-Token",identity["csrf"].as_str().unwrap()).header("Origin", origin.to_string()).json(&body).send();
        let media = directory.path().join("movies");
        tokio::fs::create_dir(&media).await.unwrap();
        let srt = directory.path().join("subtitle.srt");
        tokio::fs::write(&srt,"1\n00:00:00,000 --> 00:00:04,000\nVisible caption\n").await.unwrap();
        let movie = media.join("Tracks.mp4");
        assert!(tokio::process::Command::new(&state.config.ffmpeg).args(["-hide_banner","-loglevel","error","-y","-f","lavfi","-i","testsrc2=size=128x128:rate=24:duration=4","-f","lavfi","-i","sine=frequency=440:duration=4","-f","lavfi","-i","sine=frequency=880:duration=4","-i"]).arg(&srt).args(["-map","0:v","-map","1:a","-map","2:a","-map","3:s","-c:v","libx264","-c:a","aac","-c:s","mov_text","-metadata:s:a:0","language=eng","-metadata:s:a:1","language=spa","-metadata:s:s:0","language=eng","-disposition:a:0","default","-disposition:a:1","0","-movflags","+faststart"]).arg(&movie).status().await.unwrap().success());
        let original_hash = jobs::fingerprint(&movie).await.unwrap();
        let library = Uuid::new_v4();
        sqlx::query("WITH library AS (INSERT INTO libraries(id,name) VALUES($1,'Movies') RETURNING id) INSERT INTO library_folders(id,library_id,kind,path,section,root) SELECT gen_random_uuid(),id,'movie',$2,'movies/tv',$2 FROM library").bind(library).bind(media.to_string_lossy().as_ref()).execute(&state.db).await.unwrap();
        jobs::scan_library(&state,library).await.unwrap();
        let item: Uuid = sqlx::query_scalar("SELECT id FROM items WHERE library_id=$1").bind(library).fetch_one(&state.db).await.unwrap();
        let tracks: Value = call(Method::GET,format!("/api/v1/items/{item}/tracks"),Value::Null).await.unwrap().json().await.unwrap();
        let file = tracks["files"][0]["fileId"].as_str().unwrap();
        assert_eq!(tracks["files"][0]["tracks"].as_array().unwrap().len(),4);
        assert_eq!(tracks["files"][0]["tracks"][2]["language"],"es");
        let caps = json!({"containers":["mp4"],"videoCodecs":["h264"],"audioCodecs":["aac"]});
        for (input,status) in [
            (json!({"audioTrack":2}),422),
            (json!({"fileId":file,"audioTrack":3}),422),
            (json!({"fileId":file,"subtitleTrack":2}),422),
            (json!({"fileId":file,"audioTrack":u32::MAX}),422),
            (json!({"fileId":Uuid::new_v4(),"audioTrack":2}),404),
        ] {
            let mut input = input;
            input["itemId"] = json!(item);
            input["capabilities"] = caps.clone();
            assert_eq!(call(Method::POST,"/api/v1/playback-sessions".into(),input).await.unwrap().status(),status);
        }
        let selected: Value = call(Method::POST,"/api/v1/playback-sessions".into(),json!({"itemId":item,"fileId":file,"audioTrack":2,"subtitleTrack":3,"capabilities":caps})).await.unwrap().json().await.unwrap();
        assert_eq!(selected["plan"]["mode"],"remux");
        assert_eq!(selected["plan"]["audioTrack"],2);
        let subtitles = selected["subtitleUrl"].as_str().unwrap();
        assert_eq!(client.get(subtitles).send().await.unwrap().status(),503);
        assert!(jobs::run_one(&state,jobs::Workload::Subtitles).await.unwrap());
        let text = client.get(subtitles).send().await.unwrap();
        assert_eq!(text.status(),200);
        assert_eq!(text.headers()["cache-control"],"private, no-store");
        assert_eq!(text.headers()["content-type"],"text/vtt; charset=utf-8");
        assert!(text.text().await.unwrap().contains("Visible caption"));
        let head = client.head(subtitles).send().await.unwrap();
        assert_eq!(head.status(),200);
        assert!(head.headers()["content-length"].to_str().unwrap().parse::<u64>().unwrap()>0);
        assert!(head.bytes().await.unwrap().is_empty());
        let range = client.get(subtitles).header("Range","bytes=0-5").send().await.unwrap();
        assert_eq!(range.status(),206);
        assert_eq!(range.text().await.unwrap(),"WEBVTT");
        assert!(jobs::run_one(&state,jobs::Workload::Playback).await.unwrap());
        let switched: Value = call(Method::POST,"/api/v1/playback-sessions".into(),json!({"itemId":item,"fileId":file,"audioTrack":2,"capabilities":caps})).await.unwrap().json().await.unwrap();
        assert!(switched["subtitleUrl"].is_null());
        let shared: (Option<Uuid>,Option<Uuid>,Option<Uuid>)=sqlx::query_as("SELECT a.artifact_id,b.artifact_id,b.subtitle_artifact_id FROM playback_sessions a,playback_sessions b WHERE a.id=$1 AND b.id=$2").bind(selected["sessionId"].as_str().unwrap().parse::<Uuid>().unwrap()).bind(switched["sessionId"].as_str().unwrap().parse::<Uuid>().unwrap()).fetch_one(&state.db).await.unwrap();
        assert!(shared.0.is_some());
        assert_eq!(shared.0,shared.1);
        assert_eq!(shared.2,None);
        assert!(!jobs::run_one(&state,jobs::Workload::Playback).await.unwrap());
        let (artifact,generation):(Uuid,Uuid)=sqlx::query_as("SELECT a.id,a.generation FROM playback_artifacts a JOIN playback_sessions p ON p.artifact_id=a.id WHERE p.id=$1").bind(selected["sessionId"].as_str().unwrap().parse::<Uuid>().unwrap()).fetch_one(&state.db).await.unwrap();
        let cache = directory.path().join("cache").join(state.server_id.to_string()).join(artifact.to_string()).join(generation.to_string());
        let mut bytes = tokio::fs::read(cache.join("init.mp4")).await.unwrap();
        bytes.extend(tokio::fs::read(cache.join("segment_000000.m4s")).await.unwrap());
        let assembled = directory.path().join("verification.mp4");
        tokio::fs::write(&assembled,bytes).await.unwrap();
        let probe = jobs::probe(&state,&assembled).await.unwrap();
        assert_eq!(probe["streams"][0]["codec_name"],"h264");
        assert_eq!(probe["streams"][1]["codec_name"],"aac");
        assert_eq!(probe["streams"][1]["tags"]["language"],"spa");
        let forbidden = selected["mediaUrl"].as_str().unwrap().replace("index.m3u8","subtitles.vtt");
        assert_eq!(client.get(forbidden).send().await.unwrap().status(),404);
        assert_eq!(jobs::fingerprint(&movie).await.unwrap(),original_hash);
        let bad_ticket = subtitles.replace("ticket=","ticket=invalid");
        assert_eq!(client.get(bad_ticket).send().await.unwrap().status(),404);
        assert_eq!(call(Method::DELETE,format!("/api/v1/playback-sessions/{}",selected["sessionId"].as_str().unwrap()),Value::Null).await.unwrap().status(),204);
        assert_eq!(client.get(subtitles).send().await.unwrap().status(),404);
        sqlx::query("UPDATE libraries SET protected=true WHERE id=$1").bind(library).execute(&state.db).await.unwrap();
        sqlx::query("INSERT INTO library_grants(library_id,profile_id) VALUES($1,$2)").bind(library).bind(identity["profileId"].as_str().unwrap().parse::<Uuid>().unwrap()).execute(&state.db).await.unwrap();
        assert_eq!(call(Method::GET,format!("/api/v1/items/{item}/tracks"),Value::Null).await.unwrap().status(),404);
        assert_eq!(call(Method::PUT,"/api/v1/settings/protected-pin".into(),json!({"pin":"87654321"})).await.unwrap().status(),200);
        assert_eq!(call(Method::POST,"/api/v1/protected-libraries/unlock".into(),json!({"pin":"87654321"})).await.unwrap().status(),200);
        let private: Value = call(Method::POST,"/api/v1/playback-sessions".into(),json!({"itemId":item,"fileId":file,"subtitleTrack":3,"capabilities":caps})).await.unwrap().json().await.unwrap();
        assert_eq!(private["plan"]["mode"],"direct");
        assert!(!jobs::run_one(&state,jobs::Workload::Playback).await.unwrap());
        assert!(jobs::run_one(&state,jobs::Workload::Subtitles).await.unwrap());
        let private_url = private["subtitleUrl"].as_str().unwrap();
        assert_eq!(client.get(private_url).send().await.unwrap().status(),200);
        sqlx::query("UPDATE sessions SET unlocked_until=now()-interval '1 second' WHERE id=$1").bind(identity["sessionId"].as_str().unwrap().parse::<Uuid>().unwrap()).execute(&state.db).await.unwrap();
        for method in [Method::GET,Method::HEAD] {
            assert_eq!(client.request(method,private_url).header("Range","bytes=0-5").send().await.unwrap().status(),404);
        }
        assert_eq!(call(Method::GET,format!("/api/v1/items/{item}/tracks"),Value::Null).await.unwrap().status(),404);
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
