use futures_util::FutureExt;
use media_server::{config::Config, security};
use sqlx::postgres::PgPoolOptions;
use std::borrow::Cow;
use uuid::Uuid;

#[tokio::test]
#[ignore = "Upgrades configured PostgreSQL/Redis in an isolated schema"]
async fn pairing_upgrades_retire_single_token_devices_and_preserve_browser_sessions() {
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
        migrations.migrations = Cow::Owned(migrations.migrations.iter().filter(|migration| migration.version<44).cloned().collect());
        migrations.run(&prior).await.unwrap();
        let installation = Uuid::new_v4(); let account = Uuid::new_v4(); let profile = Uuid::new_v4(); let session = Uuid::new_v4();
        let token = security::token();
        let browser = Uuid::new_v4();
        let browser_token = security::token();
        sqlx::query("INSERT INTO installation(id,server_id) VALUES(true,$1)").bind(installation).execute(&prior).await.unwrap();
        sqlx::query("INSERT INTO accounts(id,username,password_hash) VALUES($1,'paired-upgrade',$2)").bind(account).bind(security::hash_password(&security::token()).unwrap()).execute(&prior).await.unwrap();
        sqlx::query("INSERT INTO profiles(id,account_id,name) VALUES($1,$2,'Paired profile')").bind(profile).bind(account).execute(&prior).await.unwrap();
        sqlx::query("INSERT INTO sessions(id,account_id,profile_id,token_hash,csrf,device_name,device,expires_at) VALUES($1,$2,$3,$4,$5,'Paired device',true,now()+interval '7 days')")
            .bind(session).bind(account).bind(profile).bind(security::digest(&token)).bind(security::token()).execute(&prior).await.unwrap();
        sqlx::query("INSERT INTO sessions(id,account_id,profile_id,token_hash,csrf,device_name,device,expires_at) VALUES($1,$2,$3,$4,$5,'Browser',false,now()+interval '7 days')")
            .bind(browser).bind(account).bind(profile).bind(security::digest(&browser_token)).bind(security::token()).execute(&prior).await.unwrap();
        for status in ["pending","approved","denied","consumed"] {
            sqlx::query("INSERT INTO pairing(id,secret_hash,user_code,device_name,account_id,profile_id,status,expires_at) VALUES($1,$2,$3,'Old challenge',$4,$5,$6,now()+interval '5 minutes')")
                .bind(Uuid::new_v4()).bind(security::digest(&security::token())).bind(security::token()[..8].to_uppercase()).bind(account).bind(profile).bind(status).execute(&prior).await.unwrap();
        }
        let state = media_server::connect(config.clone(),true).await.unwrap();
        assert_eq!(state.server_id,installation);
        let remaining: i64 = sqlx::query_scalar("SELECT count(*) FROM pairing").fetch_one(&state.db).await.unwrap(); assert_eq!(remaining,0);
        let mut headers = axum::http::HeaderMap::new();
        headers.insert(axum::http::header::AUTHORIZATION,format!("Bearer {token}").parse().unwrap());
        assert_eq!(media_server::auth::authenticate(&state,&headers).await.err().unwrap().0,axum::http::StatusCode::UNAUTHORIZED);
        headers.insert(axum::http::header::AUTHORIZATION,format!("Bearer {browser_token}").parse().unwrap());
        assert_eq!(media_server::auth::authenticate(&state,&headers).await.unwrap().session_id,browser);
        let retired:bool=sqlx::query_scalar("SELECT revoked AND unlocked_until IS NULL AND access_expires_at IS NOT NULL FROM sessions WHERE id=$1").bind(session).fetch_one(&state.db).await.unwrap();
        assert!(retired);
        state.db.close().await;
        let restarted = media_server::connect(config,true).await.unwrap();
        assert_eq!(restarted.server_id,installation);
        assert_eq!(media_server::auth::authenticate(&restarted,&headers).await.unwrap().session_id,browser);
        let applied: Vec<i64> = sqlx::query_scalar("SELECT version FROM _sqlx_migrations WHERE success ORDER BY version").fetch_all(&restarted.db).await.unwrap();
        assert_eq!(applied,sqlx::migrate!("./migrations").migrations.iter().map(|migration|migration.version).collect::<Vec<_>>());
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
