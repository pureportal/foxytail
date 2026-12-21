use futures_util::FutureExt;
use media_server::config::Config;
use serde_json::{Value, json};
use sqlx::postgres::PgPoolOptions;
use std::borrow::Cow;
use uuid::Uuid;

#[tokio::test]
#[ignore = "Upgrades existing music identities against configured PostgreSQL/Redis"]
async fn music_entity_upgrade_preserves_ids_and_sources_and_does_not_repeat_on_restart() {
    dotenvy::dotenv().ok();
    let root = tempfile::tempdir().unwrap();
    let mut config = Config::load().unwrap();
    config.schema = format!("music_upgrade_{}", Uuid::new_v4().simple());
    config.data_root = tokio::fs::canonicalize(root.path()).await.unwrap();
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
    let search_schema = schema.clone();
    let prior = PgPoolOptions::new()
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
    let outcome = std::panic::AssertUnwindSafe(async {
        let mut migrations = sqlx::migrate!("./migrations");
        let latest = migrations.migrations.iter().map(|migration| migration.version).max().unwrap();
        migrations.migrations = Cow::Owned(migrations.migrations.iter().filter(|migration| migration.version < 60).cloned().collect());
        migrations.run(&prior).await.unwrap();
        let library = Uuid::new_v4();
        let artist = Uuid::new_v4();
        let group = Uuid::new_v4();
        let release = Uuid::new_v4();
        let external = Uuid::new_v4();
        sqlx::query("INSERT INTO libraries(id,name,kind,root) VALUES($1,'Existing music','music',$2)").bind(library).bind(root.path().to_str().unwrap()).execute(&prior).await.unwrap();
        sqlx::query("INSERT INTO music_artists(id,library_id,identity_key,name,sort_name,external_id,identity_review) VALUES($1,$2,'existing-artist','Existing artist','existing artist',$3,false)").bind(artist).bind(library).bind(external).execute(&prior).await.unwrap();
        sqlx::query("INSERT INTO music_release_groups(id,library_id,identity_key,title) VALUES($1,$2,'existing-group','Existing album')").bind(group).bind(library).execute(&prior).await.unwrap();
        sqlx::query("INSERT INTO music_releases(id,library_id,group_id,identity_key,title,sort_title,edition,catalog_number,label,year,external_id) VALUES($1,$2,$3,'existing-release','Existing album','existing album','First edition','CAT-1','Existing label',2001,$4)").bind(release).bind(library).bind(group).bind(external).execute(&prior).await.unwrap();
        let state = media_server::connect(config.clone(), true).await.unwrap();
        let source: Value = sqlx::query_scalar("SELECT source_fields FROM music_releases WHERE id=$1").bind(release).fetch_one(&state.db).await.unwrap();
        assert_eq!(source, json!({"title":"Existing album","edition":"First edition","catalog_number":"CAT-1","label":"Existing label","year":2001}));
        sqlx::query("UPDATE music_artists SET overrides='{\"name\":\"Edited artist\"}' WHERE id=$1").bind(artist).execute(&state.db).await.unwrap();
        sqlx::query("UPDATE music_releases SET overrides='{\"title\":\"Edited album\",\"edition\":null}' WHERE id=$1").bind(release).execute(&state.db).await.unwrap();
        state.db.close().await;
        let restarted = media_server::connect(config, true).await.unwrap();
        let artist_state: Value = sqlx::query_scalar("SELECT jsonb_build_object('name',name,'sort_name',sort_name,'revision',revision,'external_id',external_id,'identity_key',identity_key,'source',source_fields) FROM music_artists WHERE id=$1").bind(artist).fetch_one(&restarted.db).await.unwrap();
        assert_eq!(artist_state, json!({"name":"Edited artist","sort_name":"edited artist","revision":1,"external_id":external,"identity_key":"existing-artist","source":{"name":"Existing artist"}}));
        let release_state: Value = sqlx::query_scalar("SELECT jsonb_build_object('title',title,'sort_title',sort_title,'edition',edition,'revision',revision,'external_id',external_id,'group_id',group_id,'source',source_fields) FROM music_releases WHERE id=$1").bind(release).fetch_one(&restarted.db).await.unwrap();
        assert_eq!(release_state, json!({"title":"Edited album","sort_title":"edited album","edition":null,"revision":1,"external_id":external,"group_id":group,"source":source}));
        assert_eq!(sqlx::query_scalar::<_,i64>("SELECT max(version) FROM _sqlx_migrations WHERE success").fetch_one(&restarted.db).await.unwrap(),latest);
        assert_eq!(sqlx::query_scalar::<_,i64>("SELECT count(*) FROM music_entity_history").fetch_one(&restarted.db).await.unwrap(),0);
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
