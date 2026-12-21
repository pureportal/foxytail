use super::support::{Fixture, run_case};
use axum::{
    Json,
    extract::{Query, State},
    http::StatusCode,
    response::IntoResponse,
    routing::get,
};
use reqwest::Method;
use serde_json::{Value, json};
use std::{
    collections::HashMap,
    sync::{
        Arc,
        atomic::{AtomicBool, AtomicUsize, Ordering},
    },
    time::Duration,
};
use tokio::sync::Notify;
use uuid::Uuid;

#[derive(Clone, Default)]
struct Boundary {
    hold: Arc<AtomicBool>,
    invalid: Arc<AtomicBool>,
    calls: Arc<AtomicUsize>,
    started: Arc<Notify>,
    resume: Arc<Notify>,
}

struct Running(tokio::task::JoinHandle<()>);
impl Drop for Running {
    fn drop(&mut self) {
        self.0.abort();
    }
}

impl Boundary {
    async fn wait(&self) {
        self.calls.fetch_add(1, Ordering::SeqCst);
        if self.hold.load(Ordering::SeqCst) {
            self.started.notify_one();
            self.resume.notified().await;
        }
    }
}

async fn sab(
    State(boundary): State<Boundary>,
    axum::Form(body): axum::Form<HashMap<String, String>>,
) -> Json<Value> {
    assert_eq!(body["apikey"], "synthetic-provider-key");
    boundary.wait().await;
    if boundary.invalid.load(Ordering::SeqCst) {
        return Json(json!({"error":"remote secret diagnostic"}));
    }
    Json(match body["mode"].as_str() {
        "version" => json!({"version":"5.1.3","secret":"never return raw response"}),
        "get_cats" => json!({"categories":["movies","music"]}),
        _ => panic!("Unexpected SAB diagnostic"),
    })
}

async fn indexer(
    State(boundary): State<Boundary>,
    Query(query): Query<HashMap<String, String>>,
) -> axum::response::Response {
    assert_eq!(query["apikey"], "synthetic-provider-key");
    assert_eq!(query["t"], "caps");
    boundary.wait().await;
    if boundary.invalid.load(Ordering::SeqCst) {
        return (StatusCode::OK, "<invalid/>").into_response();
    }
    (StatusCode::OK, "<caps><limits max='100' default='50'/><searching><movie-search available='yes' supportedParams='q,imdbid'/></searching><categories><category id='2000' name='Movies'/></categories></caps>").into_response()
}

async fn serve(fixture: &Fixture, kind: &str, boundary: Boundary) -> Running {
    let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
    let origin = format!("http://{}", listener.local_addr().unwrap());
    sqlx::query("UPDATE integrations SET kind=$2,base_url=$3 WHERE id=$1")
        .bind(fixture.integration)
        .bind(kind)
        .bind(origin)
        .execute(&fixture.state.db)
        .await
        .unwrap();
    let router = axum::Router::new()
        .route("/api", get(indexer).post(sab))
        .with_state(boundary);
    Running(tokio::spawn(async move {
        axum::serve(listener, router).await.unwrap();
    }))
}

async fn start(fixture: &Fixture, operation: &str) -> Uuid {
    let response = tokio::time::timeout(
        Duration::from_secs(3),
        fixture.call(
            Method::POST,
            &format!(
                "/api/v1/integrations/{}/{}",
                fixture.integration,
                if operation == "capabilities" {
                    "check-capabilities"
                } else {
                    operation
                }
            ),
            Value::Null,
            &fixture.token,
        ),
    )
    .await
    .unwrap();
    assert_eq!(response.status(), 202, "{}", response.text().await.unwrap());
    response.json::<Value>().await.unwrap()["id"]
        .as_str()
        .unwrap()
        .parse()
        .unwrap()
}

#[tokio::test]
#[ignore = "Uses configured PostgreSQL/Redis and controlled real HTTP provider responses"]
async fn diagnostics_are_queued_redacted_cancellable_and_session_scoped() {
    run_case(|fixture|async move {
        let boundary=Boundary::default();
        let _server=serve(&fixture,"sabnzbd",boundary.clone()).await;
        boundary.hold.store(true,Ordering::SeqCst);
        let cancelled=start(&fixture,"test").await;
        assert_eq!(fixture.operation(cancelled).await["status"],"working");
        assert_eq!(boundary.calls.load(Ordering::SeqCst),0);
        for token in [&fixture.second,&fixture.viewer] {
            assert_eq!(fixture.call(Method::GET,&format!("/api/v1/jobs/{cancelled}"),Value::Null,token).await.status(),404);
        }
        assert_eq!(fixture.call(Method::POST,&format!("/api/v1/integrations/{}/test",fixture.integration),Value::Null,&fixture.viewer).await.status(),403);
        assert_eq!(fixture.call(Method::POST,&format!("/api/v1/integrations/{}/check-capabilities",fixture.integration),Value::Null,&fixture.token).await.status(),422);
        let worker=fixture.worker();
        tokio::time::timeout(Duration::from_secs(5),boundary.started.notified()).await.unwrap();
        assert_eq!(fixture.call(Method::DELETE,&format!("/api/v1/jobs/{cancelled}"),Value::Null,&fixture.token).await.status(),204);
        assert!(tokio::time::timeout(Duration::from_secs(5),worker).await.unwrap().unwrap());
        assert_eq!(fixture.operation(cancelled).await["status"],"cancelled");
        boundary.hold.store(false,Ordering::SeqCst);
        boundary.resume.notify_waiters();
        let completed=start(&fixture,"test").await;
        assert!(fixture.worker().await.unwrap());
        let result=fixture.operation(completed).await;
        assert_eq!(result["status"],"completed","{result}");
        assert_eq!(result["result"],json!({"type":"diagnostic","diagnostic":{"provider":"sabnzbd","version":"5.1.3","categories":["movies","music"]}}));
        assert!(!result.to_string().contains("secret"));
        boundary.invalid.store(true,Ordering::SeqCst);
        let failed=start(&fixture,"test").await;
        assert!(fixture.worker().await.unwrap());
        let failed=fixture.operation(failed).await;
        assert_eq!(failed["status"],"failed");
        assert_eq!(failed["error"]["reason"],"invalid_provider_response");
        assert!(failed["result"].is_null());
        for action in ["administrator","revoked","disabled"] {
            boundary.hold.store(true,Ordering::SeqCst);
            let pending=start(&fixture,"test").await;
            let worker=fixture.worker();
            tokio::time::timeout(Duration::from_secs(5),boundary.started.notified()).await.unwrap();
            match action {
                "administrator" => { sqlx::query("UPDATE accounts SET admin=false WHERE id=$1").bind(fixture.identity.account_id).execute(&fixture.state.db).await.unwrap(); }
                "revoked" => { sqlx::query("UPDATE sessions SET revoked=true WHERE id=$1").bind(fixture.identity.session_id).execute(&fixture.state.db).await.unwrap(); }
                "disabled" => { sqlx::query("UPDATE integrations SET enabled=false WHERE id=$1").bind(fixture.integration).execute(&fixture.state.db).await.unwrap(); }
                _ => unreachable!(),
            }
            assert!(tokio::time::timeout(Duration::from_secs(5),worker).await.unwrap().unwrap());
            assert_eq!(fixture.stored(pending).await["state"],"cancelled","{action}");
            boundary.hold.store(false,Ordering::SeqCst);
            boundary.resume.notify_waiters();
            sqlx::query("UPDATE accounts SET admin=true WHERE id=$1").bind(fixture.identity.account_id).execute(&fixture.state.db).await.unwrap();
            sqlx::query("UPDATE sessions SET revoked=false WHERE id=$1").bind(fixture.identity.session_id).execute(&fixture.state.db).await.unwrap();
            sqlx::query("UPDATE integrations SET enabled=true WHERE id=$1").bind(fixture.integration).execute(&fixture.state.db).await.unwrap();
        }
    }).await;
}

#[tokio::test]
#[ignore = "Uses configured PostgreSQL/Redis and real Newznab HTTP capability responses"]
async fn queued_capabilities_reject_changed_configuration_and_do_not_poison_cache() {
    run_case(|fixture| async move {
        let boundary = Boundary::default();
        let _server = serve(&fixture, "newznab", boundary.clone()).await;
        assert_eq!(
            fixture
                .call(
                    Method::GET,
                    &format!(
                        "/api/v1/integrations/{}/check-capabilities",
                        fixture.integration
                    ),
                    Value::Null,
                    &fixture.token
                )
                .await
                .status(),
            422
        );
        let operation = start(&fixture, "capabilities").await;
        assert_eq!(fixture.operation(operation).await["status"], "working");
        assert!(fixture.worker().await.unwrap());
        let result = fixture.operation(operation).await;
        assert_eq!(result["status"], "completed", "{result}");
        assert_eq!(result["result"]["type"], "capabilities");
        assert_eq!(
            result["result"]["capabilities"]["categories"][0]["name"],
            "Movies"
        );
        assert_eq!(boundary.calls.load(Ordering::SeqCst), 1);
        let diagnostic = start(&fixture, "test").await;
        assert!(fixture.worker().await.unwrap());
        assert_eq!(
            fixture.operation(diagnostic).await["result"]["diagnostic"]["provider"],
            "newznab"
        );
        assert_eq!(boundary.calls.load(Ordering::SeqCst), 2);
        boundary.invalid.store(true, Ordering::SeqCst);
        let outage = start(&fixture, "test").await;
        assert!(fixture.worker().await.unwrap());
        let outage = fixture.operation(outage).await;
        assert_eq!(outage["status"], "failed", "{outage}");
        assert_eq!(outage["error"]["reason"], "invalid_indexer_response");
        boundary.invalid.store(false, Ordering::SeqCst);
        sqlx::query("DELETE FROM indexer_capabilities")
            .execute(&fixture.state.db)
            .await
            .unwrap();
        boundary.hold.store(true, Ordering::SeqCst);
        let stale = start(&fixture, "capabilities").await;
        let worker = fixture.worker();
        tokio::time::timeout(Duration::from_secs(10), boundary.started.notified())
            .await
            .unwrap();
        sqlx::query(
            "UPDATE integrations SET options=options||'{\"revision\":1}'::jsonb WHERE id=$1",
        )
        .bind(fixture.integration)
        .execute(&fixture.state.db)
        .await
        .unwrap();
        boundary.hold.store(false, Ordering::SeqCst);
        boundary.resume.notify_waiters();
        assert!(worker.await.unwrap());
        let result = fixture.operation(stale).await;
        assert_eq!(result["status"], "failed");
        assert_eq!(result["error"]["reason"], "provider_configuration_changed");
        assert_eq!(
            sqlx::query_scalar::<_, i64>("SELECT count(*) FROM indexer_capabilities")
                .fetch_one(&fixture.state.db)
                .await
                .unwrap(),
            0
        );
        let fresh = start(&fixture, "capabilities").await;
        assert!(fixture.worker().await.unwrap());
        assert_eq!(fixture.operation(fresh).await["status"], "completed");
        assert_eq!(boundary.calls.load(Ordering::SeqCst), 5);
    })
    .await;
}
