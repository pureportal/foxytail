use futures_util::FutureExt;
use media_server::{
    config::Config,
    metadata::providers::{Reference, decode},
    security,
};
use serde_json::{Value, json};
use sqlx::postgres::PgPoolOptions;
use std::borrow::Cow;
use uuid::Uuid;

#[derive(Debug, PartialEq, sqlx::FromRow)]
struct EpisodeDefinition {
    request_id: Uuid,
    season: i32,
    episode: i32,
    title: Option<String>,
    provider_id: Option<String>,
}

#[tokio::test]
#[ignore = "Upgrades configured PostgreSQL/Redis in an isolated schema"]
async fn manual_episode_migration_preserves_definitions_and_binds_only_explicit_manual_scopes() {
    dotenvy::dotenv().ok();
    let root = tempfile::tempdir().unwrap();
    let mut config = Config::load().unwrap();
    config.schema = format!("test_{}", Uuid::new_v4().simple());
    config.data_root = root.path().into();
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
    let outcome=std::panic::AssertUnwindSafe(async {
        let mut migrations=sqlx::migrate!("./migrations");
        migrations.migrations=Cow::Owned(migrations.migrations.iter().filter(|migration|migration.version<51).cloned().collect());
        migrations.run(&prior).await.unwrap();
        let account=Uuid::new_v4();let profile=Uuid::new_v4();
        sqlx::query("INSERT INTO accounts(id,username,password_hash) VALUES($1,'manual-upgrade',$2)").bind(account).bind(pureportal_auth::password::hash_password(&security::token()).await.unwrap()).execute(&prior).await.unwrap();
        sqlx::query("INSERT INTO profiles(id,account_id,name) VALUES($1,$2,'Manual upgrade')").bind(profile).bind(account).execute(&prior).await.unwrap();
        let ordered=Uuid::new_v4();let absolute=Uuid::new_v4();let retained=Uuid::new_v4();let season=Uuid::new_v4();let provider=Uuid::new_v4();
        let patch=decode("tmdb",&Reference{entity:"tv".into(),id:"42".into(),locale:"en".into()},json!({"id":42,"name":"Provider series","adult":false,"seasons":[{"season_number":2}]}),media_server::metadata::providers::ContentScope::General).unwrap();
        for(id,kind,scope,source)in[
            (ordered,"series",json!({"type":"episode","season":2,"episode":3}),Some(Value::Null)),
            (absolute,"anime",json!({"type":"absolute_episode","episode":17}),None),
            (retained,"series",json!({"type":"episode","season":2,"episode":5}),None),
            (season,"series",json!({"type":"season","season":2}),None),
            (provider,"series",json!({"type":"episode","season":2,"episode":7}),Some(json!(patch))),
        ]{
            sqlx::query("INSERT INTO requests(id,profile_id,kind,title,scope,source_metadata,status) VALUES($1,$2,$3,$4,$5,$6,'monitoring')")
                .bind(id).bind(profile).bind(kind).bind(id.to_string()).bind(scope).bind(source).execute(&prior).await.unwrap();
        }
        sqlx::query("INSERT INTO request_episodes(request_id,season,episode,title) VALUES($1,2,5,'Preserved title')").bind(retained).execute(&prior).await.unwrap();
        sqlx::query("INSERT INTO request_episodes(request_id,season,episode,provider_id) VALUES($1,2,7,'42007')").bind(provider).execute(&prior).await.unwrap();
        for _ in 0..2 {
            let state=media_server::connect(config.clone(),true).await.unwrap();
            let rows:Vec<EpisodeDefinition>=sqlx::query_as("SELECT request_id,season,episode,title,provider_id FROM request_episodes ORDER BY request_id")
                .fetch_all(&state.db).await.unwrap();
            assert_eq!(rows.len(),4);
            for (request_id,season,episode,title,provider_id) in [(ordered,2,3,None,None),(absolute,0,17,None,None),(retained,2,5,Some("Preserved title".to_owned()),None),(provider,2,7,None,Some("42007".to_owned()))] {
                let expected=EpisodeDefinition{request_id,season,episode,title,provider_id};
                assert!(rows.contains(&expected),"Missing migrated episode: {expected:?}");
            }
            assert!(sqlx::query_scalar::<_,bool>("SELECT source_metadata IS NULL FROM requests WHERE id=$1").bind(ordered).fetch_one(&state.db).await.unwrap());
            assert_eq!(sqlx::query_scalar::<_,i64>("SELECT count(*) FROM request_episodes WHERE request_id=$1").bind(season).fetch_one(&state.db).await.unwrap(),0);
            let versions:Vec<i64>=sqlx::query_scalar("SELECT version FROM _sqlx_migrations WHERE success ORDER BY version").fetch_all(&state.db).await.unwrap();
            assert_eq!(versions,sqlx::migrate!("./migrations").migrations.iter().map(|migration|migration.version).collect::<Vec<_>>());
            state.db.close().await;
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
