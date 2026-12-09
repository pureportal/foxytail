use futures_util::FutureExt;
use media_server::{config::Config, security};
use sqlx::postgres::PgPoolOptions;
use std::borrow::Cow;
use uuid::Uuid;

#[tokio::test]
#[ignore = "Upgrades existing permission state on configured PostgreSQL/Redis in an isolated schema"]
async fn permission_migration_preserves_installation_sessions_catalog_and_existing_grants() {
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
            let sql = format!("SET search_path TO {target},public");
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
    let outcome = std::panic::AssertUnwindSafe(async {
        let mut migrations = sqlx::migrate!("./migrations");
        migrations.migrations = Cow::Owned(migrations.migrations.iter().filter(|migration| migration.version < 37).cloned().collect());
        migrations.run(&prior).await.unwrap();
        let installation = Uuid::new_v4();
        let account = Uuid::new_v4();
        let profile = Uuid::new_v4();
        let session = Uuid::new_v4();
        let library = Uuid::new_v4();
        let item = Uuid::new_v4();
        let token = security::token();
        sqlx::query("INSERT INTO installation(id,server_id) VALUES(true,$1)").bind(installation).execute(&prior).await.unwrap();
        sqlx::query("INSERT INTO accounts(id,username,password_hash,admin,adult) VALUES($1,'upgrade-permissions',$2,false,true)")
            .bind(account).bind(pureportal_auth::password::hash_password(&security::token()).await.unwrap()).execute(&prior).await.unwrap();
        sqlx::query("INSERT INTO profiles(id,account_id,name,adult) VALUES($1,$2,'Existing profile',true)")
            .bind(profile).bind(account).execute(&prior).await.unwrap();
        sqlx::query("INSERT INTO sessions(id,account_id,profile_id,token_hash,csrf,device_name,expires_at) VALUES($1,$2,$3,$4,$5,'Existing device',now()+interval '1 hour')")
            .bind(session).bind(account).bind(profile).bind(security::digest(&token)).bind(security::token()).execute(&prior).await.unwrap();
        sqlx::query("INSERT INTO libraries(id,name,kind,root) VALUES($1,'Existing library','movie',$2)")
            .bind(library).bind(directory.path().to_str().unwrap()).execute(&prior).await.unwrap();
        sqlx::query("INSERT INTO library_grants(library_id,profile_id) VALUES($1,$2)").bind(library).bind(profile).execute(&prior).await.unwrap();
        sqlx::query("INSERT INTO items(id,library_id,kind,title,sort_title) VALUES($1,$2,'movie','Existing item','existing item')")
            .bind(item).bind(library).execute(&prior).await.unwrap();
        sqlx::query("INSERT INTO favorites(profile_id,item_id) VALUES($1,$2)").bind(profile).bind(item).execute(&prior).await.unwrap();
        sqlx::query("INSERT INTO progress(profile_id,item_id,position,duration,revision) VALUES($1,$2,12,60,9)")
            .bind(profile).bind(item).execute(&prior).await.unwrap();
        prior.close().await;
        let state = media_server::connect(config.clone(), true).await.unwrap();
        assert_eq!(state.server_id, installation);
        let mut headers = axum::http::HeaderMap::new();
        headers.insert(axum::http::header::AUTHORIZATION, format!("Bearer {token}").parse().unwrap());
        let identity = media_server::auth::authenticate(&state, &headers).await.unwrap();
        assert_eq!(identity.profile_id, profile);
        assert_eq!(identity.session_id, session);
        assert!(!identity.permissions_version.is_nil());
        let version = identity.permissions_version;
        let favorite: bool = sqlx::query_scalar("SELECT EXISTS(SELECT 1 FROM favorites WHERE profile_id=$1 AND item_id=$2)")
            .bind(profile).bind(item).fetch_one(&state.db).await.unwrap();
        assert!(favorite);
        let progress: (f64, i64) = sqlx::query_as("SELECT position,revision FROM progress WHERE profile_id=$1 AND item_id=$2")
            .bind(profile).bind(item).fetch_one(&state.db).await.unwrap();
        assert_eq!(progress, (12.0, 9));
        let granted: bool = sqlx::query_scalar("SELECT EXISTS(SELECT 1 FROM library_grants WHERE profile_id=$1 AND library_id=$2)")
            .bind(profile).bind(library).fetch_one(&state.db).await.unwrap();
        assert!(granted);
        state.db.close().await;
        let restarted = media_server::connect(config, true).await.unwrap();
        assert_eq!(restarted.server_id, installation);
        assert_eq!(media_server::auth::authenticate(&restarted, &headers).await.unwrap().permissions_version, version);
        sqlx::query("DELETE FROM library_grants WHERE profile_id=$1 AND library_id=$2").bind(profile).bind(library).execute(&restarted.db).await.unwrap();
        assert_ne!(media_server::auth::authenticate(&restarted, &headers).await.unwrap().permissions_version, version);
        restarted.db.close().await;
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
