use futures_util::FutureExt;
use media_server::config::Config;
use serde_json::{Value, json};
use sqlx::postgres::PgPoolOptions;
use std::borrow::Cow;
use uuid::Uuid;

#[tokio::test]
#[ignore = "Upgrades existing worker jobs against configured PostgreSQL/Redis"]
async fn upgrade_classifies_existing_artwork_jobs_without_resetting_execution_state() {
    dotenvy::dotenv().ok();
    let root = tempfile::tempdir().unwrap();
    let mut config = Config::load().unwrap();
    config.schema = format!("worker_upgrade_{}", Uuid::new_v4().simple());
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
            let search_path = format!("{search_schema},public");
            Box::pin(async move {
                sqlx::query("SELECT set_config('search_path',$1,false)")
                    .bind(search_path)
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
        migrations.migrations = Cow::Owned(migrations.migrations.iter().filter(|migration| migration.version < 61).cloned().collect());
        migrations.run(&prior).await.unwrap();
        let account = Uuid::new_v4();
        let profile = Uuid::new_v4();
        let session = Uuid::new_v4();
        let integration = Uuid::new_v4();
        let library = Uuid::new_v4();
        let item = Uuid::new_v4();
        sqlx::query("INSERT INTO accounts(id,username,password_hash) VALUES($1,'worker-upgrade-fixture','unused fixture hash')").bind(account).execute(&prior).await.unwrap();
        sqlx::query("INSERT INTO profiles(id,account_id,name) VALUES($1,$2,'Worker upgrade fixture')").bind(profile).bind(account).execute(&prior).await.unwrap();
        sqlx::query("INSERT INTO sessions(id,account_id,profile_id,token_hash,csrf,device_name,expires_at) VALUES($1,$2,$3,$4,'fixture','Worker upgrade fixture',now()+interval '1 hour')").bind(session).bind(account).bind(profile).bind(Uuid::new_v4().to_string()).execute(&prior).await.unwrap();
        sqlx::query("INSERT INTO integrations(id,kind,name,base_url,encrypted_secret) VALUES($1,'tmdb','Worker upgrade fixture','https://example.invalid','unused fixture secret')").bind(integration).execute(&prior).await.unwrap();
        sqlx::query("INSERT INTO libraries(id,name,kind,root) VALUES($1,'Worker upgrade fixture','movie',$2)").bind(library).bind(root.path().to_str().unwrap()).execute(&prior).await.unwrap();
        sqlx::query("INSERT INTO items(id,library_id,kind,title,sort_title) VALUES($1,$2,'movie','Worker upgrade fixture','worker upgrade fixture')").bind(item).bind(library).execute(&prior).await.unwrap();
        sqlx::query("INSERT INTO artwork_selections(item_id,library_id,mode,generation) VALUES($1,$2,'local',$3)").bind(item).bind(library).bind(Uuid::new_v4()).execute(&prior).await.unwrap();
        let mut jobs = Vec::new();
        for (operation, expected) in [("artwork", "artwork"), ("search", "provider")] {
            let operation_id = Uuid::new_v4();
            let artwork = operation == "artwork";
            sqlx::query("INSERT INTO provider_operations(id,profile_id,session_id,integration_id,operation,payload,configuration_signature,artwork_kind,artwork_id,source_fingerprint) VALUES($1,$2,$3,$4,$5,'{}',$6,$7,$8,$9)").bind(operation_id).bind(profile).bind(session).bind(integration).bind(operation).bind("a".repeat(64)).bind(artwork.then_some("item")).bind(artwork.then_some(item)).bind(artwork.then(|| "b".repeat(64))).execute(&prior).await.unwrap();
            let id = Uuid::new_v4();
            let owner = Uuid::new_v4();
            let payload = json!({"operation_id":operation_id,"preserved":"fixture"});
            sqlx::query("INSERT INTO jobs(id,kind,payload,idempotency_key,state,attempts,lease_owner,lease_until,reschedule_requested) VALUES($1,'provider_operation',$2,$3,'running',3,$4,now()+interval '1 minute',true)").bind(id).bind(payload.clone()).bind(format!("provider_operation:{operation_id}")).bind(owner).execute(&prior).await.unwrap();
            jobs.push((id, owner, payload, expected));
        }
        let state = media_server::connect(config.clone(), true).await.unwrap();
        for (id, owner, payload, workload) in &jobs {
            let row: Value = sqlx::query_scalar("SELECT jsonb_build_object('payload',payload,'workload',workload,'state',state,'attempts',attempts,'owner',lease_owner,'lease_live',lease_until>now(),'reschedule',reschedule_requested) FROM jobs WHERE id=$1").bind(id).fetch_one(&state.db).await.unwrap();
            let mut expected_payload = payload.clone();
            expected_payload["workload"] = json!(workload);
            assert_eq!(row, json!({"payload":expected_payload,"workload":workload,"state":"running","attempts":3,"owner":owner,"lease_live":true,"reschedule":true}));
        }
        let before: Vec<Value> = sqlx::query_scalar("SELECT to_jsonb(j) FROM jobs j ORDER BY id").fetch_all(&state.db).await.unwrap();
        let identity = state.server_id;
        state.db.close().await;
        let restarted = media_server::connect(config, true).await.unwrap();
        assert_eq!(restarted.server_id, identity);
        assert_eq!(sqlx::query_scalar::<_,Value>("SELECT to_jsonb(j) FROM jobs j ORDER BY id").fetch_all(&restarted.db).await.unwrap(),before);
        assert_eq!(sqlx::query_scalar::<_,i64>("SELECT max(version) FROM _sqlx_migrations WHERE success").fetch_one(&restarted.db).await.unwrap(),latest);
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
