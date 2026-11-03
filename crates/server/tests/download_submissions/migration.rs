use crate::job_dispatch;

use super::support;

use media_server::{integrations::Integration, security};
use serde_json::{Value, json};
use uuid::Uuid;

#[tokio::test]
#[ignore = "Upgrades queued encrypted downloads against configured PostgreSQL/Redis"]
async fn pending_download_upgrade_preserves_the_payload_identity_and_single_delivery() {
    verify_upgrade(35).await;
}

#[tokio::test]
#[ignore = "Upgrades session-backed downloads from migration 52 on configured PostgreSQL/Redis"]
async fn automatic_authority_upgrade_preserves_manual_submissions_without_opting_in_monitors() {
    verify_upgrade(52).await;
}

async fn verify_upgrade(version: i64) {
    support::run_case_at_version(Some(version), move |fixture| async move {
        let request=Uuid::new_v4();
        sqlx::query("INSERT INTO requests(id,profile_id,kind,title,status) VALUES($1,$2,'music','Queued upgrade request','monitoring')")
            .bind(request).bind(fixture.identity.profile_id).execute(&fixture.state.db).await.unwrap();
        sqlx::query("INSERT INTO request_interests(request_id,profile_id) VALUES($1,$2)")
            .bind(request).bind(fixture.identity.profile_id).execute(&fixture.state.db).await.unwrap();
        let acquisition=Uuid::new_v4();
        let integration:Integration=sqlx::query_as("SELECT id,kind,base_url,encrypted_secret,options FROM integrations WHERE id=$1")
            .bind(fixture.integration).fetch_one(&fixture.state.db).await.unwrap();
        let snapshot:Value=sqlx::query_scalar("SELECT jsonb_build_array(title,kind,protected,scope,source_metadata) FROM requests WHERE id=$1")
            .bind(request).fetch_one(&fixture.state.db).await.unwrap();
        let encrypted=security::encrypt(include_str!("../fixtures/valid.nzb"),&fixture.state.config.master_key).unwrap();
        let job=Uuid::new_v4();
        let mut tx=fixture.state.db.begin().await.unwrap();
        sqlx::query("UPDATE requests SET status=$2,reason='download_submission_queued' WHERE id=$1")
            .bind(request).bind(if version>=36 {"selected"}else{"submitted"}).execute(&mut *tx).await.unwrap();
        if version>=36 {sqlx::query("INSERT INTO request_history(request_id,status,reason) VALUES($1,'selected','download_submission_queued')").bind(request).execute(&mut *tx).await.unwrap();}
        sqlx::query("INSERT INTO acquisitions(id,request_id,integration_id,fingerprint,status,library_id) VALUES($1,$2,$3,$4,'pending_submission',$5)")
            .bind(acquisition).bind(request).bind(fixture.integration).bind(security::digest(include_str!("../fixtures/valid.nzb"))).bind(fixture.library).execute(&mut *tx).await.unwrap();
        sqlx::query("INSERT INTO download_submissions(acquisition_id,session_id,profile_id,configuration_signature,request_fingerprint,encrypted_nzb,category) VALUES($1,$2,$3,$4,$5,$6,'fixture')")
            .bind(acquisition).bind(fixture.identity.session_id).bind(fixture.identity.profile_id).bind(integration.configuration_signature()).bind(security::digest(&snapshot.to_string())).bind(&encrypted).execute(&mut *tx).await.unwrap();
        sqlx::query("INSERT INTO jobs(id,kind,payload,idempotency_key) VALUES($1,'download_submit',$2,$3)")
            .bind(job).bind(json!({"acquisition_id":acquisition})).bind(format!("download_submit:{acquisition}")).execute(&mut *tx).await.unwrap();
        tx.commit().await.unwrap();
        let indexer=Uuid::new_v4();
        sqlx::query("INSERT INTO integrations(id,kind,name,base_url,encrypted_secret) VALUES($1,'newznab','Upgrade indexer','https://indexer.invalid',$2)").bind(indexer).bind(security::encrypt("test-indexer",&fixture.state.config.master_key).unwrap()).execute(&fixture.state.db).await.unwrap();
        sqlx::query("INSERT INTO request_search_monitors(request_id,generation,profile_id,indexer_id,policy,enabled,interval_seconds,next_search_at) VALUES($1,$2,$3,$4,'{}',true,3600,now()+interval '1 hour')").bind(request).bind(Uuid::new_v4()).bind(fixture.identity.profile_id).bind(indexer).execute(&fixture.state.db).await.unwrap();
        let upgraded=media_server::connect((*fixture.state.config).clone(),true).await.unwrap();
        assert!(sqlx::query_scalar::<_,bool>("SELECT automatic_downloader_id IS NULL AND automatic_library_id IS NULL AND automatic_category IS NULL FROM request_search_monitors WHERE request_id=$1").bind(request).fetch_one(&upgraded.db).await.unwrap());
        assert!(sqlx::query_scalar::<_,bool>("SELECT session_id=$2 AND automatic_id IS NULL FROM download_submissions WHERE acquisition_id=$1").bind(acquisition).bind(fixture.identity.session_id).fetch_one(&upgraded.db).await.unwrap());
        assert!(sqlx::query("UPDATE download_submissions SET session_id=NULL WHERE acquisition_id=$1").bind(acquisition).execute(&upgraded.db).await.is_err());
        assert_eq!(upgraded.server_id,fixture.state.server_id);
        assert_eq!(sqlx::query_scalar::<_,String>("SELECT status FROM requests WHERE id=$1").bind(request).fetch_one(&upgraded.db).await.unwrap(),"selected");
        assert_eq!(sqlx::query_scalar::<_,String>("SELECT status FROM request_history WHERE request_id=$1 ORDER BY id DESC LIMIT 1").bind(request).fetch_one(&upgraded.db).await.unwrap(),"selected");
        assert_eq!(sqlx::query_scalar::<_,String>("SELECT encrypted_nzb FROM download_submissions WHERE acquisition_id=$1").bind(acquisition).fetch_one(&upgraded.db).await.unwrap(),encrypted);
        fixture.select_job(&format!("download_submit:{acquisition}")).await;
        assert!(job_dispatch::run_next(&upgraded).await.unwrap());
        assert_eq!(fixture.posts(),1);
        assert_eq!(fixture.inspect(acquisition).await["status"],"submitted");
        let (status,reason):(String,String)=sqlx::query_as("SELECT status,reason FROM requests WHERE id=$1").bind(request).fetch_one(&upgraded.db).await.unwrap();
        assert_eq!((status.as_str(),reason.as_str()),("submitted","download_submitted"));
        assert_eq!(sqlx::query_scalar::<_,i64>("SELECT count(*) FROM download_submissions").fetch_one(&upgraded.db).await.unwrap(),0);
        sqlx::query("UPDATE jobs SET state='queued',available_at=now() WHERE id=$1").bind(job).execute(&upgraded.db).await.unwrap();
        fixture.select_job(&format!("download_submit:{acquisition}")).await;
        assert!(job_dispatch::run_next(&upgraded).await.unwrap());
        assert_eq!(fixture.posts(),1);
        let versions:Vec<i64>=sqlx::query_scalar("SELECT version FROM _sqlx_migrations WHERE success ORDER BY version").fetch_all(&upgraded.db).await.unwrap();
        assert_eq!(versions,sqlx::migrate!("./migrations").migrations.iter().map(|migration|migration.version).collect::<Vec<_>>());
        upgraded.db.close().await;
    }).await;
}
