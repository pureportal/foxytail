#[path = "support/pairing.rs"]
#[allow(dead_code)]
mod fixture;
#[path = "mimorii/operations.rs"]
mod operations;

use axum::{
    Json, Router,
    extract::{Path, State},
    http::StatusCode,
    routing::post,
};
use fixture::{Fixture, response_json};
use futures_util::FutureExt;
use reqwest::Method;
use serde_json::{Value, json};
use std::sync::{
    Arc,
    atomic::{AtomicU16, Ordering},
};
use tokio::sync::mpsc;
type HeartbeatState = (mpsc::UnboundedSender<(String, Value)>, Arc<AtomicU16>);

#[tokio::test]
#[ignore = "Uses configured PostgreSQL/Redis and an isolated schema"]
async fn enrollment_reports_persists_redacts_and_disconnects() {
    let fixture = Fixture::new().await;
    let (sender, mut reports) = mpsc::unbounded_channel();
    let response_status = Arc::new(AtomicU16::new(202));
    let remote = Router::new()
        .route(
            "/api/heartbeats/{*token}",
            post(
                |State((sender, status)): State<HeartbeatState>,
                 Path(token): Path<String>,
                 Json(body): Json<Value>| async move {
                    if !token.ends_with("/reporting") {
                        sender.send((token, body)).unwrap();
                    }
                    (
                        StatusCode::from_u16(status.load(Ordering::SeqCst)).unwrap(),
                        Json(json!({"accepted":true})),
                    )
                },
            ),
        )
        .with_state((sender, response_status.clone()));
    let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
    let base = format!("http://{}", listener.local_addr().unwrap());
    let remote_task = tokio::spawn(async move {
        axum::serve(listener, remote).await.unwrap();
    });
    let outcome = std::panic::AssertUnwindSafe(async {
        let owner = fixture.actor("owner", true, true).await;
        let viewer = fixture.actor("viewer", false, true).await;
        let path = "/api/v1/server/mimorii";
        let token = format!("mim_hb_{}", "a".repeat(43));
        let body = json!({"base_url":base,"enrollment_code":token,"policy":{"enabled":true,"report_problems":true,"metrics":media_server::mimorii::metrics::definitions().iter().map(|m|m.key).collect::<Vec<_>>()}});
        for method in [Method::GET, Method::PUT, Method::PATCH, Method::DELETE] {
            let input = if method == Method::PUT {
                body.clone()
            } else if method == Method::PATCH {
                body["policy"].clone()
            } else {
                Value::Null
            };
            assert_eq!(
                fixture
                    .request(method.clone(), path, None, input.clone())
                    .await
                    .status(),
                401
            );
            assert_eq!(
                fixture
                    .request(method, path, Some(&viewer.token), input)
                    .await
                    .status(),
                403
            );
        }
        let initial = response_json(
            fixture
                .request(Method::GET, path, Some(&owner.token), Value::Null)
                .await,
            200,
        )
        .await;
        assert_eq!(initial["base_url"], "https://mimorii.app");
        assert_eq!(initial["connected"], false);
        assert_eq!(initial["enabled"], false);
        assert_eq!(initial["metrics"], json!([]));
        let paused = response_json(fixture.request(Method::PUT,path,Some(&owner.token),json!({"base_url":base,"enrollment_code":token})).await,200).await;
        assert_eq!(paused["enabled"], false);
        assert!(paused["last_sent_at"].is_null());
        assert!(reports.try_recv().is_err());
        let connected = response_json(
            fixture
                .request(Method::PUT, path, Some(&owner.token), body.clone())
                .await,
            200,
        )
        .await;
        assert_eq!(connected["connected"], true);
        assert!(connected["last_sent_at"].is_string());
        assert!(!connected.to_string().contains(&token));
        let (received_token, report) = reports.recv().await.unwrap();
        assert_eq!(received_token, token);
        assert_eq!(report["metadata"]["database"], true);
        assert_eq!(report["metadata"]["redis"], true);
        assert!(report["metadata"].get("application").is_none());
        operations::exercise(&fixture, &owner, &body, &mut reports).await;
        let encrypted: String =
            sqlx::query_scalar("SELECT encrypted_token FROM mimorii_connection")
                .fetch_one(&fixture.state.db)
                .await
                .unwrap();
        assert_ne!(encrypted, token);
        assert_eq!(
            media_server::security::decrypt(&encrypted, &fixture.state.config.master_key).unwrap(),
            token
        );

        response_status.store(404, Ordering::SeqCst);
        assert_eq!(
            fixture
                .request(Method::PUT, path, Some(&owner.token), body)
                .await
                .status(),
            400
        );
        assert!(reports.try_recv().is_err());
        let saved: String = sqlx::query_scalar("SELECT encrypted_token FROM mimorii_connection")
            .fetch_one(&fixture.state.db)
            .await
            .unwrap();
        assert_eq!(saved, encrypted);

        sqlx::query("UPDATE mimorii_connection SET next_report_at=now()-interval '1 minute'")
            .execute(&fixture.state.db)
            .await
            .unwrap();
        let reporter = tokio::spawn(media_server::mimorii::run(fixture.state.clone()));
        let failed: String = tokio::time::timeout(std::time::Duration::from_secs(5), async {
            loop {
                let error: Option<String> =
                    sqlx::query_scalar("SELECT last_error FROM mimorii_connection")
                        .fetch_one(&fixture.state.db)
                        .await
                        .unwrap();
                if let Some(error) = error {
                    break error;
                }
                tokio::task::yield_now().await;
            }
        })
        .await
        .unwrap();
        reporter.abort();
        assert_eq!(failed, "mimorii_code_rejected");
        let stopped = response_json(fixture.request(Method::PATCH,path,Some(&owner.token),json!({"enabled":false,"report_problems":false,"metrics":[]})).await,200).await;
        assert_eq!(stopped["enabled"], false);
        assert_eq!(stopped["metrics"], json!([]));
        assert_eq!(stopped["last_error"], "mimorii_code_rejected");
        assert!(reports.try_recv().is_err());
        response_status.store(202, Ordering::SeqCst);
        assert_eq!(
            fixture
                .request(Method::DELETE, path, Some(&owner.token), Value::Null)
                .await
                .status(),
            204
        );
        let disconnected = response_json(
            fixture
                .request(Method::GET, path, Some(&owner.token), Value::Null)
                .await,
            200,
        )
        .await;
        assert_eq!(disconnected["connected"], false);
    })
    .catch_unwind()
    .await;
    remote_task.abort();
    fixture.finish(outcome).await;
}
