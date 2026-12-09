use futures_util::FutureExt;
use media_server::{config::Config, security};
use sqlx::postgres::PgPoolOptions;
use std::borrow::Cow;
use uuid::Uuid;

#[tokio::test]
#[ignore = "Upgrades existing request coverage on the supplied PostgreSQL/Redis"]
async fn catalog_upgrade_preserves_links_pauses_unauthorized_monitors_and_reschedules_jobs() {
    dotenvy::dotenv().ok();
    let root = tempfile::tempdir().unwrap();
    let mut config = Config::load().unwrap();
    config.schema = format!("coverage_upgrade_{}", Uuid::new_v4().simple());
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
        migrations.migrations=Cow::Owned(migrations.migrations.iter().filter(|migration|migration.version<54).cloned().collect());
        migrations.run(&prior).await.unwrap();
        let account=Uuid::new_v4();let profile=Uuid::new_v4();let request=Uuid::new_v4();let indexer=Uuid::new_v4();let generation=Uuid::new_v4();
        sqlx::query("INSERT INTO accounts(id,username,password_hash,admin,adult) VALUES($1,'coverage-upgrade',$2,false,true)").bind(account).bind(pureportal_auth::password::hash_password(&security::token()).await.unwrap()).execute(&prior).await.unwrap();
        sqlx::query("INSERT INTO profiles(id,account_id,name,adult) VALUES($1,$2,'Upgrade',true)").bind(profile).bind(account).execute(&prior).await.unwrap();
        sqlx::query("INSERT INTO requests(id,profile_id,kind,title,status) VALUES($1,$2,'series','Upgrade request','monitoring')").bind(request).bind(profile).execute(&prior).await.unwrap();
        sqlx::query("INSERT INTO integrations(id,kind,name,base_url,encrypted_secret) VALUES($1,'newznab','Indexer','http://127.0.0.1:9',$2)").bind(indexer).bind(security::encrypt("upgrade-key",&config.master_key).unwrap()).execute(&prior).await.unwrap();
        sqlx::query("INSERT INTO request_search_monitors(request_id,profile_id,indexer_id,policy,enabled,interval_seconds,generation,next_search_at) VALUES($1,$2,$3,'{}',true,300,$4,now())").bind(request).bind(profile).bind(indexer).bind(generation).execute(&prior).await.unwrap();
        let mut cases=Vec::new();
        for status in ["done","failed","queued","running","absent"] {
            let library=Uuid::new_v4();let item=Uuid::new_v4();let job=Uuid::new_v4();
            sqlx::query("INSERT INTO libraries(id,name,kind,root) VALUES($1,$2,'series',$3)").bind(library).bind(status).bind(root.path().join(status).to_str().unwrap()).execute(&prior).await.unwrap();
            sqlx::query("INSERT INTO items(id,library_id,kind,title,sort_title) VALUES($1,$2,'series','Episode','episode')").bind(item).bind(library).execute(&prior).await.unwrap();
            sqlx::query("INSERT INTO request_episodes(request_id,season,episode,item_id) VALUES($1,1,$2,$3)").bind(request).bind(cases.len() as i32+1).bind(item).execute(&prior).await.unwrap();
            if status!="absent" {
                sqlx::query("INSERT INTO jobs(id,kind,payload,idempotency_key,state,attempts,lease_owner,lease_until) VALUES($1,'request_coverage',jsonb_build_object('library_id',$2::uuid),$3,$4,3,$5,now()+interval '1 minute')")
                    .bind(job).bind(library).bind(format!("request-coverage:{library}")).bind(status).bind((status=="running").then(Uuid::new_v4)).execute(&prior).await.unwrap();
            }
            cases.push((library,job,status,item));
        }
        prior.close().await;
        for _ in 0..2 {
            let state=media_server::connect(config.clone(),true).await.unwrap();
            assert_eq!(sqlx::query_scalar::<_,i64>("SELECT count(*) FROM information_schema.columns WHERE table_schema=current_schema() AND table_name='request_episodes' AND column_name='item_id'").fetch_one(&state.db).await.unwrap(),0);
            for (library,previous,status,item) in &cases {
                let rows:Vec<(Uuid,String,i32,bool)>=sqlx::query_as("SELECT id,state,attempts,reschedule_requested FROM jobs WHERE idempotency_key=$1").bind(format!("request-coverage:{library}")).fetch_all(&state.db).await.unwrap();
                assert_eq!(rows.len(),1);let (id,current,attempts,reschedule)=&rows[0];
                if *status!="absent" {assert_eq!(id,previous);}
                assert_eq!(current,if *status=="running" {"running"} else {"queued"});
                assert_eq!(*attempts,if matches!(*status,"running"|"queued") {3} else {0});
                assert_eq!(*reschedule,*status=="running");
                assert!(sqlx::query_scalar::<_,bool>("SELECT EXISTS(SELECT 1 FROM request_episode_items WHERE request_id=$1 AND item_id=$2) AND EXISTS(SELECT 1 FROM request_items WHERE request_id=$1 AND item_id=$2)").bind(request).bind(item).fetch_one(&state.db).await.unwrap());
            }
            let monitor:(bool,Uuid,Option<String>)=sqlx::query_as("SELECT enabled,generation,last_error FROM request_search_monitors WHERE request_id=$1").bind(request).fetch_one(&state.db).await.unwrap();
            assert!(!monitor.0);assert_ne!(monitor.1,generation);assert_eq!(monitor.2.as_deref(),Some("monitor_authorization_required"));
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
        std::panic::resume_unwind(error);
    }
}
