use futures_util::FutureExt;
use media_server::config::Config;
use sqlx::postgres::PgPoolOptions;
use std::borrow::Cow;
use uuid::Uuid;

#[tokio::test]
#[ignore = "Upgrades release-group coverage jobs on the configured PostgreSQL/Redis"]
async fn album_group_upgrade_reconciles_music_without_replaying_completed_migrations() {
    dotenvy::dotenv().ok();
    let directory = tempfile::tempdir().unwrap();
    let mut config = Config::load().unwrap();
    config.schema = format!("album_upgrade_{}", Uuid::new_v4().simple());
    config.data_root = directory.path().into();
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
    let target = schema.clone();
    let prior = PgPoolOptions::new()
        .max_connections(2)
        .after_connect(move |connection, _| {
            let statement = format!("SET search_path TO {target},public");
            Box::pin(async move {
                sqlx::query(sqlx::AssertSqlSafe(statement))
                    .execute(connection)
                    .await?;
                Ok(())
            })
        })
        .connect_with(config.database.clone())
        .await
        .unwrap();
    let result = std::panic::AssertUnwindSafe(async {
        let mut migrations = sqlx::migrate!("./migrations");
        migrations.migrations = Cow::Owned(migrations.migrations.iter().filter(|migration| migration.version < 55).cloned().collect());
        migrations.run(&prior).await.unwrap();
        let mut cases = Vec::new();
        for status in ["done", "failed", "queued", "running", "absent"] {
            let library = Uuid::new_v4(); let job = Uuid::new_v4();
            sqlx::query("INSERT INTO libraries(id,name,kind,root) VALUES($1,$2,'music',$3)")
                .bind(library).bind(status).bind(directory.path().join(status).to_str().unwrap()).execute(&prior).await.unwrap();
            if status != "absent" {
                sqlx::query("INSERT INTO jobs(id,kind,payload,idempotency_key,state,attempts,available_at) VALUES($1,'request_coverage',jsonb_build_object('library_id',$2::uuid),$3,$4,3,now()+interval '1 day')")
                    .bind(job).bind(library).bind(format!("request-coverage:{library}")).bind(status).execute(&prior).await.unwrap();
            }
            cases.push((library, job, status));
        }
        let excluded = Uuid::new_v4();
        sqlx::query("INSERT INTO libraries(id,name,kind,root) VALUES($1,'Excluded movie','movie',$2)")
            .bind(excluded).bind(directory.path().join("movie").to_str().unwrap()).execute(&prior).await.unwrap();
        prior.close().await;
        let state = media_server::connect(config.clone(), true).await.unwrap();
        assert!(sqlx::query_scalar::<_,bool>("SELECT EXISTS(SELECT 1 FROM pg_indexes WHERE schemaname=current_schema() AND indexname='music_release_groups_external')").fetch_one(&state.db).await.unwrap());
        let mut sentinel = None;
        for (library, previous, status) in cases {
            let (job, current, attempts, rescheduled, due): (Uuid,String,i32,bool,bool) = sqlx::query_as("SELECT id,state,attempts,reschedule_requested,available_at<=now() FROM jobs WHERE idempotency_key=$1")
                .bind(format!("request-coverage:{library}")).fetch_one(&state.db).await.unwrap();
            if status != "absent" { assert_eq!(job, previous); }
            assert_eq!(current, if status == "running" { "running" } else { "queued" });
            assert_eq!(attempts, if matches!(status, "queued" | "running") { 3 } else { 0 });
            assert_eq!(rescheduled, status == "running"); assert!(due);
            if status == "done" { sentinel = Some(job); }
        }
        assert_eq!(sqlx::query_scalar::<_,i64>("SELECT count(*) FROM jobs WHERE idempotency_key=$1").bind(format!("request-coverage:{excluded}")).fetch_one(&state.db).await.unwrap(), 0);
        let sentinel = sentinel.unwrap();
        sqlx::query("UPDATE jobs SET state='done' WHERE id=$1").bind(sentinel).execute(&state.db).await.unwrap();
        state.db.close().await;
        let state = media_server::connect(config.clone(), true).await.unwrap();
        assert_eq!(sqlx::query_scalar::<_,String>("SELECT state FROM jobs WHERE id=$1").bind(sentinel).fetch_one(&state.db).await.unwrap(), "done");
        state.db.close().await;
    }).catch_unwind().await;
    prior.close().await;
    sqlx::query(sqlx::AssertSqlSafe(format!("DROP SCHEMA {schema} CASCADE")))
        .execute(&administrator)
        .await
        .unwrap();
    administrator.close().await;
    if let Err(error) = result {
        std::panic::resume_unwind(error);
    }
}
