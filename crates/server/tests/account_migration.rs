use futures_util::FutureExt;
use media_server::{config::Config, security};
use sqlx::postgres::PgPoolOptions;
use std::borrow::Cow;
use uuid::Uuid;

#[tokio::test]
#[ignore = "Upgrades existing account state on configured PostgreSQL/Redis in an isolated schema"]
async fn extra_profiles_become_accounts_that_keep_their_sessions_and_data() {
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
        migrations.migrations = Cow::Owned(
            migrations
                .migrations
                .iter()
                .filter(|migration| migration.version < 79)
                .cloned()
                .collect(),
        );
        migrations.run(&prior).await.unwrap();
        let password = pureportal_auth::password::hash_password("Shared household password").await.unwrap();
        let pin = pureportal_auth::password::hash_password("2468").await.unwrap();
        let account = Uuid::new_v4();
        let taken = Uuid::new_v4();
        let adult = Uuid::new_v4();
        let kids = Uuid::new_v4();
        let session = Uuid::new_v4();
        let token = security::token();
        sqlx::query("INSERT INTO accounts(id,username,password_hash,admin,adult,pin_hash) VALUES($1,'family',$2,true,true,$3),($4,'kids',$2,false,false,NULL)")
            .bind(account).bind(&password).bind(&pin).bind(taken).execute(&prior).await.unwrap();
        sqlx::query("INSERT INTO profiles(id,account_id,name,adult) VALUES($1,$2,'Parents',true),($3,$2,'Kids',false),(gen_random_uuid(),$4,'kids',false)")
            .bind(adult).bind(account).bind(kids).bind(taken).execute(&prior).await.unwrap();
        sqlx::query("INSERT INTO sessions(id,account_id,profile_id,token_hash,csrf,device_name,expires_at) VALUES($1,$2,$3,$4,$5,'Kids tablet',now()+interval '1 hour')")
            .bind(session).bind(account).bind(kids).bind(security::digest(&token)).bind(security::token()).execute(&prior).await.unwrap();
        prior.close().await;
        let state = media_server::connect(config.clone(), true).await.unwrap();
        let kept: (Uuid, String, bool, bool, bool) = sqlx::query_as("SELECT a.id,u.display_name,a.admin,a.adult,a.pin_hash IS NOT NULL FROM accounts a JOIN users u ON u.id=a.id JOIN profiles p ON p.account_id=a.id WHERE p.id=$1")
            .bind(adult).fetch_one(&state.db).await.unwrap();
        assert_eq!(kept, (account, "Parents".into(), true, true, true));
        let split: (Uuid, String, bool, bool, bool) = sqlx::query_as("SELECT a.id,u.display_name,a.admin,a.adult,a.pin_hash IS NOT NULL FROM accounts a JOIN users u ON u.id=a.id JOIN profiles p ON p.account_id=a.id WHERE p.id=$1")
            .bind(kids).fetch_one(&state.db).await.unwrap();
        assert_ne!(split.0, account);
        assert_eq!(split.1, "Kids");
        assert_eq!((split.2, split.3, split.4), (false, false, true));
        let credentials: i64 = sqlx::query_scalar("SELECT count(*) FROM auth_passwords")
            .fetch_one(&state.db).await.unwrap();
        assert_eq!(credentials, 0);
        let session_state: (Uuid, bool) = sqlx::query_as("SELECT account_id,revoked FROM sessions WHERE id=$1")
            .bind(session).fetch_one(&state.db).await.unwrap();
        assert_eq!(session_state, (split.0, true));
        let mut headers = axum::http::HeaderMap::new();
        headers.insert(axum::http::header::AUTHORIZATION, format!("Bearer {token}").parse().unwrap());
        assert!(media_server::auth::authenticate(&state, &headers).await.is_err());
        let duplicate = sqlx::query("INSERT INTO profiles(id,account_id,name) VALUES(gen_random_uuid(),$1,'Second')")
            .bind(account).execute(&state.db).await.unwrap_err();
        assert_eq!(duplicate.as_database_error().unwrap().code().as_deref(), Some("23505"));
        state.db.close().await;
    })
    .catch_unwind()
    .await;
    sqlx::query(sqlx::AssertSqlSafe(format!("DROP SCHEMA {schema} CASCADE")))
        .execute(&administrator)
        .await
        .unwrap();
    if let Err(error) = outcome {
        std::panic::resume_unwind(error);
    }
}
