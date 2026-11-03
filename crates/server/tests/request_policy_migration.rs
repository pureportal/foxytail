use futures_util::FutureExt;
use media_server::config::Config;
use sqlx::postgres::PgPoolOptions;
use std::borrow::Cow;
use uuid::Uuid;

#[tokio::test]
#[ignore = "Upgrades configured PostgreSQL/Redis in an isolated schema"]
async fn approval_migration_preserves_existing_limits_revisions_and_quota_charges() {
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
            let query = format!("SET search_path TO {target},public");
            Box::pin(async move {
                sqlx::query(sqlx::AssertSqlSafe(query))
                    .execute(connection)
                    .await?;
                Ok(())
            })
        })
        .connect_with(config.database.clone())
        .await
        .unwrap();
    let outcome = std::panic::AssertUnwindSafe(async {
        let mut migrations = sqlx::migrate!("./migrations");
        migrations.migrations = Cow::Owned(migrations.migrations.iter().filter(|migration|migration.version<50).cloned().collect());
        migrations.run(&prior).await.unwrap();
        let account = Uuid::new_v4();
        let profile = Uuid::new_v4();
        let request = Uuid::new_v4();
        sqlx::query("INSERT INTO accounts(id,username,password_hash) VALUES($1,'policy-upgrade','unused-test-hash')")
            .bind(account).execute(&prior).await.unwrap();
        sqlx::query("INSERT INTO profiles(id,account_id,name) VALUES($1,$2,'Policy upgrade')")
            .bind(profile).bind(account).execute(&prior).await.unwrap();
        sqlx::query("INSERT INTO request_quota_policies(profile_id,protected,daily_limit,revision) VALUES($1,false,2,7),($1,true,0,9)")
            .bind(profile).execute(&prior).await.unwrap();
        sqlx::query("INSERT INTO request_quota_usage(profile_id,request_id,protected) VALUES($1,$2,false)")
            .bind(profile).bind(request).execute(&prior).await.unwrap();
        let used_at: chrono::DateTime<chrono::Utc> = sqlx::query_scalar("SELECT used_at FROM request_quota_usage WHERE profile_id=$1")
            .bind(profile).fetch_one(&prior).await.unwrap();
        for _ in 0..2 {
            let current = media_server::connect(config.clone(),true).await.unwrap();
            let policies: Vec<(bool,Option<i32>,i64,bool)> = sqlx::query_as("SELECT protected,daily_limit,revision,auto_approve FROM request_policies WHERE profile_id=$1 ORDER BY protected")
                .bind(profile).fetch_all(&current.db).await.unwrap();
            assert_eq!(policies,vec![(false,Some(2),7,false),(true,Some(0),9,false)]);
            let usage: Vec<(Uuid,bool,chrono::DateTime<chrono::Utc>)> = sqlx::query_as("SELECT request_id,protected,used_at FROM request_quota_usage WHERE profile_id=$1")
                .bind(profile).fetch_all(&current.db).await.unwrap();
            assert_eq!(usage,vec![(request,false,used_at)]);
            let obsolete: bool = sqlx::query_scalar("SELECT to_regclass('request_quota_policies') IS NULL")
                .fetch_one(&current.db).await.unwrap();
            assert!(obsolete);
            let versions: Vec<i64> = sqlx::query_scalar("SELECT version FROM _sqlx_migrations WHERE success ORDER BY version")
                .fetch_all(&current.db).await.unwrap();
            assert_eq!(versions,sqlx::migrate!("./migrations").migrations.iter().map(|migration|migration.version).collect::<Vec<_>>());
            current.db.close().await;
        }
        sqlx::query("DELETE FROM profiles WHERE id=$1").bind(profile).execute(&prior).await.unwrap();
        for table in ["request_policies","request_quota_usage"] {
            let count: i64 = sqlx::query_scalar(sqlx::AssertSqlSafe(format!("SELECT count(*) FROM {table} WHERE profile_id=$1")))
                .bind(profile).fetch_one(&prior).await.unwrap();
            assert_eq!(count,0);
        }
    }).catch_unwind().await;
    prior.close().await;
    sqlx::query(sqlx::AssertSqlSafe(format!("DROP SCHEMA {schema} CASCADE")))
        .execute(&administrator)
        .await
        .unwrap();
    administrator.close().await;
    if let Err(error) = outcome {
        std::panic::resume_unwind(error)
    }
}
