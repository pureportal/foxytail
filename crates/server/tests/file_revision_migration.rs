#[path = "support/job_dispatch.rs"]
mod job_dispatch;

use futures_util::FutureExt;
use media_server::{config::Config, jobs};
use serde_json::{Value, json};
use sqlx::postgres::PgPoolOptions;
use std::{borrow::Cow, time::UNIX_EPOCH};
use uuid::Uuid;

#[tokio::test]
#[ignore = "Upgrades a prior catalog in an isolated schema on configured PostgreSQL/Redis"]
async fn revision_migration_rebuilds_derived_files_without_losing_identity_progress_or_metadata() {
    dotenvy::dotenv().ok();
    let mut config = Config::load().unwrap();
    config.schema = format!("test_{}", Uuid::new_v4().simple());
    let schema = config.schema.clone();
    let root = tempfile::tempdir().unwrap();
    config.data_root = tokio::fs::canonicalize(root.path()).await.unwrap();
    let library_root = config.data_root.join("music");
    tokio::fs::create_dir(&library_root).await.unwrap();
    let audio = library_root.join("Upgrade.flac");
    assert!(
        tokio::process::Command::new(&config.ffmpeg)
            .args([
                "-hide_banner",
                "-loglevel",
                "error",
                "-f",
                "lavfi",
                "-i",
                "sine=duration=1",
                "-c:a",
                "flac",
                "-metadata",
                "title=Upgrade fixture"
            ])
            .arg(&audio)
            .status()
            .await
            .unwrap()
            .success()
    );
    let caption = library_root.join("Upgrade.en.srt");
    tokio::fs::write(
        &caption,
        "1\n00:00:00,000 --> 00:00:01,000\nUpgrade caption\n",
    )
    .await
    .unwrap();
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
    let old_pool = PgPoolOptions::new()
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
        let mut prior=sqlx::migrate!("./migrations");
        prior.migrations=Cow::Owned(prior.migrations.iter().filter(|migration| migration.version<28).cloned().collect());
        prior.run(&old_pool).await.unwrap();
        let installation=Uuid::new_v4();
        let account=Uuid::new_v4();
        let profile=Uuid::new_v4();
        let login=Uuid::new_v4();
        let library=Uuid::new_v4();
        let item=Uuid::new_v4();
        let file=Uuid::new_v4();
        let subtitle=Uuid::new_v4();
        let playback=Uuid::new_v4();
        let bytes=jobs::fingerprint(&audio).await.unwrap();
        let caption_hash=jobs::fingerprint(&caption).await.unwrap();
        let audio_metadata=tokio::fs::metadata(&audio).await.unwrap();
        let subtitle_metadata=tokio::fs::metadata(&caption).await.unwrap();
        sqlx::query("INSERT INTO installation(id,server_id) VALUES(true,$1)").bind(installation).execute(&old_pool).await.unwrap();
        sqlx::query("INSERT INTO accounts(id,username,password_hash,admin,adult) VALUES($1,'upgrade-owner',$2,true,true)").bind(account).bind(pureportal_auth::password::hash_password(&Uuid::new_v4().to_string()).await.unwrap()).execute(&old_pool).await.unwrap();
        sqlx::query("INSERT INTO profiles(id,account_id,name,adult) VALUES($1,$2,'Upgrade profile',true)").bind(profile).bind(account).execute(&old_pool).await.unwrap();
        sqlx::query("INSERT INTO sessions(id,account_id,profile_id,token_hash,csrf,device_name,expires_at,administration) VALUES($1,$2,$3,$4,$5,'Upgrade',now()+interval '1 hour',true)").bind(login).bind(account).bind(profile).bind(Uuid::new_v4().to_string()).bind(Uuid::new_v4().to_string()).execute(&old_pool).await.unwrap();
        sqlx::query("INSERT INTO libraries(id,name,kind,root) VALUES($1,'Upgrade library','music',$2)").bind(library).bind(library_root.to_string_lossy().as_ref()).execute(&old_pool).await.unwrap();
        sqlx::query("INSERT INTO library_grants(library_id,profile_id) VALUES($1,$2)").bind(library).bind(profile).execute(&old_pool).await.unwrap();
        sqlx::query("INSERT INTO items(id,library_id,kind,title,sort_title,metadata,locked_fields) VALUES($1,$2,'music','Pinned title','pinned title',$3,ARRAY['title'])").bind(item).bind(library).bind(json!({"title":"Pinned title","overview":"Saved overview"})).execute(&old_pool).await.unwrap();
        sqlx::query("INSERT INTO media_files(id,item_id,path,size,modified_at,fingerprint,probe) VALUES($1,$2,$3,$4,$5,$6,$7)").bind(file).bind(item).bind(audio.to_string_lossy().as_ref()).bind(audio_metadata.len() as i64).bind(audio_metadata.modified().unwrap().duration_since(UNIX_EPOCH).unwrap().as_secs() as i64).bind(&bytes).bind(json!({"unverified":"cached probe"})).execute(&old_pool).await.unwrap();
        sqlx::query("INSERT INTO media_subtitles(id,file_id,path,size,modified_at,fingerprint,codec,metadata) VALUES($1,$2,$3,$4,$5,$6,'subrip',$7)").bind(subtitle).bind(file).bind(caption.to_string_lossy().as_ref()).bind(subtitle_metadata.len() as i64).bind(subtitle_metadata.modified().unwrap().duration_since(UNIX_EPOCH).unwrap().as_nanos() as i64).bind(&caption_hash).bind(json!({"selectable":true})).execute(&old_pool).await.unwrap();
        sqlx::query("INSERT INTO playback_sessions(id,session_id,file_id,ticket_hash,plan,expires_at,profile_id,source_fingerprint) VALUES($1,$2,$3,$4,'{}',now()+interval '1 hour',$5,$6)").bind(playback).bind(login).bind(file).bind(Uuid::new_v4().to_string()).bind(profile).bind(&bytes).execute(&old_pool).await.unwrap();
        sqlx::query("INSERT INTO progress(profile_id,item_id,position,duration,watched,revision) VALUES($1,$2,0.25,1,true,9)").bind(profile).bind(item).execute(&old_pool).await.unwrap();
        sqlx::query("INSERT INTO favorites(profile_id,item_id) VALUES($1,$2)").bind(profile).bind(item).execute(&old_pool).await.unwrap();
        let state=media_server::connect(config.clone(),true).await.unwrap();
        assert_eq!(state.server_id,installation);
        let invalidated:(bool,Option<String>)=sqlx::query_as("SELECT available,file_revision FROM media_files WHERE id=$1").bind(file).fetch_one(&state.db).await.unwrap();
        assert_eq!(invalidated,(false,None));
        let invalidated_caption:(bool,Option<String>)=sqlx::query_as("SELECT available,file_revision FROM media_subtitles WHERE id=$1").bind(subtitle).fetch_one(&state.db).await.unwrap();
        assert_eq!(invalidated_caption,(false,None));
        let cancelled:bool=sqlx::query_scalar("SELECT cancelled FROM playback_sessions WHERE id=$1").bind(playback).fetch_one(&state.db).await.unwrap();
        assert!(cancelled);
        assert!(sqlx::query("UPDATE media_files SET available=true WHERE id=$1").bind(file).execute(&state.db).await.is_err());
        assert!(job_dispatch::run_next(&state).await.unwrap());
        let rebuilt:(Uuid,String,String,Value,bool)=sqlx::query_as("SELECT id,fingerprint,file_revision,probe,available FROM media_files WHERE item_id=$1").bind(item).fetch_one(&state.db).await.unwrap();
        assert_eq!(rebuilt.0,file);
        assert_eq!(rebuilt.1,bytes);
        assert_eq!(rebuilt.2.len(),64);
        assert_eq!(rebuilt.3["format"]["tags"]["title"],"Upgrade fixture");
        assert!(rebuilt.4);
        let rebuilt_caption:(Uuid,String,String,bool)=sqlx::query_as("SELECT id,fingerprint,file_revision,available FROM media_subtitles WHERE file_id=$1").bind(file).fetch_one(&state.db).await.unwrap();
        assert_eq!(rebuilt_caption.0,subtitle);
        assert_eq!(rebuilt_caption.1,caption_hash);
        assert_eq!(rebuilt_caption.2.len(),64);
        assert!(rebuilt_caption.3);
        let saved:(f64,bool,i64,bool)=sqlx::query_as("SELECT position,watched,revision,EXISTS(SELECT 1 FROM favorites WHERE profile_id=$1 AND item_id=$2) FROM progress WHERE profile_id=$1 AND item_id=$2").bind(profile).bind(item).fetch_one(&state.db).await.unwrap();
        assert_eq!(saved,(0.25,true,9,true));
        let metadata:(String,Vec<String>)=sqlx::query_as("SELECT title,locked_fields FROM items WHERE id=$1").bind(item).fetch_one(&state.db).await.unwrap();
        assert_eq!(metadata,("Pinned title".into(),vec!["title".into()]));
        assert_eq!(jobs::fingerprint(&audio).await.unwrap(),bytes);
        assert_eq!(jobs::fingerprint(&caption).await.unwrap(),caption_hash);
        state.db.close().await;
    }).catch_unwind().await;
    old_pool.close().await;
    sqlx::query(sqlx::AssertSqlSafe(format!("DROP SCHEMA {schema} CASCADE")))
        .execute(&administrator)
        .await
        .unwrap();
    administrator.close().await;
    if let Err(panic) = outcome {
        std::panic::resume_unwind(panic);
    }
}
