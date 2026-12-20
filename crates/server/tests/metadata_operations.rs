#[path = "support/browser.rs"]
mod browser;
#[path = "support/job_dispatch.rs"]
mod job_dispatch;

#[path = "support/server.rs"]
mod server;
#[path = "support/metadata_operations.rs"]
mod support;

#[path = "metadata_operations/integration_checks.rs"]
mod integration_checks;

#[path = "metadata_operations/cache_configuration.rs"]
mod cache_configuration;

#[path = "support/device_credentials.rs"]
mod device_credentials;
#[path = "metadata_operations/device_grants.rs"]
mod device_grants;

use media_server::metadata;
use reqwest::Method;
use serde_json::{Value, json};
use std::time::Duration;
use support::run_case;

#[tokio::test]
#[ignore = "Uses configured PostgreSQL/Redis and permitted synthetic provider cache entries"]
async fn fetch_and_refresh_are_queued_session_owned_and_preserve_edits() {
    run_case(|fixture|async move {
        let fetch=fixture.start(false).await;
        assert_eq!(fixture.operation(fetch).await["status"],"working");
        for token in [&fixture.second,&fixture.viewer] {
            for method in [Method::GET,Method::DELETE] {
                assert_eq!(fixture.call(method,&format!("/api/v1/jobs/{fetch}"),Value::Null,token).await.status(),404);
            }
        }
        assert_eq!(fixture.call(Method::GET,&format!("/api/v1/integrations/{}/fetch-metadata",fixture.integration),Value::Null,&fixture.token).await.status(),405);
        assert_eq!(fixture.call(Method::POST,&format!("/api/v1/integrations/{}/fetch-metadata",fixture.integration),json!({"entity":"movie","id":"42","locale":"en"}),&fixture.viewer).await.status(),403);
        assert!(fixture.worker().await.unwrap());
        let result=fixture.operation(fetch).await;
        assert_eq!(result["status"],"completed");
        assert_eq!(result["result"]["type"],"metadata");
        assert_eq!(result["result"]["patch"]["fields"]["title"],"Provider film");
        assert_eq!(sqlx::query_scalar::<_,String>("SELECT title FROM items WHERE id=$1").bind(fixture.item).fetch_one(&fixture.state.db).await.unwrap(),"Original");
        let refresh=fixture.start(true).await;
        assert_eq!(fixture.operation(refresh).await["status"],"working");
        let edit=fixture.call(Method::PATCH,&format!("/api/v1/items/{}",fixture.item),json!({"title":"Keep this title","metadata":{},"lockedFields":["title"]}),&fixture.token).await;
        assert_eq!(edit.status(),204);
        assert!(fixture.worker().await.unwrap());
        let result=fixture.operation(refresh).await;
        assert_eq!(result["status"],"completed");
        assert_eq!(result["result"],json!({"type":"metadata_refreshed","itemId":fixture.item}));
        let value:Value=sqlx::query_scalar("SELECT jsonb_build_object('title',title,'metadata',metadata,'provenance',metadata_provenance) FROM items WHERE id=$1").bind(fixture.item).fetch_one(&fixture.state.db).await.unwrap();
        assert_eq!(value["title"],"Keep this title");
        assert_eq!(value["metadata"]["overview"],"Provider overview");
        assert_eq!(value["provenance"]["overview"]["provider"],"tmdb");
    }).await;
}

#[tokio::test]
#[ignore = "Uses configured PostgreSQL/Redis and controlled pending provider reads"]
async fn cancellation_and_lost_permissions_interrupt_pending_provider_work() {
    run_case(|fixture| async move {
        for action in ["cancel", "protected", "revoked", "administrator"] {
            let operation = fixture.start(true).await;
            let mut hold = fixture.state.db.begin().await.unwrap();
            sqlx::query("LOCK TABLE provider_cache IN ACCESS EXCLUSIVE MODE")
                .execute(&mut *hold)
                .await
                .unwrap();
            let worker = fixture.worker();
            fixture.wait_blocked().await;
            match action {
                "cancel" => assert_eq!(
                    fixture
                        .call(
                            Method::DELETE,
                            &format!("/api/v1/jobs/{operation}"),
                            Value::Null,
                            &fixture.token
                        )
                        .await
                        .status(),
                    204
                ),
                "protected" => {
                    sqlx::query("UPDATE libraries SET protected=true WHERE id=$1")
                        .bind(fixture.library)
                        .execute(&fixture.state.db)
                        .await
                        .unwrap();
                }
                "revoked" => {
                    sqlx::query("UPDATE sessions SET revoked=true WHERE id=$1")
                        .bind(fixture.identity.session_id)
                        .execute(&fixture.state.db)
                        .await
                        .unwrap();
                }
                "administrator" => {
                    sqlx::query("UPDATE accounts SET admin=false WHERE id=$1")
                        .bind(fixture.identity.account_id)
                        .execute(&fixture.state.db)
                        .await
                        .unwrap();
                }
                _ => unreachable!(),
            }
            assert!(
                tokio::time::timeout(Duration::from_secs(5), worker)
                    .await
                    .unwrap()
                    .unwrap()
            );
            let result = fixture.stored(operation).await;
            assert_eq!(result["status"], "cancelled", "{action}: {result}");
            assert!(result["result"].is_null());
            if action == "protected" {
                assert_eq!(
                    fixture
                        .call(
                            Method::GET,
                            &format!("/api/v1/jobs/{operation}"),
                            Value::Null,
                            &fixture.token
                        )
                        .await
                        .status(),
                    404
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
                assert!(jobs.as_array().unwrap().is_empty());
            }
            hold.commit().await.unwrap();
            sqlx::query("UPDATE libraries SET protected=false WHERE id=$1")
                .bind(fixture.library)
                .execute(&fixture.state.db)
                .await
                .unwrap();
            sqlx::query("UPDATE sessions SET revoked=false WHERE id=$1")
                .bind(fixture.identity.session_id)
                .execute(&fixture.state.db)
                .await
                .unwrap();
            sqlx::query("UPDATE accounts SET admin=true WHERE id=$1")
                .bind(fixture.identity.account_id)
                .execute(&fixture.state.db)
                .await
                .unwrap();
        }
        assert_eq!(
            sqlx::query_scalar::<_, i64>(
                "SELECT count(*) FROM metadata_sources WHERE item_id=$1 AND source='provider'"
            )
            .bind(fixture.item)
            .fetch_one(&fixture.state.db)
            .await
            .unwrap(),
            0
        );
    })
    .await;
}

#[tokio::test]
#[ignore = "Uses configured PostgreSQL/Redis and controlled provider configuration/source races"]
async fn stale_results_and_exhausted_jobs_cannot_overwrite_metadata_or_remain_running() {
    run_case(|fixture|async move {
        for changed in ["source","configuration"] {
            let operation=fixture.start(true).await;
            let mut hold=fixture.state.db.begin().await.unwrap();
            sqlx::query("LOCK TABLE provider_cache IN ACCESS EXCLUSIVE MODE").execute(&mut *hold).await.unwrap();
            let worker=fixture.worker();
            fixture.wait_blocked().await;
            if changed=="source" {
                let mut tx=fixture.state.db.begin().await.unwrap();
                metadata::apply_sources(&mut tx,fixture.item,vec![("provider",Some(json!({"fields":{"title":"Newer provider","overview":"Newer overview"}})))]).await.unwrap();
                tx.commit().await.unwrap();
            } else {
                sqlx::query("UPDATE integrations SET options=$2 WHERE id=$1").bind(fixture.integration).bind(json!({"cache_ttl_seconds":3599})).execute(&fixture.state.db).await.unwrap();
            }
            hold.commit().await.unwrap();
            assert!(worker.await.unwrap());
            let result=fixture.operation(operation).await;
            assert_eq!(result["status"],"failed","{result}");
            assert_eq!(result["error"]["reason"],if changed=="source"{"metadata_changed"}else{"provider_configuration_changed"});
            assert!(result["result"].is_null());
        }
        let metadata:Value=sqlx::query_scalar("SELECT metadata FROM items WHERE id=$1").bind(fixture.item).fetch_one(&fixture.state.db).await.unwrap();
        assert_eq!(metadata["overview"],"Newer overview");
        let configuration:media_server::integrations::Integration=sqlx::query_as("SELECT id,kind,base_url,encrypted_secret,options FROM integrations WHERE id=$1").bind(fixture.integration).fetch_one(&fixture.state.db).await.unwrap();
        sqlx::query("UPDATE provider_cache SET configuration_signature=$2 WHERE integration_id=$1").bind(fixture.integration).bind(configuration.configuration_signature()).execute(&fixture.state.db).await.unwrap();
        let leased=fixture.start(true).await;
        let mut hold=fixture.state.db.begin().await.unwrap();
        sqlx::query("LOCK TABLE provider_cache IN ACCESS EXCLUSIVE MODE").execute(&mut *hold).await.unwrap();
        let worker=fixture.worker();
        fixture.wait_blocked().await;
        let previous_execution=fixture.stored(leased).await["execution_id"].clone();
        sqlx::query("UPDATE jobs SET lease_owner=$2 WHERE idempotency_key=$1")
            .bind(format!("provider_operation:{leased}")).bind(uuid::Uuid::new_v4()).execute(&fixture.state.db).await.unwrap();
        hold.commit().await.unwrap();
        assert!(worker.await.unwrap());
        assert_eq!(fixture.stored(leased).await["state"],"running");
        let metadata:Value=sqlx::query_scalar("SELECT metadata FROM items WHERE id=$1").bind(fixture.item).fetch_one(&fixture.state.db).await.unwrap();
        assert_eq!(metadata["overview"],"Newer overview");
        sqlx::query("UPDATE jobs SET lease_until=now()-interval '1 second' WHERE idempotency_key=$1")
            .bind(format!("provider_operation:{leased}")).execute(&fixture.state.db).await.unwrap();
        assert!(fixture.worker().await.unwrap());
        let recovered=fixture.stored(leased).await;
        assert_eq!(recovered["status"],"completed");
        assert_ne!(recovered["execution_id"],previous_execution);
        let operation=fixture.start(true).await;
        sqlx::query("UPDATE jobs SET state='running',attempts=5,lease_owner=$2,lease_until=now()-interval '1 second' WHERE idempotency_key=$1")
            .bind(format!("provider_operation:{operation}")).bind(uuid::Uuid::new_v4()).execute(&fixture.state.db).await.unwrap();
        assert!(!fixture.worker().await.unwrap());
        let result=fixture.operation(operation).await;
        assert_eq!(result["status"],"failed");
        assert_eq!(result["error"]["reason"],"provider_operation_failed");
    }).await;
}
