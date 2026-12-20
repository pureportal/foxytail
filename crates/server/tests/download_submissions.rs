#[path = "support/browser.rs"]
mod browser;
#[path = "support/job_dispatch.rs"]
mod job_dispatch;

#[path = "support/device_credentials.rs"]
mod device_credentials;
#[path = "download_submissions/device_grants.rs"]
mod device_grants;
#[path = "download_submissions/migration.rs"]
mod migration;
#[path = "support/server.rs"]
mod server;
#[path = "support/sessions.rs"]
mod sessions;
#[path = "support/submissions.rs"]
mod support;

use media_server::security;
use reqwest::Method;
use serde_json::{Value, json};
use std::{sync::atomic::Ordering, time::Duration};
use support::{Mode, run_case};
use uuid::Uuid;

#[tokio::test]
#[ignore = "Uses supplied PostgreSQL/Redis and controlled SABnzbd boundaries"]
async fn queued_uploads_are_encrypted_cancellable_and_recover_after_restart() {
    run_case(|fixture|async move {
        let request=fixture.request(false).await;
        let indexer=Uuid::new_v4();
        sqlx::query("INSERT INTO integrations(id,kind,name,base_url,encrypted_secret,priority) VALUES($1,'newznab','Schedule fixture','https://indexer.invalid',$2,1)")
            .bind(indexer).bind(security::encrypt("schedule-key",&fixture.state.config.master_key).unwrap()).execute(&fixture.state.db).await.unwrap();
        sqlx::query("INSERT INTO request_search_monitors(request_id,generation,profile_id,indexer_id,policy,enabled,interval_seconds,next_search_at) VALUES($1,$2,$3,$4,'{}',true,3600,now()+interval '1 hour')")
            .bind(request).bind(Uuid::new_v4()).bind(fixture.identity.profile_id).bind(indexer).execute(&fixture.state.db).await.unwrap();
        let acquisition=fixture.start(request).await;
        assert_eq!(fixture.posts(),0);
        assert_eq!(sqlx::query_scalar::<_,String>("SELECT status FROM requests WHERE id=$1").bind(request).fetch_one(&fixture.state.db).await.unwrap(),"selected");
        assert_eq!(fixture.inspect(acquisition).await["status"],"pending_submission");
        let encrypted:String=sqlx::query_scalar("SELECT encrypted_nzb FROM download_submissions WHERE acquisition_id=$1").bind(acquisition).fetch_one(&fixture.state.db).await.unwrap();
        assert!(!encrypted.contains("<nzb"));
        assert_eq!(security::decrypt(&encrypted,&fixture.state.config.master_key).unwrap(),include_str!("fixtures/valid.nzb"));
        let queue=fixture.call(Method::GET,&format!("/api/v1/integrations/{}/queue",fixture.integration),Value::Null,&fixture.token).await;
        assert_eq!(queue.status(),200);
        let queue:Value=queue.json().await.unwrap();
        assert_eq!(queue["submissions"][0]["acquisitionId"],acquisition.to_string());
        assert_eq!(fixture.service.reads.load(Ordering::SeqCst),0);
        assert_eq!(fixture.call(Method::GET,&format!("/api/v1/acquisitions/{acquisition}/submission"),Value::Null,&fixture.viewer).await.status(),403);
        let duplicate=fixture.call(Method::POST,&format!("/api/v1/integrations/{}/action",fixture.integration),json!({"action":"submit","requestId":request,"nzb":include_str!("fixtures/valid.nzb")}),&fixture.token).await;
        assert_eq!(duplicate.status(),409);
        assert_eq!(fixture.call(Method::DELETE,&format!("/api/v1/acquisitions/{acquisition}/submission"),Value::Null,&fixture.token).await.status(),204);
        let resumed_search:bool=sqlx::query_scalar("SELECT m.enabled AND j.state='queued' AND j.available_at=m.next_search_at FROM request_search_monitors m JOIN jobs j ON j.idempotency_key='release_search:'||m.request_id::text WHERE m.request_id=$1")
            .bind(request).fetch_one(&fixture.state.db).await.unwrap();
        assert!(resumed_search);
        fixture.dispatch(acquisition).await;
        assert_eq!(fixture.posts(),0);
        assert_eq!(fixture.inspect(acquisition).await["status"],"cancelled");
        let resumed=fixture.start(request).await;
        let restarted=media_server::connect((*fixture.state.config).clone(),true).await.unwrap();
        assert_eq!(restarted.server_id,fixture.state.server_id);
        fixture.select_job(&format!("download_submit:{resumed}")).await;
        assert!(job_dispatch::run_next(&restarted).await.unwrap());
        let submitted=fixture.inspect(resumed).await;
        assert_eq!(submitted["status"],"submitted");
        assert!(submitted["downloadId"].is_string());
        assert_eq!(fixture.posts(),1);
        sqlx::query("UPDATE acquisitions SET last_seen_at=now()-interval '2 minutes' WHERE id=$1").bind(resumed).execute(&fixture.state.db).await.unwrap();
        let queue:Value=fixture.call(Method::GET,&format!("/api/v1/integrations/{}/queue",fixture.integration),Value::Null,&fixture.token).await.json().await.unwrap();
        assert_eq!(queue["queue"][0]["stale"],true);
        assert_eq!(fixture.service.reads.load(Ordering::SeqCst),0);
        assert_eq!(sqlx::query_scalar::<_,i64>("SELECT count(*) FROM download_submissions").fetch_one(&fixture.state.db).await.unwrap(),0);
        assert_eq!(fixture.call(Method::DELETE,&format!("/api/v1/acquisitions/{resumed}/submission"),Value::Null,&fixture.token).await.status(),409);
        sqlx::query("UPDATE jobs SET state='queued',available_at=now() WHERE idempotency_key=$1").bind(format!("download_submit:{resumed}")).execute(&fixture.state.db).await.unwrap();
        fixture.dispatch(resumed).await;
        assert_eq!(fixture.posts(),1);
        restarted.db.close().await;
    }).await;
}

#[tokio::test]
#[ignore = "Uses supplied PostgreSQL/Redis and queued submission authorization mutations"]
async fn changed_access_sources_targets_and_configuration_cannot_reach_the_downloader() {
    run_case(|fixture|async move {
        let options:Value=sqlx::query_scalar("SELECT options FROM integrations WHERE id=$1").bind(fixture.integration).fetch_one(&fixture.state.db).await.unwrap();
        for change in ["revoked","administration","profile","protected","library","downloader","expiry","payload","exhausted"] {
            let request=fixture.request(false).await;
            let acquisition=fixture.start(request).await;
            match change {
                "revoked"=>{sqlx::query("UPDATE sessions SET revoked=true WHERE id=$1").bind(fixture.identity.session_id).execute(&fixture.state.db).await.unwrap();}
                "administration"=>{sqlx::query("UPDATE sessions SET administration=false WHERE id=$1").bind(fixture.identity.session_id).execute(&fixture.state.db).await.unwrap();}
                "profile"=>{sqlx::query("UPDATE sessions SET profile_id=$2 WHERE id=$1").bind(fixture.identity.session_id).bind(fixture.other_profile).execute(&fixture.state.db).await.unwrap();}
                "protected"=>{sqlx::query("UPDATE requests SET protected=true WHERE id=$1").bind(request).execute(&fixture.state.db).await.unwrap();}
                "library"=>{sqlx::query("UPDATE libraries SET available=false WHERE id=$1").bind(fixture.library).execute(&fixture.state.db).await.unwrap();}
                "downloader"=>{sqlx::query("UPDATE integrations SET options=options||'{\"revision\":1}' WHERE id=$1").bind(fixture.integration).execute(&fixture.state.db).await.unwrap();}
                "expiry"=>{sqlx::query("UPDATE download_submissions SET expires_at=now()-interval '1 second' WHERE acquisition_id=$1").bind(acquisition).execute(&fixture.state.db).await.unwrap();}
                "payload"=>{sqlx::query("UPDATE download_submissions SET encrypted_nzb='corrupt' WHERE acquisition_id=$1").bind(acquisition).execute(&fixture.state.db).await.unwrap();}
                "exhausted"=>{sqlx::query("UPDATE jobs SET state='failed',attempts=5 WHERE idempotency_key=$1").bind(format!("download_submit:{acquisition}")).execute(&fixture.state.db).await.unwrap();}
                _=>unreachable!(),
            }
            fixture.dispatch(acquisition).await;
            let status:String=sqlx::query_scalar("SELECT status FROM acquisitions WHERE id=$1").bind(acquisition).fetch_one(&fixture.state.db).await.unwrap();
            assert_eq!(status,"needs_attention","{change}");
            assert_eq!(fixture.posts(),0,"{change}");
            assert_eq!(sqlx::query_scalar::<_,i64>("SELECT count(*) FROM download_submissions WHERE acquisition_id=$1").bind(acquisition).fetch_one(&fixture.state.db).await.unwrap(),0,"{change}");
            sqlx::query("UPDATE sessions SET revoked=false,administration=true,profile_id=$2 WHERE id=$1").bind(fixture.identity.session_id).bind(fixture.identity.profile_id).execute(&fixture.state.db).await.unwrap();
            sqlx::query("UPDATE libraries SET available=true WHERE id=$1").bind(fixture.library).execute(&fixture.state.db).await.unwrap();
            sqlx::query("UPDATE integrations SET options=$2 WHERE id=$1").bind(fixture.integration).bind(&options).execute(&fixture.state.db).await.unwrap();
        }
    }).await;
}

#[tokio::test]
#[ignore = "Uses supplied PostgreSQL/Redis and accepted submissions with held or lost replies"]
async fn uncertain_posts_and_worker_restart_reconcile_without_posting_again() {
    run_case(|fixture|async move {
        for mode in [Mode::LostReply,Mode::Hold] {
            *fixture.service.mode.write().await=mode;
            let request=fixture.request(false).await;
            let acquisition=fixture.start(request).await;
            if matches!(mode,Mode::Hold) {
                fixture.select_job(&format!("download_submit:{acquisition}")).await;
                let worker_state=fixture.state.clone();
                let worker=tokio::spawn(async move{job_dispatch::run_next(&worker_state).await.unwrap()});
                tokio::time::timeout(Duration::from_secs(10),fixture.service.started.notified()).await.unwrap();
                assert_eq!(fixture.inspect(acquisition).await["status"],"submitting");
                assert_eq!(fixture.call(Method::DELETE,&format!("/api/v1/acquisitions/{acquisition}/submission"),Value::Null,&fixture.token).await.status(),409);
                worker.abort();assert!(worker.await.unwrap_err().is_cancelled());
                fixture.service.resume.add_permits(1);
                sqlx::query("UPDATE jobs SET lease_until=now()-interval '1 second' WHERE idempotency_key=$1").bind(format!("download_submit:{acquisition}")).execute(&fixture.state.db).await.unwrap();
            } else {
                fixture.dispatch(acquisition).await;
                let status=fixture.inspect(acquisition).await;
                assert_eq!(status["status"],"submission_unknown");
                assert_eq!(status["errorCode"],"submission_pending_reconciliation");
                assert!(!status.to_string().contains("private-provider-path"));
                sqlx::query("UPDATE jobs SET state='queued',available_at=now() WHERE idempotency_key=$1").bind(format!("download_submit:{acquisition}")).execute(&fixture.state.db).await.unwrap();
            }
            let posts=fixture.posts();
            let restarted=media_server::connect((*fixture.state.config).clone(),true).await.unwrap();
            fixture.select_job(&format!("download_submit:{acquisition}")).await;
            assert!(job_dispatch::run_next(&restarted).await.unwrap());
            assert_eq!(fixture.posts(),posts);
            sqlx::query("UPDATE jobs SET state='queued',available_at=now() WHERE idempotency_key=$1").bind(format!("reconcile:{}",fixture.integration)).execute(&fixture.state.db).await.unwrap();
            fixture.select_job(&format!("reconcile:{}",fixture.integration)).await;
            assert!(job_dispatch::run_next(&restarted).await.unwrap());
            let recovered=fixture.inspect(acquisition).await;
            assert_eq!(recovered["status"],"queued");
            assert!(recovered["downloadId"].is_string());
            assert_eq!(fixture.posts(),posts);
            restarted.db.close().await;
        }
    }).await;
}

#[tokio::test]
#[ignore = "Uses supplied PostgreSQL/Redis and controlled lease replacement and SABnzbd rejection"]
async fn lost_leases_cannot_submit_and_explicit_rejection_keeps_the_request_recoverable() {
    run_case(|fixture|async move {
        let request=fixture.request(false).await;
        let acquisition=fixture.start(request).await;
        fixture.select_job(&format!("download_submit:{acquisition}")).await;
        let mut hold=fixture.state.db.begin().await.unwrap();
        sqlx::query("SELECT id FROM acquisitions WHERE id=$1 FOR UPDATE").bind(acquisition).fetch_one(&mut *hold).await.unwrap();
        let holder:i32=sqlx::query_scalar("SELECT pg_backend_pid()").fetch_one(&mut *hold).await.unwrap();
        let worker_state=fixture.state.clone();
        let worker=tokio::spawn(async move{job_dispatch::run_next(&worker_state).await.unwrap()});
        tokio::time::timeout(Duration::from_secs(10),async {
            loop {
                let blocked:bool=sqlx::query_scalar("SELECT EXISTS(SELECT 1 FROM pg_stat_activity WHERE $1=ANY(pg_blocking_pids(pid)))").bind(holder).fetch_one(&fixture.state.db).await.unwrap();
                if blocked{break;}
                tokio::time::sleep(Duration::from_millis(25)).await;
            }
        }).await.unwrap();
        let replacement=Uuid::new_v4();
        sqlx::query("UPDATE jobs SET lease_owner=$2 WHERE idempotency_key=$1").bind(format!("download_submit:{acquisition}")).bind(replacement).execute(&fixture.state.db).await.unwrap();
        hold.commit().await.unwrap();
        assert!(tokio::time::timeout(Duration::from_secs(10),worker).await.unwrap().unwrap());
        assert_eq!(fixture.posts(),0);
        assert_eq!(fixture.inspect(acquisition).await["status"],"pending_submission");
        sqlx::query("UPDATE jobs SET lease_until=now()-interval '1 second' WHERE idempotency_key=$1").bind(format!("download_submit:{acquisition}")).execute(&fixture.state.db).await.unwrap();
        fixture.dispatch(acquisition).await;
        assert_eq!(fixture.posts(),1);
        *fixture.service.mode.write().await=Mode::Reject;
        let rejected=fixture.request(false).await;
        let acquisition=fixture.start(rejected).await;
        fixture.dispatch(acquisition).await;
        let value=fixture.inspect(acquisition).await;
        assert_eq!(value["status"],"needs_attention");
        assert_eq!(value["errorCode"],"download_submission_rejected");
        assert!(!value.to_string().contains("private-provider-path"));
        let request:Value=fixture.call(Method::GET,&format!("/api/v1/requests/{rejected}"),Value::Null,&fixture.token).await.json().await.unwrap();
        assert_eq!(request["request"]["status"],"needs_attention");
        assert_eq!(fixture.call(Method::PATCH,&format!("/api/v1/requests/{rejected}"),json!({"status":"monitoring"}),&fixture.token).await.status(),204);
        *fixture.service.mode.write().await=Mode::Normal;
        let retry=fixture.start(rejected).await;
        fixture.dispatch(retry).await;
        assert_eq!(fixture.inspect(retry).await["status"],"submitted");
    }).await;
}

#[tokio::test]
#[ignore = "Uses supplied PostgreSQL/Redis and protected submission privacy boundaries"]
async fn protected_queued_submissions_are_owner_scoped_and_stop_after_locking() {
    run_case(|fixture| async move {
        let request = fixture.request(true).await;
        let acquisition = fixture.start(request).await;
        let job: Uuid = sqlx::query_scalar("SELECT id FROM jobs WHERE idempotency_key=$1")
            .bind(format!("download_submit:{acquisition}"))
            .fetch_one(&fixture.state.db)
            .await
            .unwrap();
        for token in [&fixture.other, &fixture.viewer] {
            for method in [Method::GET, Method::DELETE] {
                let response = fixture
                    .call(
                        method,
                        &format!("/api/v1/acquisitions/{acquisition}/submission"),
                        Value::Null,
                        token,
                    )
                    .await;
                assert!(matches!(response.status().as_u16(), 403 | 404));
            }
        }
        sqlx::query("UPDATE sessions SET unlocked_until=NULL WHERE id=$1")
            .bind(fixture.identity.session_id)
            .execute(&fixture.state.db)
            .await
            .unwrap();
        let hidden = fixture
            .call(
                Method::GET,
                &format!("/api/v1/integrations/{}/queue", fixture.integration),
                Value::Null,
                &fixture.token,
            )
            .await;
        assert_eq!(hidden.status(), 200);
        assert!(
            !hidden
                .text()
                .await
                .unwrap()
                .contains(&acquisition.to_string())
        );
        let jobs: Value = fixture
            .call(
                Method::GET,
                "/api/v1/worker-jobs",
                Value::Null,
                &fixture.token,
            )
            .await
            .json()
            .await
            .unwrap();
        assert!(
            !jobs
                .as_array()
                .unwrap()
                .iter()
                .any(|row| row["id"] == job.to_string())
        );
        assert_eq!(
            fixture
                .call(
                    Method::GET,
                    &format!("/api/v1/acquisitions/{acquisition}/submission"),
                    Value::Null,
                    &fixture.token
                )
                .await
                .status(),
            404
        );
        fixture.dispatch(acquisition).await;
        assert_eq!(fixture.posts(), 0);
        assert_eq!(
            sqlx::query_scalar::<_, String>("SELECT status FROM acquisitions WHERE id=$1")
                .bind(acquisition)
                .fetch_one(&fixture.state.db)
                .await
                .unwrap(),
            "needs_attention"
        );
        assert_eq!(
            sqlx::query_scalar::<_, i64>("SELECT count(*) FROM download_submissions")
                .fetch_one(&fixture.state.db)
                .await
                .unwrap(),
            0
        );
    })
    .await;
}

#[tokio::test]
#[ignore = "Uses supplied PostgreSQL/Redis and a submission absent from downloader queue/history"]
async fn an_unconfirmed_submission_requires_attention_without_success_or_resubmission() {
    run_case(|fixture| async move {
        *fixture.service.mode.write().await = Mode::Unconfirmed;
        let request = fixture.request(false).await;
        let acquisition = fixture.start(request).await;
        fixture.dispatch(acquisition).await;
        assert_eq!(
            fixture.inspect(acquisition).await["status"],
            "submission_unknown"
        );
        sqlx::query("UPDATE acquisitions SET last_seen_at=now()-interval '6 minutes' WHERE id=$1")
            .bind(acquisition)
            .execute(&fixture.state.db)
            .await
            .unwrap();
        fixture
            .select_job(&format!("reconcile:{}", fixture.integration))
            .await;
        assert!(job_dispatch::run_next(&fixture.state).await.unwrap());
        let missing = fixture.inspect(acquisition).await;
        assert_eq!(missing["status"], "missing");
        assert_eq!(missing["errorCode"], "submission_unconfirmed");
        assert!(missing["downloadId"].is_null());
        let detail: Value = fixture
            .call(
                Method::GET,
                &format!("/api/v1/requests/{request}"),
                Value::Null,
                &fixture.token,
            )
            .await
            .json()
            .await
            .unwrap();
        assert_eq!(detail["request"]["status"], "needs_attention");
        assert_eq!(detail["request"]["reason"], "submission_unconfirmed");
        assert_eq!(detail["items"], json!([]));
        assert_eq!(fixture.posts(), 1);
    })
    .await;
}
