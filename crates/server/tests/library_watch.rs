#[path = "support/job_dispatch.rs"]
mod job_dispatch;

use futures_util::FutureExt;
use media_server::{AppState, catalog::watch, config::Config};
use sqlx::PgConnection;
use std::{path::Path, time::Duration};
use uuid::Uuid;

async fn wait_for(state: &AppState, sql: &str, library: Uuid, phase: &str) {
    tokio::time::timeout(Duration::from_secs(25), async {
        loop {
            if sqlx::query_scalar::<_, bool>(sqlx::AssertSqlSafe(sql))
                .bind(library)
                .fetch_one(&state.db)
                .await
                .unwrap()
            {
                break;
            }
            tokio::time::sleep(Duration::from_millis(100)).await;
        }
    })
    .await
    .unwrap_or_else(|_| panic!("Filesystem change was not reconciled during {phase}"));
}

async fn scan_pending(state: &AppState) {
    while job_dispatch::run_next(state).await.unwrap() {}
}

async fn lock_available(connection: &mut PgConnection, schema: &str) -> bool {
    sqlx::query_scalar("SELECT pg_try_advisory_lock(hashtextextended($1,0))")
        .bind(format!("foxytail:{schema}:library_watch"))
        .fetch_one(connection)
        .await
        .unwrap()
}

#[tokio::test]
#[ignore = "Uses configured PostgreSQL, Redis and FFmpeg in an isolated schema"]
async fn filesystem_hints_scan_real_media_recover_roots_and_release_leadership() {
    dotenvy::dotenv().ok();
    let mut config = Config::load().unwrap();
    config.schema = format!("test_{}", Uuid::new_v4().simple());
    let schema = config.schema.clone();
    let temporary = tempfile::tempdir().unwrap();
    let root = tokio::fs::canonicalize(temporary.path()).await.unwrap();
    config.data_root = root.clone();
    let state = media_server::connect(config, true).await.unwrap();
    let media = root.join("watched");
    let disabled = root.join("disabled");
    tokio::fs::create_dir(&media).await.unwrap();
    tokio::fs::create_dir(&disabled).await.unwrap();
    let fixture = root.join("fixture.flac");
    assert!(
        tokio::process::Command::new(&state.config.ffmpeg)
            .args([
                "-hide_banner",
                "-loglevel",
                "error",
                "-f",
                "lavfi",
                "-i",
                "sine=duration=1",
                "-c:a",
                "flac"
            ])
            .arg(&fixture)
            .status()
            .await
            .unwrap()
            .success()
    );
    let id = Uuid::new_v4();
    let disabled_id = Uuid::new_v4();
    for (library, path, interval) in [(id, &media, Some(300)), (disabled_id, &disabled, None)] {
        sqlx::query("WITH library AS (INSERT INTO libraries(id,name,scan_interval_seconds,next_scan_at) VALUES($1,'Watch fixture',$3,CASE WHEN $3::integer IS NOT NULL THEN now()+interval '1 hour' ELSE NULL END) RETURNING id) INSERT INTO library_folders(id,library_id,kind,path,section,root) SELECT gen_random_uuid(),id,'music',$2,'music',$2 FROM library")
            .bind(library).bind(path.to_string_lossy().as_ref()).bind(interval).execute(&state.db).await.unwrap();
    }
    let first_state = state.clone();
    let first = tokio::spawn(async move { watch::run(&first_state).await });
    let second_state = state.clone();
    let second = tokio::spawn(async move { watch::run(&second_state).await });
    let outcome = std::panic::AssertUnwindSafe(async {
        wait_for(&state,"SELECT EXISTS(SELECT 1 FROM jobs WHERE payload->>'library_id'=$1::text AND state='queued')",id,"registration").await;
        scan_pending(&state).await;
        let mut contender = state.db.acquire().await.unwrap();
        contender.close_on_drop();
        assert!(!lock_available(&mut contender,&schema).await);
        tokio::fs::copy(&fixture,media.join("First.flac")).await.unwrap();
        wait_for(&state,"SELECT EXISTS(SELECT 1 FROM jobs WHERE payload->>'library_id'=$1::text AND state='queued')",id,"file creation").await;
        scan_pending(&state).await;
        let (file, fingerprint):(Uuid,String)=sqlx::query_as("SELECT f.id,f.fingerprint FROM media_files f JOIN items i ON i.id=f.item_id WHERE i.library_id=$1").bind(id).fetch_one(&state.db).await.unwrap();
        let deadline:chrono::DateTime<chrono::Utc>=sqlx::query_scalar("SELECT next_scan_at FROM libraries WHERE id=$1").bind(id).fetch_one(&state.db).await.unwrap();
        assert!(deadline>chrono::Utc::now()+chrono::Duration::minutes(30));
        tokio::fs::write(media.join("First.nfo"),"<song><title>Changed local title</title></song>").await.unwrap();
        wait_for(&state,"SELECT EXISTS(SELECT 1 FROM jobs WHERE payload->>'library_id'=$1::text AND state='queued')",id,"metadata edit").await;
        scan_pending(&state).await;
        let retained:(Uuid,String)=sqlx::query_as("SELECT f.id,f.fingerprint FROM media_files f JOIN items i ON i.id=f.item_id WHERE i.library_id=$1").bind(id).fetch_one(&state.db).await.unwrap();
        assert_eq!(retained,(file,fingerprint));
        let title:String=sqlx::query_scalar("SELECT title FROM items WHERE library_id=$1").bind(id).fetch_one(&state.db).await.unwrap();
        assert_eq!(title,"Changed local title");
        let key=format!("scan:{id}");
        sqlx::query("UPDATE jobs SET state='running',reschedule_requested=false WHERE idempotency_key=$1").bind(&key).execute(&state.db).await.unwrap();
        let nested=media.join("nested");
        tokio::fs::create_dir(&nested).await.unwrap();
        tokio::fs::copy(&fixture,nested.join("Second.flac")).await.unwrap();
        wait_for(&state,"SELECT EXISTS(SELECT 1 FROM jobs WHERE payload->>'library_id'=$1::text AND state='running' AND reschedule_requested)",id,"nested write during a scan").await;
        let jobs:i64=sqlx::query_scalar("SELECT count(*) FROM jobs WHERE idempotency_key=$1").bind(&key).fetch_one(&state.db).await.unwrap();
        assert_eq!(jobs,1);
        sqlx::query("UPDATE jobs SET state='queued',reschedule_requested=false WHERE idempotency_key=$1").bind(&key).execute(&state.db).await.unwrap();
        scan_pending(&state).await;
        let count:i64=sqlx::query_scalar("SELECT count(*) FROM items WHERE library_id=$1").bind(id).fetch_one(&state.db).await.unwrap();
        assert_eq!(count,2);
        let detached=root.join("detached");
        tokio::fs::rename(&media,&detached).await.unwrap();
        wait_for(&state,"SELECT EXISTS(SELECT 1 FROM jobs WHERE payload->>'library_id'=$1::text AND state='queued')",id,"root disappearance").await;
        scan_pending(&state).await;
        let available:bool=sqlx::query_scalar("SELECT available FROM libraries WHERE id=$1").bind(id).fetch_one(&state.db).await.unwrap();
        assert!(!available);
        let retained:i64=sqlx::query_scalar("SELECT count(*) FROM items WHERE library_id=$1").bind(id).fetch_one(&state.db).await.unwrap();
        assert_eq!(retained,2);
        tokio::fs::rename(&detached,&media).await.unwrap();
        wait_for(&state,"SELECT EXISTS(SELECT 1 FROM jobs WHERE payload->>'library_id'=$1::text AND state='queued')",id,"root restoration").await;
        scan_pending(&state).await;
        let available:bool=sqlx::query_scalar("SELECT available FROM libraries WHERE id=$1").bind(id).fetch_one(&state.db).await.unwrap();
        assert!(available);
        sqlx::query("UPDATE libraries SET scan_interval_seconds=NULL,next_scan_at=NULL,scan_schedule_revision=scan_schedule_revision+1 WHERE id=$1").bind(id).execute(&state.db).await.unwrap();
        tokio::fs::copy(&fixture,media.join("After disable.flac")).await.unwrap();
        tokio::fs::copy(&fixture,disabled.join("Never enabled.flac")).await.unwrap();
        tokio::time::sleep(Duration::from_secs(8)).await;
        scan_pending(&state).await;
        let unchanged:i64=sqlx::query_scalar("SELECT count(*) FROM items WHERE library_id=$1").bind(id).fetch_one(&state.db).await.unwrap();
        assert_eq!(unchanged,2);
        let absent:i64=sqlx::query_scalar("SELECT count(*) FROM jobs WHERE payload->>'library_id'=$1::text").bind(disabled_id).fetch_one(&state.db).await.unwrap();
        assert_eq!(absent,0);
        assert!(Path::new(&media).join("After disable.flac").exists());
    }).catch_unwind().await;
    first.abort();
    second.abort();
    let _ = tokio::join!(first, second);
    let mut contender = state.db.acquire().await.unwrap();
    contender.close_on_drop();
    tokio::time::timeout(Duration::from_secs(10), async {
        loop {
            if lock_available(&mut contender, &schema).await {
                break;
            }
            tokio::time::sleep(Duration::from_millis(100)).await;
        }
    })
    .await
    .expect("Cancelled watcher retained its leader lease");
    contender.close().await.unwrap();
    sqlx::query(sqlx::AssertSqlSafe(format!("DROP SCHEMA {schema} CASCADE")))
        .execute(&state.db)
        .await
        .unwrap();
    state.db.close().await;
    if let Err(panic) = outcome {
        std::panic::resume_unwind(panic);
    }
}
