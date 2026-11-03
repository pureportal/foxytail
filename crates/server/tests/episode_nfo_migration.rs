use futures_util::FutureExt;
use media_server::config::Config;
use sqlx::postgres::PgPoolOptions;
use std::borrow::Cow;
use uuid::Uuid;

#[tokio::test]
#[ignore = "Upgrades television scan state on configured PostgreSQL/Redis in an isolated schema"]
async fn episode_metadata_upgrade_reschedules_existing_scans_without_duplicates() {
    dotenvy::dotenv().ok();
    let directory = tempfile::tempdir().unwrap();
    let mut config = Config::load().unwrap();
    config.schema = format!("test_{}", Uuid::new_v4().simple());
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
    let outcome=std::panic::AssertUnwindSafe(async {
        let mut migrations=sqlx::migrate!("./migrations");
        migrations.migrations=Cow::Owned(migrations.migrations.iter().filter(|migration|migration.version<52).cloned().collect());
        migrations.run(&prior).await.unwrap();
        let mut cases=Vec::new();
        for status in ["done","failed","queued","running","absent"] {
            let library=Uuid::new_v4();
            let job=Uuid::new_v4();
            sqlx::query("INSERT INTO libraries(id,name,kind,root) VALUES($1,$2,'series',$3)").bind(library).bind(status).bind(directory.path().join(status).to_str().unwrap()).execute(&prior).await.unwrap();
            if status!="absent" {
                sqlx::query("INSERT INTO jobs(id,kind,payload,idempotency_key,state,attempts,lease_owner,lease_until) VALUES($1,'scan',jsonb_build_object('library_id',$2::uuid),$3,$4,3,$5,now()+interval '1 minute')")
                    .bind(job).bind(library).bind(format!("scan:{library}")).bind(status).bind((status=="running").then(Uuid::new_v4)).execute(&prior).await.unwrap();
            }
            cases.push((library,job,status));
        }
        prior.close().await;
        let state=media_server::connect(config.clone(),true).await.unwrap();
        for (library,previous,status) in &cases {
            let rows:Vec<(Uuid,String,i32,bool)>=sqlx::query_as("SELECT id,state,attempts,reschedule_requested FROM jobs WHERE idempotency_key=$1").bind(format!("scan:{library}")).fetch_all(&state.db).await.unwrap();
            assert_eq!(rows.len(),1);
            let (id,current,attempts,reschedule)=&rows[0];
            if *status!="absent" { assert_eq!(id,previous); }
            assert_eq!(current,if *status=="running" {"running"} else {"queued"});
            assert_eq!(*attempts,if matches!(*status,"running"|"queued") {3} else {0});
            assert_eq!(*reschedule,*status=="running");
        }
        assert_eq!(sqlx::query_scalar::<_,i64>("SELECT count(*) FROM pg_indexes WHERE schemaname=current_schema() AND tablename='tv_episode_metadata'").fetch_one(&state.db).await.unwrap(),4);
        state.db.close().await;
        let repeated=media_server::connect(config,true).await.unwrap();
        assert_eq!(sqlx::query_scalar::<_,i64>("SELECT count(*) FROM jobs WHERE kind='scan'").fetch_one(&repeated.db).await.unwrap(),5);
        repeated.db.close().await;
    }).catch_unwind().await;
    prior.close().await;
    sqlx::query(sqlx::AssertSqlSafe(format!("DROP SCHEMA {schema} CASCADE")))
        .execute(&administrator)
        .await
        .unwrap();
    administrator.close().await;
    if let Err(error) = outcome {
        std::panic::resume_unwind(error);
    }
}
