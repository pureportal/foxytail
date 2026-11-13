#[path = "support/server.rs"]
mod server;
#[path = "support/sessions.rs"]
mod sessions;
use futures_util::FutureExt;
use media_server::{
    auth::{self, AccountInput},
    config::Config,
    jobs,
    playback::cache,
    security,
};
use serde_json::{Value, json};
use sqlx::postgres::PgPoolOptions;
use std::borrow::Cow;
use uuid::Uuid;

#[tokio::test]
#[ignore = "Upgrades real prepared media in an isolated schema on configured PostgreSQL/Redis"]
async fn cache_migration_retires_prepared_sessions_and_cleans_recorded_output_without_changing_media()
 {
    dotenvy::dotenv().ok();
    let root = tempfile::tempdir().unwrap();
    let mut config = Config::load().unwrap();
    config.schema = format!("test_{}", Uuid::new_v4().simple());
    config.data_root = tokio::fs::canonicalize(root.path()).await.unwrap();
    config.local_http = true;
    let schema = config.schema.clone();
    let administrator = PgPoolOptions::new()
        .max_connections(2)
        .connect_with(config.database.clone())
        .await
        .unwrap();
    sqlx::query(sqlx::AssertSqlSafe(format!("CREATE SCHEMA {schema}")))
        .execute(&administrator)
        .await
        .unwrap();
    let search_schema = schema.clone();
    let prior = PgPoolOptions::new()
        .max_connections(2)
        .after_connect(move |connection, _| {
            let sql = format!("SET search_path TO {search_schema},public");
            Box::pin(async move {
                sqlx::query(sqlx::AssertSqlSafe(sql))
                    .execute(connection)
                    .await?;
                Ok(())
            })
        })
        .connect_with(config.database.clone())
        .await
        .unwrap();
    let outcome=std::panic::AssertUnwindSafe(async {
        let mut migrations=sqlx::migrate!("./migrations");
        migrations.migrations=Cow::Owned(migrations.migrations.iter().filter(|migration|migration.version<29).cloned().collect());
        migrations.run(&prior).await.unwrap();
        let installation=Uuid::new_v4();
        sqlx::query("INSERT INTO installation(id,server_id) VALUES(true,$1)").bind(installation).execute(&prior).await.unwrap();
        let old=media_server::connect(config.clone(),false).await.unwrap();
        let music=config.data_root.join("music");tokio::fs::create_dir(&music).await.unwrap();
        let audio=music.join("Upgrade.flac");
        assert!(tokio::process::Command::new(&config.ffmpeg).args(["-hide_banner","-loglevel","error","-f","lavfi","-i","sine=duration=1","-c:a","flac"]).arg(&audio).status().await.unwrap().success());
        let caption=music.join("Upgrade.en.srt");tokio::fs::write(&caption,"1\n00:00:00,000 --> 00:00:01,000\nUpgrade caption\n").await.unwrap();
        let original=jobs::fingerprint(&audio).await.unwrap();
        let caption_hash=jobs::fingerprint(&caption).await.unwrap();
        let library=Uuid::new_v4();
        sqlx::query("INSERT INTO libraries(id,name,kind,root) VALUES($1,'Upgrade music','music',$2)").bind(library).bind(music.to_str().unwrap()).execute(&old.db).await.unwrap();
        jobs::scan_library(&old,library).await.unwrap();
        let (file,item):(Uuid,Uuid)=sqlx::query_as("SELECT f.id,f.item_id FROM media_files f JOIN items i ON i.id=f.item_id WHERE i.library_id=$1").bind(library).fetch_one(&old.db).await.unwrap();
        let subtitle:Uuid=sqlx::query_scalar("SELECT id FROM media_subtitles WHERE file_id=$1").bind(file).fetch_one(&old.db).await.unwrap();
        let account=auth::insert_account(&old,AccountInput { name: None, child: false, birth_year: None, rating_offset: 0,username:"upgrade-owner".into(),password:Uuid::new_v4().simple().to_string(),admin:true,adult:true}).await.unwrap();
        let profile=sqlx::query_scalar("SELECT id FROM profiles WHERE account_id=$1").bind(account).fetch_one(&old.db).await.unwrap();
        let (token,login)=sessions::seed_session(&old.db,account,profile,"Upgrade client").await;
        let direct=Uuid::new_v4();let converted=Uuid::new_v4();let captions=Uuid::new_v4();
        for (id,mode,selection) in [(direct,"direct",None),(converted,"audio-transcode",None),(captions,"direct",Some(subtitle))] {
            sqlx::query("INSERT INTO playback_sessions(id,session_id,profile_id,file_id,plan,ticket_hash,source_fingerprint,expires_at,subtitle_file_id,subtitle_fingerprint) VALUES($1,$2,$3,$4,$5,$6,$7,now()+interval '30 minutes',$8,$9)").bind(id).bind(login.session_id).bind(login.profile_id).bind(file).bind(json!({"mode":mode})).bind(security::digest(&security::token())).bind(&original).bind(selection).bind(selection.map(|_|caption_hash.clone())).execute(&old.db).await.unwrap();
        }
        sqlx::query("INSERT INTO progress(profile_id,item_id,position,duration,revision) VALUES($1,$2,0.4,1,7)").bind(profile).bind(item).execute(&old.db).await.unwrap();
        sqlx::query("INSERT INTO favorites(profile_id,item_id) VALUES($1,$2)").bind(profile).bind(item).execute(&old.db).await.unwrap();
        let cache_root=config.data_root.join("cache");tokio::fs::create_dir(&cache_root).await.unwrap();
        for id in [converted,captions] {
            let directory=cache_root.join(id.to_string());tokio::fs::create_dir(&directory).await.unwrap();tokio::fs::write(directory.join("unfinished.tmp"),b"unfinished media output").await.unwrap();
            sqlx::query("INSERT INTO jobs(id,kind,payload,idempotency_key) VALUES($1,'transcode',$2,$3)").bind(Uuid::new_v4()).bind(json!({"session_id":id})).bind(format!("transcode:{id}")).execute(&old.db).await.unwrap();
        }
        let unknown=cache_root.join(Uuid::new_v4().to_string());tokio::fs::create_dir(&unknown).await.unwrap();tokio::fs::write(unknown.join("keep"),b"keep").await.unwrap();
        old.db.close().await;
        let state=media_server::connect(config,true).await.unwrap();
        assert_eq!(state.server_id,installation);
        let mut garbage:Vec<Uuid>=sqlx::query_scalar("SELECT directory FROM playback_cache_garbage").fetch_all(&state.db).await.unwrap();garbage.sort();
        let mut expected=vec![converted,captions];expected.sort();assert_eq!(garbage,expected);
        let retired:i64=sqlx::query_scalar("SELECT count(*) FROM playback_sessions WHERE cancelled").fetch_one(&state.db).await.unwrap();assert_eq!(retired,3);
        let queued:i64=sqlx::query_scalar("SELECT count(*) FROM jobs WHERE kind='transcode'").fetch_one(&state.db).await.unwrap();assert_eq!(queued,0);
        cache::maintain(&state).await.unwrap();
        for id in [converted,captions] { assert!(!cache_root.join(id.to_string()).exists()); }
        assert_eq!(tokio::fs::read(unknown.join("keep")).await.unwrap(),b"keep");
        let progress:(f64,i64)=sqlx::query_as("SELECT position,revision FROM progress WHERE profile_id=$1 AND item_id=$2").bind(profile).bind(item).fetch_one(&state.db).await.unwrap();assert_eq!(progress,(0.4,7));
        let favorite:bool=sqlx::query_scalar("SELECT EXISTS(SELECT 1 FROM favorites WHERE profile_id=$1 AND item_id=$2)").bind(profile).bind(item).fetch_one(&state.db).await.unwrap();assert!(favorite);
        let (state,origin,_server)=server::serve(state).await;
        let client=reqwest::Client::builder().timeout(std::time::Duration::from_secs(30)).build().unwrap();
        let request=client.post(format!("{origin}/api/v1/playback/sessions")).bearer_auth(token).json(&json!({"item_id":item,"music_only":true,"capabilities":{"containers":["flac"],"audio_codecs":["flac"],"video_codecs":[]}})).send().await.unwrap();
        assert_eq!(request.status(),200);
        let playback:Value=request.json().await.unwrap();
        let bytes=client.get(playback["media_url"].as_str().unwrap()).send().await.unwrap();assert_eq!(bytes.status(),200);assert_eq!(bytes.bytes().await.unwrap().as_ref(),tokio::fs::read(&audio).await.unwrap());
        assert_eq!(jobs::fingerprint(&audio).await.unwrap(),original);assert_eq!(jobs::fingerprint(&caption).await.unwrap(),caption_hash);
        state.db.close().await;
    }).catch_unwind().await;
    prior.close().await;
    sqlx::query(sqlx::AssertSqlSafe(format!("DROP SCHEMA {schema} CASCADE")))
        .execute(&administrator)
        .await
        .unwrap();
    administrator.close().await;
    if let Err(panic) = outcome {
        std::panic::resume_unwind(panic);
    }
}
