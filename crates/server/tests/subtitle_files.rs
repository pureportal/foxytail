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
async fn external_subtitles_preserve_originals_and_enforce_file_manifest_and_privacy() {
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
    let outcome=std::panic::AssertUnwindSafe(async {
        let client=Client::new();
        let login=client.post(format!("{origin}/api/v1/auth/login")).json(&json!({"username":"admin","password":password})).send().await.unwrap();
        assert_eq!(login.status(),200);
        let cookie=login.headers()["set-cookie"].to_str().unwrap().split(';').next().unwrap().to_owned();
        let identity:Value=login.json().await.unwrap();
        let call=|method,path:String,body:Value|client.request(method,format!("{origin}{path}")).header("Cookie",&cookie).header("X-CSRF-Token",identity["csrf"].as_str().unwrap()).json(&body).send();
        let root=directory.path().join("movies");
        tokio::fs::create_dir(&root).await.unwrap();
        let movie=root.join("Film.mp4");
        assert!(tokio::process::Command::new(&state.config.ffmpeg).args(["-hide_banner","-loglevel","error","-y","-f","lavfi","-i","testsrc2=size=128x128:rate=24:duration=4","-f","lavfi","-i","sine=frequency=440:duration=4","-c:v","libx264","-c:a","aac","-movflags","+faststart"]).arg(&movie).status().await.unwrap().success());
        let original=jobs::fingerprint(&movie).await.unwrap();
        let srt=root.join("Film.en.forced.srt");
        let srt_text="1\n00:00:00,000 --> 00:00:04,000\nExternal caption\n";
        tokio::fs::write(&srt,srt_text).await.unwrap();
        let vtt=root.join("Film.es.sdh.vtt");
        let vtt_text="WEBVTT\n\ncue-id\n00:00:00.000 --> 00:00:04.000 line:20% position:40%\nFirst <00:00:02.000><i>Second</i>\n\n";
        tokio::fs::write(&vtt,vtt_text).await.unwrap();
        tokio::fs::write(root.join("Film.hi.srt"),srt_text).await.unwrap();
        tokio::fs::write(root.join("Film.ja.ass"),"[Script Info]\nScriptType: v4.00+\n").await.unwrap();
        tokio::fs::write(root.join("Film.fr.vtt"),"WEBVTT\n\nSTYLE\n::cue { background-image: url(https://outside.invalid/leak); }\n\n").await.unwrap();
        let caption_hash=jobs::fingerprint(&srt).await.unwrap();
        let library=Uuid::new_v4();
        sqlx::query("WITH library AS (INSERT INTO libraries(id,name) VALUES($1,'Movies') RETURNING id) INSERT INTO library_folders(id,library_id,kind,path,section,root) SELECT gen_random_uuid(),id,'movie',$2,'movies/tv',$2 FROM library").bind(library).bind(root.to_str().unwrap()).execute(&state.db).await.unwrap();
        jobs::scan_library(&state,library).await.unwrap();
        let item:Uuid=sqlx::query_scalar("SELECT id FROM items WHERE library_id=$1").bind(library).fetch_one(&state.db).await.unwrap();
        let tracks:Value=call(Method::GET,format!("/api/v1/items/{item}/tracks"),Value::Null).await.unwrap().json().await.unwrap();
        let file=tracks[0]["file_id"].as_str().unwrap();
        assert_eq!(tracks[0]["sidecars"].as_array().unwrap().len(),5);
        let oversized=root.join("Film.oversized.srt");
        std::fs::File::create(&oversized).unwrap().set_len(8*1024*1024+1).unwrap();
        tokio::fs::write(root.join("Film.invalid.srt"),[0xff,0xfe,0xaf]).await.unwrap();
        jobs::scan_library(&state,library).await.unwrap();
        let with_invalid:Value=call(Method::GET,format!("/api/v1/items/{item}/tracks"),Value::Null).await.unwrap().json().await.unwrap();
        assert_eq!(with_invalid[0]["sidecars"].as_array().unwrap().len(),6);
        assert_eq!(with_invalid[0]["sidecars"].as_array().unwrap().iter().find(|row|row["title"]=="Film.invalid.srt").unwrap()["selectable"],false);
        let untouched:Value=call(Method::POST,"/api/v1/playback/sessions".into(),json!({"item_id":item,"capabilities":{"containers":["mp4"],"video_codecs":["h264"],"audio_codecs":["aac"]}})).await.unwrap().json().await.unwrap();
        assert_eq!(client.get(untouched["media_url"].as_str().unwrap()).send().await.unwrap().status(),200);
        let sidecars=tracks[0]["sidecars"].as_array().unwrap();
        let english=sidecars.iter().find(|row|row["language"]=="en").unwrap()["id"].as_str().unwrap();
        let spanish=sidecars.iter().find(|row|row["language"]=="es").unwrap()["id"].as_str().unwrap();
        assert!(sidecars.iter().find(|row|row["language"]=="en").unwrap()["forced"].as_bool().unwrap());
        assert!(sidecars.iter().find(|row|row["language"]=="es").unwrap()["hearing_impaired"].as_bool().unwrap());
        assert_eq!(sidecars.iter().find(|row|row["language"]=="hi").unwrap()["hearing_impaired"],false);
        let caps=json!({"containers":["mp4"],"video_codecs":["h264"],"audio_codecs":["aac"]});
        for input in [json!({"subtitle_file_id":english}),json!({"file_id":file,"subtitle_file_id":english,"subtitle_track":2}),json!({"file_id":file,"subtitle_file_id":english,"subtitle_offset_ms":600001}),json!({"file_id":file,"subtitle_offset_ms":1000})] {
            let mut body=input;
            body["item_id"]=json!(item);body["capabilities"]=caps.clone();
            assert_eq!(call(Method::POST,"/api/v1/playback/sessions".into(),body).await.unwrap().status(),400);
        }
        for row in sidecars.iter().filter(|row|row["language"]=="ja" || row["language"]=="fr") {
            assert_eq!(row["selectable"],false);
            assert_eq!(call(Method::POST,"/api/v1/playback/sessions".into(),json!({"item_id":item,"file_id":file,"subtitle_file_id":row["id"],"capabilities":caps})).await.unwrap().status(),422);
        }
        let response=call(Method::POST,"/api/v1/playback/sessions".into(),json!({"item_id":item,"file_id":file,"subtitle_file_id":english,"subtitle_offset_ms":1250,"capabilities":caps})).await.unwrap();
        assert_eq!(response.status(),200);
        let session:Value=response.json().await.unwrap();
        assert_eq!(session["plan"]["mode"],"direct");
        assert_eq!(session["plan"]["subtitle_file_id"],english);
        assert_eq!(session["plan"]["subtitle_offset_ms"],1250);
        assert_eq!(session["plan"]["subtitle_track"],Value::Null);
        assert!(jobs::run_one(&state,jobs::Workload::Playback).await.unwrap());
        let caption=session["subtitle_url"].as_str().unwrap();
        let text=client.get(caption).send().await.unwrap();assert_eq!(text.status(),200);
        assert!(text.text().await.unwrap().contains("00:00:01.250 --> 00:00:05.250"));
        let modified=std::fs::metadata(&srt).unwrap().modified().unwrap();
        tokio::fs::write(&srt,srt_text.replace("External","Replaced")).await.unwrap();
        std::fs::OpenOptions::new().write(true).open(&srt).unwrap().set_times(std::fs::FileTimes::new().set_modified(modified)).unwrap();
        for method in [Method::GET,Method::HEAD] {assert_eq!(client.request(method,caption).header("Range","bytes=0-5").send().await.unwrap().status(),404);}
        tokio::fs::write(&srt,srt_text).await.unwrap();
        std::fs::OpenOptions::new().write(true).open(&srt).unwrap().set_times(std::fs::FileTimes::new().set_modified(modified)).unwrap();
        assert_eq!(client.get(caption).send().await.unwrap().status(),200);
        let initial_revision:String=sqlx::query_scalar("SELECT file_revision FROM media_subtitles WHERE id=$1").bind(english.parse::<Uuid>().unwrap()).fetch_one(&state.db).await.unwrap();
        tokio::fs::write(&srt,srt_text.replace("External","Replaced")).await.unwrap();
        std::fs::OpenOptions::new().write(true).open(&srt).unwrap().set_times(std::fs::FileTimes::new().set_modified(modified)).unwrap();
        jobs::scan_library(&state,library).await.unwrap();
        let revised:(String,String)=sqlx::query_as("SELECT file_revision,fingerprint FROM media_subtitles WHERE id=$1 AND available AND metadata->>'selectable'='true'").bind(english.parse::<Uuid>().unwrap()).fetch_one(&state.db).await.unwrap();
        assert_ne!(revised.0,initial_revision);
        assert_ne!(revised.1,caption_hash);
        assert_eq!(client.get(caption).send().await.unwrap().status(),404);
        let refreshed:Value=call(Method::POST,"/api/v1/playback/sessions".into(),json!({"item_id":item,"file_id":file,"subtitle_file_id":english,"capabilities":caps})).await.unwrap().json().await.unwrap();
        assert!(jobs::run_one(&state,jobs::Workload::Playback).await.unwrap());
        let refreshed_text=client.get(refreshed["subtitle_url"].as_str().unwrap()).send().await.unwrap();
        assert_eq!(refreshed_text.status(),200);
        assert!(refreshed_text.text().await.unwrap().contains("Replaced caption"));
        tokio::fs::write(&srt,srt_text).await.unwrap();
        std::fs::OpenOptions::new().write(true).open(&srt).unwrap().set_times(std::fs::FileTimes::new().set_modified(modified)).unwrap();
        jobs::scan_library(&state,library).await.unwrap();
        let restored_hash:String=sqlx::query_scalar("SELECT fingerprint FROM media_subtitles WHERE id=$1 AND available AND metadata->>'selectable'='true'").bind(english.parse::<Uuid>().unwrap()).fetch_one(&state.db).await.unwrap();
        assert_eq!(restored_hash,caption_hash);
        let negative:Value=call(Method::POST,"/api/v1/playback/sessions".into(),json!({"item_id":item,"file_id":file,"subtitle_file_id":spanish,"subtitle_offset_ms":-1500,"capabilities":caps})).await.unwrap().json().await.unwrap();
        assert!(jobs::run_one(&state,jobs::Workload::Playback).await.unwrap());
        let negative_text=client.get(negative["subtitle_url"].as_str().unwrap()).send().await.unwrap().text().await.unwrap();
        assert!(negative_text.contains("cue-id\n00:00:00.000 --> 00:00:02.500 line:20% position:40%"));
        assert!(negative_text.contains("First <00:00:00.500><i>Second</i>"));
        let other=root.join("Other.mp4");
        tokio::fs::copy(&movie,&other).await.unwrap();
        jobs::scan_library(&state,library).await.unwrap();
        let other_file:Uuid=sqlx::query_scalar("SELECT id FROM media_files WHERE path=$1").bind(jobs::safe_path(&root,&other).await.unwrap().to_str().unwrap()).fetch_one(&state.db).await.unwrap();
        let other_item:Uuid=sqlx::query_scalar("SELECT item_id FROM media_files WHERE id=$1").bind(other_file).fetch_one(&state.db).await.unwrap();
        assert_eq!(call(Method::POST,"/api/v1/playback/sessions".into(),json!({"item_id":other_item,"file_id":other_file,"subtitle_file_id":english,"capabilities":caps})).await.unwrap().status(),404);
        tokio::fs::remove_file(&srt).await.unwrap();
        jobs::scan_library(&state,library).await.unwrap();
        assert_eq!(client.get(caption).send().await.unwrap().status(),404);
        let removed:Value=call(Method::GET,format!("/api/v1/items/{item}/tracks"),Value::Null).await.unwrap().json().await.unwrap();
        assert!(!removed[0]["sidecars"].as_array().unwrap().iter().any(|row|row["id"]==english));
        tokio::fs::write(&srt,srt_text).await.unwrap();
        jobs::scan_library(&state,library).await.unwrap();
        let restored_id:Uuid=sqlx::query_scalar("SELECT id FROM media_subtitles WHERE file_id=$1 AND path=$2").bind(file.parse::<Uuid>().unwrap()).bind(jobs::safe_path(&root,&srt).await.unwrap().to_str().unwrap()).fetch_one(&state.db).await.unwrap();
        assert_eq!(restored_id.to_string(),english);
        sqlx::query("UPDATE libraries SET protected=true WHERE id=$1").bind(library).execute(&state.db).await.unwrap();
        sqlx::query("INSERT INTO library_grants(library_id,profile_id) VALUES($1,$2)").bind(library).bind(identity["profile_id"].as_str().unwrap().parse::<Uuid>().unwrap()).execute(&state.db).await.unwrap();
        assert_eq!(call(Method::GET,format!("/api/v1/items/{item}/tracks"),Value::Null).await.unwrap().status(),404);
        assert_eq!(call(Method::PUT,"/api/v1/protected/pin".into(),json!({"pin":"87654321","password":password})).await.unwrap().status(),204);
        assert_eq!(call(Method::POST,"/api/v1/protected/unlock".into(),json!({"pin":"87654321"})).await.unwrap().status(),200);
        let private:Value=call(Method::POST,"/api/v1/playback/sessions".into(),json!({"item_id":item,"file_id":file,"subtitle_file_id":english,"capabilities":caps})).await.unwrap().json().await.unwrap();
        assert!(jobs::run_one(&state,jobs::Workload::Playback).await.unwrap());
        let private_url=private["subtitle_url"].as_str().unwrap();
        assert_eq!(client.get(private_url).send().await.unwrap().status(),200);
        assert_eq!(client.head(private_url).send().await.unwrap().status(),200);
        let range=client.get(private_url).header("Range","bytes=0-5").send().await.unwrap();
        assert_eq!(range.status(),206);assert_eq!(range.text().await.unwrap(),"WEBVTT");
        assert_eq!(call(Method::POST,"/api/v1/protected/lock".into(),json!({})).await.unwrap().status(),204);
        for method in [Method::GET,Method::HEAD] {assert_eq!(client.request(method,private_url).header("Range","bytes=0-5").send().await.unwrap().status(),404);}
        assert_eq!(jobs::fingerprint(&movie).await.unwrap(),original);
        assert_eq!(jobs::fingerprint(&srt).await.unwrap(),caption_hash);
        assert_eq!(tokio::fs::read_to_string(&vtt).await.unwrap(),vtt_text);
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
