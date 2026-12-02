use futures_util::FutureExt;
use media_server::{
    auth::{self, AccountInput},
    config::Config,
    jobs,
};
use reqwest::{Client, Method, Response};
use serde_json::{Value, json};
use std::path::Path;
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
async fn value(origin: &str, token: &str, method: Method, route: &str, body: Value) -> Value {
    let response = call(origin, token, method, route, body).await;
    assert_eq!(response.status(), 200);
    response.json().await.unwrap()
}
async fn fixture(ffmpeg: &str, path: &Path, lyrics: &str) {
    assert!(
        tokio::process::Command::new(ffmpeg)
            .args([
                "-hide_banner",
                "-loglevel",
                "error",
                "-f",
                "lavfi",
                "-i",
                "sine=frequency=440:duration=8",
                "-metadata",
                "artist=Fixture artist",
                "-metadata",
                "album=Fixture lyrics",
                "-metadata"
            ])
            .arg(format!("lyrics={lyrics}"))
            .args(["-c:a", "flac"])
            .arg(path)
            .status()
            .await
            .unwrap()
            .success()
    );
}

#[tokio::test]
#[ignore = "Uses configured PostgreSQL, Redis and FFmpeg with an isolated schema"]
async fn local_lyrics_bind_sources_sessions_and_profiles_without_mutating_audio() {
    dotenvy::dotenv().ok();
    let mut config = Config::load().unwrap();
    config.schema = format!("test_{}", Uuid::new_v4().simple());
    let schema = config.schema.clone();
    let root = tempfile::tempdir().unwrap();
    config.data_root = root.path().into();
    config.local_http = true;
    let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
    let origin = format!("http://{}", listener.local_addr().unwrap());
    config.public_url = Some(origin.parse().unwrap());
    let state = media_server::connect(config, true).await.unwrap();
    let server =
        tokio::spawn(axum::serve(listener, media_server::router(state.clone())).into_future());
    let outcome=std::panic::AssertUnwindSafe(async {
        let mut sessions=Vec::new();for(name,admin)in[("lyrics-owner",true),("lyrics-viewer",false)] {
            let account=auth::insert_account(&state,AccountInput{name:None,child:false,birth_year:None,rating_offset:0,username:name.into(),password:Uuid::new_v4().simple().to_string(),admin,adult:admin}).await.unwrap();
            let profile:Uuid=sqlx::query_scalar("SELECT id FROM profiles WHERE account_id=$1").bind(account).fetch_one(&state.db).await.unwrap();
            sessions.push(auth::new_session(&state,account,profile,"Lyrics test",false).await.unwrap());
        }
        let token=&sessions[0].0;let media=root.path().join("media");let music=media.join("Music");tokio::fs::create_dir_all(&music).await.unwrap();
        for name in ["Timed","Plain","Embedded","Missing"] { fixture(&state.config.ffmpeg,&music.join(format!("{name}.flac")),if name=="Embedded" {"Embedded verse\nSecond verse"} else {""}).await; }
        let audio=music.join("Timed.flac");let original=jobs::fingerprint(&audio).await.unwrap();
        tokio::fs::write(music.join("Timed.lrc"),"[offset: -500]\n[00:00.00]Opening\n[00:01.50][00:05.000]Repeated\n[00:03.00]\n").await.unwrap();
        tokio::fs::write(music.join("Plain.txt"),"First verse\n\n<script>literal</script>\n星界").await.unwrap();
        let library=value(&origin,token,Method::POST,"/api/v1/libraries",json!({"name":"Lyrics","roots":[{"folder":media}]})).await["id"].as_str().unwrap().parse::<Uuid>().unwrap();
        jobs::scan_library(&state,library).await.unwrap();
        let items=value(&origin,token,Method::GET,&format!("/api/v1/items?library_id={library}"),Value::Null).await;
        let mut playback=Vec::new();for name in ["Timed","Plain","Embedded","Missing"] {
            let item=items["items"].as_array().unwrap().iter().find(|item|item["title"]==name).unwrap();
            playback.push(value(&origin,token,Method::POST,"/api/v1/playback/sessions",json!({"item_id":item["id"],"music_only":true,"capabilities":{"containers":["flac"],"audio_codecs":["flac"],"video_codecs":[]}})).await);
        }
        let route=format!("/api/v1/playback/sessions/{}/lyrics",playback[0]["session_id"].as_str().unwrap());
        let response=call(&origin,token,Method::GET,&route,Value::Null).await;assert_eq!(response.status(),200);assert_eq!(response.headers()["cache-control"],"private, no-store");
        let timed:Value=response.json().await.unwrap();assert_eq!(timed["file_id"],playback[0]["file_id"]);assert_eq!(timed["source_fingerprint"],original);assert_eq!(timed["timed"],true);
        assert_eq!(timed["lines"].as_array().unwrap().iter().map(|line|line["start_ms"].as_u64().unwrap()).collect::<Vec<_>>(),vec![500,2000,3500,5500]);
        let head=call(&origin,token,Method::HEAD,&route,Value::Null).await;assert_eq!(head.status(),200);assert!(head.bytes().await.unwrap().is_empty());
        assert_eq!(call(&origin,&sessions[1].0,Method::GET,&route,Value::Null).await.status(),404);
        let plain=value(&origin,token,Method::GET,&format!("/api/v1/playback/sessions/{}/lyrics",playback[1]["session_id"].as_str().unwrap()),Value::Null).await;
        assert_eq!(plain["timed"],false);assert_eq!(plain["lines"][2]["text"],"<script>literal</script>");assert!(plain["lines"][0]["start_ms"].is_null());
        let embedded=value(&origin,token,Method::GET,&format!("/api/v1/playback/sessions/{}/lyrics",playback[2]["session_id"].as_str().unwrap()),Value::Null).await;
        assert_eq!(embedded["lines"][0]["text"],"Embedded verse");
        assert!(value(&origin,token,Method::GET,&format!("/api/v1/playback/sessions/{}/lyrics",playback[3]["session_id"].as_str().unwrap()),Value::Null).await.is_null());
        tokio::fs::write(music.join("Timed.lrc"),"[00:01.00]Changed\n").await.unwrap();
        let changed=value(&origin,token,Method::GET,&route,Value::Null).await;assert_ne!(changed["fingerprint"],timed["fingerprint"]);assert_eq!(changed["lines"][0]["text"],"Changed");
        tokio::fs::write(music.join("Timed.lrc"),"[00:99]Broken").await.unwrap();
        assert_eq!(call(&origin,token,Method::GET,&route,Value::Null).await.status(),422);
        tokio::fs::write(music.join("Timed.lrc"),vec![b'x';128*1024+1]).await.unwrap();
        assert_eq!(call(&origin,token,Method::GET,&route,Value::Null).await.status(),422);
        tokio::fs::remove_file(music.join("Timed.lrc")).await.unwrap();tokio::fs::create_dir(music.join("Timed.lrc")).await.unwrap();
        assert_eq!(call(&origin,token,Method::GET,&route,Value::Null).await.status(),404);tokio::fs::remove_dir(music.join("Timed.lrc")).await.unwrap();
        #[cfg(unix)] {
            std::os::unix::fs::symlink(music.join("Plain.txt"),music.join("Timed.lrc")).unwrap();
            assert_eq!(call(&origin,token,Method::GET,&route,Value::Null).await.status(),404);tokio::fs::remove_file(music.join("Timed.lrc")).await.unwrap();
        }
        tokio::fs::write(music.join("Timed.lrc"),"[00:00]Restored").await.unwrap();
        sqlx::query("INSERT INTO library_grants(library_id,profile_id) VALUES($1,$2)").bind(library).bind(sessions[1].1.profile_id).execute(&state.db).await.unwrap();
        let current_item=items["items"].as_array().unwrap().iter().find(|item|item["title"]=="Timed").unwrap();
        let viewer=value(&origin,&sessions[1].0,Method::POST,"/api/v1/playback/sessions",json!({"item_id":current_item["id"],"music_only":true,"capabilities":{"containers":["flac"],"audio_codecs":["flac"],"video_codecs":[]}})).await;
        let viewer_route=format!("/api/v1/playback/sessions/{}/lyrics",viewer["session_id"].as_str().unwrap());
        assert_eq!(call(&origin,&sessions[1].0,Method::GET,&viewer_route,Value::Null).await.status(),200);
        sqlx::query("DELETE FROM library_grants WHERE library_id=$1 AND profile_id=$2").bind(library).bind(sessions[1].1.profile_id).execute(&state.db).await.unwrap();
        assert_eq!(call(&origin,&sessions[1].0,Method::GET,&viewer_route,Value::Null).await.status(),404);
        assert_eq!(call(&origin,&sessions[1].0,Method::HEAD,&viewer_route,Value::Null).await.status(),404);
        let cancelled=format!("/api/v1/playback/sessions/{}",playback[1]["session_id"].as_str().unwrap());
        assert_eq!(call(&origin,token,Method::DELETE,&cancelled,Value::Null).await.status(),204);
        assert_eq!(call(&origin,token,Method::GET,&format!("{cancelled}/lyrics"),Value::Null).await.status(),404);
        let missing=music.join("Missing.flac");let mut changed_audio=tokio::fs::OpenOptions::new().append(true).open(&missing).await.unwrap();
        tokio::io::AsyncWriteExt::write_all(&mut changed_audio,b"changed").await.unwrap();drop(changed_audio);
        assert_eq!(call(&origin,token,Method::GET,&format!("/api/v1/playback/sessions/{}/lyrics",playback[3]["session_id"].as_str().unwrap()),Value::Null).await.status(),409);
        sqlx::query("UPDATE libraries SET protected=true WHERE id=$1").bind(library).execute(&state.db).await.unwrap();
        assert_eq!(call(&origin,token,Method::GET,&route,Value::Null).await.status(),404);
        sqlx::query("UPDATE libraries SET protected=false WHERE id=$1").bind(library).execute(&state.db).await.unwrap();
        let second=auth::insert_account(&state,AccountInput{name:None,child:false,birth_year:None,rating_offset:0,username:"lyrics-second".into(),password:"Long fixture password".into(),admin:true,adult:true}).await.unwrap();
        let second_profile:Uuid=sqlx::query_scalar("SELECT id FROM profiles WHERE account_id=$1").bind(second).fetch_one(&state.db).await.unwrap();
        let (second_token,_)=auth::new_session(&state,second,second_profile,"Second lyrics test",false).await.unwrap();
        assert_eq!(call(&origin,&second_token,Method::GET,&route,Value::Null).await.status(),404);
        assert_eq!(jobs::fingerprint(&audio).await.unwrap(),original);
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
