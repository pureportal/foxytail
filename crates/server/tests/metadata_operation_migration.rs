#[path = "support/job_dispatch.rs"]
mod job_dispatch;

#[path = "support/server.rs"]
mod server;

use futures_util::FutureExt;
use media_server::{config::Config, security};
use serde_json::{Value, json};
use sqlx::postgres::PgPoolOptions;
use std::borrow::Cow;
use uuid::Uuid;

#[tokio::test]
#[ignore = "Upgrades persisted provider operations against configured PostgreSQL/Redis"]
async fn operation_upgrade_retires_unfenced_work_and_preserves_results_catalog_and_identity() {
    dotenvy::dotenv().ok();
    let root = tempfile::tempdir().unwrap();
    let mut config = Config::load().unwrap();
    config.schema = format!("metadata_upgrade_{}", Uuid::new_v4().simple());
    config.data_root = tokio::fs::canonicalize(root.path()).await.unwrap();
    config.local_http = true;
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
    let outcome=std::panic::AssertUnwindSafe(async {
        let mut migrations=sqlx::migrate!("./migrations");
        migrations.migrations=Cow::Owned(migrations.migrations.iter().filter(|migration|migration.version<30).cloned().collect());
        migrations.run(&prior).await.unwrap();
        let server_id=Uuid::new_v4();
        let account=Uuid::new_v4();
        let profile=Uuid::new_v4();
        let session=Uuid::new_v4();
        let token=security::token();
        let library=Uuid::new_v4();
        let item=Uuid::new_v4();
        let integration=Uuid::new_v4();
        sqlx::query("INSERT INTO installation(id,server_id) VALUES(true,$1)").bind(server_id).execute(&prior).await.unwrap();
        sqlx::query("INSERT INTO accounts(id,username,password_hash,admin,adult) VALUES($1,'prior-admin',$2,true,true)").bind(account).bind(pureportal_auth::password::hash_password("Prior metadata operation account").await.unwrap()).execute(&prior).await.unwrap();
        sqlx::query("INSERT INTO profiles(id,account_id,name,adult) VALUES($1,$2,'Prior profile',true)").bind(profile).bind(account).execute(&prior).await.unwrap();
        sqlx::query("INSERT INTO sessions(id,account_id,profile_id,token_hash,csrf,device_name,device,administration,expires_at) VALUES($1,$2,$3,$4,$5,'Prior client',false,true,now()+interval '1 day')").bind(session).bind(account).bind(profile).bind(security::digest(&token)).bind(security::token()).execute(&prior).await.unwrap();
        sqlx::query("INSERT INTO libraries(id,name,kind,root) VALUES($1,'Prior movies','movie',$2)").bind(library).bind(root.path().to_str().unwrap()).execute(&prior).await.unwrap();
        sqlx::query("INSERT INTO items(id,library_id,kind,title,sort_title,metadata) VALUES($1,$2,'movie','Prior title','prior title',$3)").bind(item).bind(library).bind(json!({"overview":"Retained overview"})).execute(&prior).await.unwrap();
        sqlx::query("INSERT INTO favorites(profile_id,item_id) VALUES($1,$2)").bind(profile).bind(item).execute(&prior).await.unwrap();
        sqlx::query("INSERT INTO progress(profile_id,item_id,position,duration,revision) VALUES($1,$2,42,100,7)").bind(profile).bind(item).execute(&prior).await.unwrap();
        sqlx::query("INSERT INTO integrations(id,kind,name,base_url,encrypted_secret,options) VALUES($1,'tmdb','Prior provider','https://api.themoviedb.org',$2,$3)").bind(integration).bind(security::encrypt("prior-synthetic-key",&config.master_key).unwrap()).bind(json!({"cache_ttl_seconds":3600})).execute(&prior).await.unwrap();
        let ready=Uuid::new_v4();
        for (id,state) in [(Uuid::new_v4(),"queued"),(Uuid::new_v4(),"running"),(ready,"ready")] {
            sqlx::query("INSERT INTO provider_operations(id,profile_id,session_id,integration_id,operation,payload,state,result) VALUES($1,$2,$3,$4,'search',$5,$6,$7)")
                .bind(id).bind(profile).bind(session).bind(integration).bind(json!({"query":"Prior film"})).bind(state)
                .bind(if state=="ready" {Some(json!({"type":"search","page":{"page":1,"next_page":null,"items":[]}}))}else{None})
                .execute(&prior).await.unwrap();
            if state!="ready" {
                sqlx::query("INSERT INTO jobs(id,kind,payload,idempotency_key) VALUES($1,'provider_operation',$2,$3)")
                    .bind(Uuid::new_v4()).bind(json!({"operation_id":id})).bind(format!("provider_operation:{id}")).execute(&prior).await.unwrap();
            }
        }
        sqlx::query("INSERT INTO provider_cache(integration_id,entity,external_id,locale,patch,expires_at) VALUES($1,'movie','42','en',$2,now()+interval '1 hour')").bind(integration).bind(json!({"prior":"metadata"})).execute(&prior).await.unwrap();
        sqlx::query("INSERT INTO provider_search_cache(integration_id,query_hash,results,expires_at) VALUES($1,'prior-search',$2,now()+interval '1 hour')").bind(integration).bind(json!({"prior":"search"})).execute(&prior).await.unwrap();
        sqlx::query("INSERT INTO provider_scope_cache(integration_id,entity,external_id,locale,scope,expires_at) VALUES($1,'tv/42/season','1','en',$2,now()+interval '1 hour')").bind(integration).bind(json!({"prior":"scope"})).execute(&prior).await.unwrap();
        sqlx::query("INSERT INTO indexer_capabilities(integration_id,capabilities) VALUES($1,$2)").bind(integration).bind(json!({"max_limit":100,"categories":[],"searches":[]})).execute(&prior).await.unwrap();
        let prior_request=Uuid::new_v4();
        let prior_indexer=Uuid::new_v4();
        let prior_search=Uuid::new_v4();
        let prior_release=Uuid::new_v4();
        let prior_acquisition=Uuid::new_v4();
        sqlx::query("INSERT INTO requests(id,profile_id,kind,title,status) VALUES($1,$2,'movie','Prior acquisition','submitted')").bind(prior_request).bind(profile).execute(&prior).await.unwrap();
        sqlx::query("INSERT INTO integrations(id,kind,name,base_url,encrypted_secret) VALUES($1,'newznab','Prior indexer','https://indexer.invalid',$2)").bind(prior_indexer).bind(security::encrypt("prior-indexer-key",&config.master_key).unwrap()).execute(&prior).await.unwrap();
        sqlx::query("INSERT INTO release_searches(id,request_id,indexer_id,profile_id,policy,total) VALUES($1,$2,$3,$4,'{}',1)").bind(prior_search).bind(prior_request).bind(prior_indexer).bind(profile).execute(&prior).await.unwrap();
        sqlx::query("INSERT INTO release_candidates(id,search_id,guid,release,assessment) VALUES($1,$2,'prior-guid','{}','{\"eligible\":true}')").bind(prior_release).bind(prior_search).execute(&prior).await.unwrap();
        let prior_downloader=Uuid::new_v4();
        sqlx::query("INSERT INTO integrations(id,kind,name,base_url,encrypted_secret,options) VALUES($1,'sabnzbd','Prior downloader','https://downloader.invalid',$2,$3)").bind(prior_downloader).bind(security::encrypt("prior-downloader-key",&config.master_key).unwrap()).bind(json!({"download_path":{"remote_root":"/downloads","local_root":root.path().join("incoming")}})).execute(&prior).await.unwrap();
        sqlx::query("INSERT INTO acquisitions(id,request_id,integration_id,fingerprint,status,release_id) VALUES($1,$2,$3,'prior-nzb-hash','submitted',$4)").bind(prior_acquisition).bind(prior_request).bind(prior_downloader).bind(prior_release).execute(&prior).await.unwrap();
        let state=media_server::connect(config.clone(),true).await.unwrap();
        assert_eq!(sqlx::query_scalar::<_,i64>("SELECT count(*) FROM indexer_capabilities").fetch_one(&state.db).await.unwrap(),0);
        assert_eq!(state.server_id,server_id);
        assert_eq!(sqlx::query_scalar::<_,i64>("SELECT (SELECT count(*) FROM provider_cache)+(SELECT count(*) FROM provider_search_cache)+(SELECT count(*) FROM provider_scope_cache)").fetch_one(&state.db).await.unwrap(),0);
        let (state,origin,api)=server::serve(state).await;
        let result=std::panic::AssertUnwindSafe(async {
            assert_eq!(sqlx::query_scalar::<_,i64>("SELECT count(*) FROM provider_operations WHERE state='cancelled' AND result IS NULL AND error_code IS NULL").fetch_one(&state.db).await.unwrap(),2);
            assert!(sqlx::query_scalar::<_,bool>("SELECT revoked FROM sessions WHERE id=$1").bind(session).fetch_one(&state.db).await.unwrap());
            let token=security::token();
            let current=Uuid::new_v4();
            sqlx::query("INSERT INTO sessions(id,account_id,profile_id,token_hash,csrf,device_name,device,administration,api_token,expires_at,access_expires_at) VALUES($1,$2,$3,$4,$5,'Current client',false,true,true,now()+interval '1 day',now()+interval '1 day')").bind(current).bind(account).bind(profile).bind(security::digest(&token)).bind(security::token()).execute(&state.db).await.unwrap();
            sqlx::query("UPDATE provider_operations SET session_id=$1").bind(current).execute(&state.db).await.unwrap();
            let client=reqwest::Client::new();
            let response=client.get(format!("{origin}/api/v1/jobs/{ready}")).bearer_auth(&token).send().await.unwrap();
            assert_eq!(response.status(),200);
            let old:Value=response.json().await.unwrap();
            assert_eq!(old["status"],"completed");assert_eq!(old["result"]["type"],"search");
            for _ in 0..2 {assert!(job_dispatch::run_next(&state).await.unwrap());}
            assert!(!job_dispatch::run_next(&state).await.unwrap());
            let catalog:Value=sqlx::query_scalar("SELECT jsonb_build_object('title',i.title,'metadata',i.metadata,'position',p.position,'revision',p.revision,'favorite',EXISTS(SELECT 1 FROM favorites f WHERE f.item_id=i.id AND f.profile_id=p.profile_id)) FROM items i JOIN progress p ON p.item_id=i.id WHERE i.id=$1").bind(item).fetch_one(&state.db).await.unwrap();
            assert_eq!(catalog,json!({"title":"Prior title","metadata":{"overview":"Retained overview"},"position":42,"revision":7,"favorite":true}));
            assert_eq!(sqlx::query_scalar::<_,Uuid>("SELECT release_id FROM acquisitions WHERE id=$1").bind(prior_acquisition).fetch_one(&state.db).await.unwrap(),prior_release);
            let unbound:bool=sqlx::query_scalar("SELECT configuration_signature IS NULL AND request_fingerprint IS NULL FROM release_searches WHERE id=$1").bind(prior_search).fetch_one(&state.db).await.unwrap();
            assert!(unbound);
            sqlx::query("UPDATE requests SET status='monitoring' WHERE id=$1").bind(prior_request).execute(&state.db).await.unwrap();
            let stale=client.post(format!("{origin}/api/v1/requests/{prior_request}/download-release")).bearer_auth(&token).json(&json!({"releaseId":prior_release})).send().await.unwrap();
            assert_eq!(stale.status(),409);
            assert_eq!(stale.json::<Value>().await.unwrap()["reason"],"release_search_stale");
            let accepted=client.post(format!("{origin}/api/v1/integrations/{integration}/fetch-metadata")).bearer_auth(&token).json(&json!({"entity":"movie","id":"42","locale":"en"})).send().await.unwrap();
            assert_eq!(accepted.status(),202);
            let signature:bool=sqlx::query_scalar("SELECT configuration_signature ~ '^[a-f0-9]{64}$' FROM provider_operations WHERE state='queued'").fetch_one(&state.db).await.unwrap();
            assert!(signature);
            let versions:Vec<i64>=sqlx::query_scalar("SELECT version FROM _sqlx_migrations WHERE success ORDER BY version").fetch_all(&state.db).await.unwrap();
            assert_eq!(versions,sqlx::migrate!("./migrations").migrations.iter().map(|migration|migration.version).collect::<Vec<_>>());
        }).catch_unwind().await;
        drop(api);
        state.db.close().await;
        if let Err(panic)=result {std::panic::resume_unwind(panic);}
    }).catch_unwind().await;
    prior.close().await;
    sqlx::query(sqlx::AssertSqlSafe(format!("DROP SCHEMA {schema} CASCADE")))
        .execute(&administrator)
        .await
        .unwrap();
    administrator.close().await;
    if let Err(panic) = outcome {
        std::panic::resume_unwind(panic);
    }
}
