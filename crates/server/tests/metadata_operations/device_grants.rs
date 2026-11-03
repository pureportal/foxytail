use super::{device_credentials, support::run_case};
use reqwest::Method;
use serde_json::Value;
use std::time::Duration;
use uuid::Uuid;

#[tokio::test]
#[ignore = "Uses configured PostgreSQL/Redis and controlled pending provider reads"]
async fn queued_and_running_work_use_the_live_device_grant_and_keep_request_expiry_enforced() {
    run_case(|mut fixture| async move {
        let approver = fixture.token.clone();
        for phase in ["queued-access", "running-access", "queued-grant", "running-grant"] {
            let credential = device_credentials::pair(&fixture.client, &fixture.origin, &approver, true).await;
            let session = credential["session_id"].as_str().unwrap().parse::<Uuid>().unwrap();
            fixture.token = credential["access_token"].as_str().unwrap().to_owned();
            let operation = fixture.start(false).await;
            let mut hold = None;
            let mut worker = None;
            if phase.starts_with("running") {
                let mut transaction = fixture.state.db.begin().await.unwrap();
                sqlx::query("LOCK TABLE provider_cache IN ACCESS EXCLUSIVE MODE").execute(&mut *transaction).await.unwrap();
                worker = Some(fixture.worker());
                fixture.wait_blocked().await;
                hold = Some(transaction);
            }
            sqlx::query("UPDATE sessions SET access_expires_at=clock_timestamp()-interval '1 second' WHERE id=$1")
                .bind(session).execute(&fixture.state.db).await.unwrap();
            assert_eq!(fixture.call(Method::GET,"/api/v1/auth/me",Value::Null,&fixture.token).await.status(),401);
            if phase.ends_with("grant") {
                sqlx::query("UPDATE device_refresh_credentials SET expires_at=clock_timestamp()-interval '1 second' WHERE session_id=$1 AND used_at IS NULL")
                    .bind(session).execute(&fixture.state.db).await.unwrap();
            } else if let Some(transaction) = hold.take() {
                transaction.commit().await.unwrap();
            }
            let worker = worker.unwrap_or_else(|| fixture.worker());
            assert!(tokio::time::timeout(Duration::from_secs(5),worker).await.unwrap().unwrap());
            let expected = if phase.ends_with("grant") { "cancelled" } else { "ready" };
            assert_eq!(fixture.stored(operation).await["state"],expected,"{phase}");
            if let Some(transaction) = hold.take() { transaction.commit().await.unwrap(); }
            if expected == "ready" {
                let current = device_credentials::refresh(&fixture.client,&fixture.origin,&credential).await;
                assert_eq!(current["session_id"],credential["session_id"]);
                fixture.token = current["access_token"].as_str().unwrap().to_owned();
                assert_eq!(fixture.operation(operation).await["state"],"ready");
            } else {
                let response = fixture.client.post(format!("{}/api/v1/auth/device/refresh",fixture.origin))
                    .json(&serde_json::json!({"server_id":credential["server_id"],"refresh_token":credential["refresh_token"],"request_id":Uuid::new_v4()})).send().await.unwrap();
                assert_eq!(response.status(),401);
                assert!(fixture.stored(operation).await["result"].is_null());
            }
        }
    }).await;
}
