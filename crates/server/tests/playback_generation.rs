#[path = "support/locks.rs"]
mod locks;
#[path = "support/server.rs"]
mod server;
#[path = "support/playback_cache.rs"]
mod support;

use locks::blocked_by;
use media_server::{jobs, security};
use std::time::Duration;
use support::{encoded, remux, run_case};
use tokio::{sync::oneshot, task::JoinHandle};
use uuid::Uuid;

struct CancelTask<T>(JoinHandle<T>);

impl<T> Drop for CancelTask<T> {
    fn drop(&mut self) {
        self.0.abort();
    }
}

#[tokio::test]
#[ignore = "Uses configured PostgreSQL/Redis and real FFmpeg in isolated storage"]
async fn superseded_generations_cannot_publish_assets_or_fail_the_replacement() {
    run_case(|fixture| async move {
        let original = jobs::fingerprint(&fixture.movie).await.unwrap();
        sqlx::query("CREATE FUNCTION hold_generation_preparation() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN IF NEW.state='building' AND OLD.state IS DISTINCT FROM NEW.state THEN PERFORM pg_advisory_xact_lock(hashtextextended(current_schema() || ':generation-preparation-test',0)); END IF; RETURN NEW; END; $$")
            .execute(&fixture.state.db).await.unwrap();
        sqlx::query("CREATE TRIGGER hold_generation_preparation AFTER UPDATE OF state ON playback_artifacts FOR EACH ROW EXECUTE FUNCTION hold_generation_preparation()")
            .execute(&fixture.state.db).await.unwrap();

        for (request, asset_name) in [
            (remux(), "segment_999999.m4s"),
            (encoded(160, 90), "init.mp4"),
        ] {
            let session = fixture.create(request.clone(), &fixture.token).await;
            let shared = fixture.create(request, &fixture.second).await;
            let artifact = fixture.artifact(&session).await;
            assert_eq!(artifact.0, fixture.artifact(&shared).await.0);
            let library: Uuid = sqlx::query_scalar("SELECT library_id FROM playback_artifacts WHERE id=$1")
                .bind(artifact.0).fetch_one(&fixture.state.db).await.unwrap();
            assert_eq!(library, fixture.library);

            let mut barrier = fixture.state.db.begin().await.unwrap();
            sqlx::query("SELECT pg_advisory_xact_lock(hashtextextended(current_schema() || ':generation-preparation-test',0))")
                .execute(&mut *barrier).await.unwrap();
            let barrier_pid: i32 = sqlx::query_scalar("SELECT pg_backend_pid()")
                .fetch_one(&mut *barrier).await.unwrap();
            let worker_state = fixture.state.clone();
            let mut worker = CancelTask(tokio::spawn(async move {
                jobs::run_one(&worker_state, jobs::Workload::Playback).await
            }));
            let preparing_pid = blocked_by(&fixture.state.db, barrier_pid).await;

            let database = fixture.state.db.clone();
            let (waiting, reached) = oneshot::channel();
            let mut replacement_lock = CancelTask(tokio::spawn(async move {
                let mut hold = database.begin().await.unwrap();
                let pid: i32 = sqlx::query_scalar("SELECT pg_backend_pid()")
                    .fetch_one(&mut *hold).await.unwrap();
                waiting.send(pid).unwrap();
                sqlx::query("SELECT pg_advisory_xact_lock(hashtextextended(current_schema() || ':playback-cache',0))")
                    .execute(&mut *hold).await.unwrap();
                hold
            }));
            let replacing_pid = tokio::time::timeout(Duration::from_secs(10), reached)
                .await.unwrap().unwrap();
            assert_eq!(blocked_by(&fixture.state.db, preparing_pid).await, replacing_pid);
            barrier.commit().await.unwrap();
            let mut replacement = tokio::time::timeout(Duration::from_secs(10), &mut replacement_lock.0)
                .await.unwrap().unwrap();
            blocked_by(&fixture.state.db, replacing_pid).await;

            let current = fixture.artifact(&session).await;
            let generation = Uuid::new_v4();
            let directory = fixture.directory((current.0, generation, current.2, 0));
            tokio::fs::create_dir_all(&directory).await.unwrap();
            let replacement_bytes = b"replacement generation asset";
            tokio::fs::write(directory.join(asset_name), replacement_bytes).await.unwrap();
            let revision = security::digest("replacement generation revision");
            sqlx::query("UPDATE playback_artifacts SET generation=$2,state='building',bytes=0,error_code=NULL WHERE id=$1")
                .bind(current.0).bind(generation).execute(&mut *replacement).await.unwrap();
            sqlx::query("INSERT INTO playback_assets(artifact_id,name,size,file_revision) VALUES($1,$2,$3,$4)")
                .bind(current.0).bind(asset_name).bind(replacement_bytes.len() as i64).bind(&revision)
                .execute(&mut *replacement).await.unwrap();
            replacement.commit().await.unwrap();

            assert!(tokio::time::timeout(Duration::from_secs(30), &mut worker.0)
                .await.expect("The superseded worker did not stop").unwrap().unwrap());
            let job: (String, i32, Option<String>) = sqlx::query_as("SELECT state,attempts,error_code FROM jobs WHERE kind='transcode' AND payload->>'artifact_id'=$1")
                .bind(current.0.to_string()).fetch_one(&fixture.state.db).await.unwrap();
            assert_eq!(job, ("queued".into(), 1, Some("job_failed".into())));
            let state: (Uuid, String, Option<String>) = sqlx::query_as("SELECT generation,state,error_code FROM playback_artifacts WHERE id=$1")
                .bind(current.0).fetch_one(&fixture.state.db).await.unwrap();
            assert_eq!(state, (generation, "building".into(), None));
            let assets: Vec<(String, i64, String)> = sqlx::query_as("SELECT name,size,file_revision FROM playback_assets WHERE artifact_id=$1 ORDER BY name")
                .bind(current.0).fetch_all(&fixture.state.db).await.unwrap();
            assert_eq!(assets, vec![(asset_name.into(), replacement_bytes.len() as i64, revision)]);
            assert_eq!(tokio::fs::read(directory.join(asset_name)).await.unwrap(), replacement_bytes);
            sqlx::query("UPDATE jobs SET state='done' WHERE kind='transcode' AND payload->>'artifact_id'=$1")
                .bind(current.0.to_string()).execute(&fixture.state.db).await.unwrap();
        }
        assert_eq!(jobs::fingerprint(&fixture.movie).await.unwrap(), original);
    }).await;
}
