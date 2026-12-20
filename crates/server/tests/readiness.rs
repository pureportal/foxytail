use axum::{
    body::Body,
    http::{Request, StatusCode},
};
use futures_util::FutureExt;
use media_server::{AppState, config::Config};
use redis::aio::ConnectionManager;
use sqlx::postgres::PgPoolOptions;
use std::time::{Duration, Instant};
use tower::ServiceExt;
use uuid::Uuid;

#[path = "support/stalling_relay.rs"]
mod stalling_relay;
use stalling_relay::StallingRelay;

async fn status(state: &AppState, path: &str) -> StatusCode {
    tokio::time::timeout(
        Duration::from_secs(3),
        media_server::router(state.clone())
            .unwrap()
            .oneshot(Request::builder().uri(path).body(Body::empty()).unwrap()),
    )
    .await
    .expect("Health response exceeded three seconds")
    .unwrap()
    .status()
}

async fn stalled(state: &AppState) {
    assert_eq!(status(state, "/health/live").await, StatusCode::OK);
    let started = Instant::now();
    assert_eq!(
        status(state, "/health/ready").await,
        StatusCode::SERVICE_UNAVAILABLE
    );
    assert!(
        started.elapsed() >= Duration::from_millis(1800),
        "The dependency must stall rather than fail immediately"
    );
}

async fn healthcheck_cli_times_out() {
    let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
    let mut command = tokio::process::Command::new(env!("CARGO_BIN_EXE_media-server"));
    command
        .arg("healthcheck")
        .env("MEDIA_LISTEN", listener.local_addr().unwrap().to_string())
        .kill_on_drop(true)
        .stdout(std::process::Stdio::null())
        .stderr(std::process::Stdio::piped());
    let started = Instant::now();
    let process = command.spawn().unwrap();
    let (_connection, _) = tokio::time::timeout(Duration::from_secs(2), listener.accept())
        .await
        .unwrap()
        .unwrap();
    let result = tokio::time::timeout(Duration::from_secs(4), process.wait_with_output())
        .await
        .expect("Healthcheck CLI did not enforce its own deadline")
        .unwrap();
    assert!(!result.status.success());
    assert!(started.elapsed() >= Duration::from_millis(2800));
    assert!(String::from_utf8_lossy(&result.stderr).contains("timed out"));
}

#[tokio::test]
#[ignore = "Uses configured PostgreSQL/Redis through owned, pausable TCP relays"]
async fn readiness_bounds_stalled_dependencies_and_recovers_without_restart() {
    dotenvy::dotenv().ok();
    let root = tempfile::tempdir().unwrap();
    let mut config = Config::load().unwrap();
    config.schema = format!("readiness_{}", Uuid::new_v4().simple());
    config.data_root = root.path().into();
    let state = media_server::connect(config.clone(), true).await.unwrap();
    let outcome = std::panic::AssertUnwindSafe(async {
        assert_eq!(status(&state, "/health/ready").await, StatusCode::OK);
        healthcheck_cli_times_out().await;
        let postgres = StallingRelay::start(
            config.database.get_host().to_owned(),
            config.database.get_port(),
        )
        .await;
        let database = PgPoolOptions::new()
            .max_connections(1)
            .connect_with(
                config
                    .database
                    .clone()
                    .host("127.0.0.1")
                    .port(postgres.address.port()),
            )
            .await
            .unwrap();
        let mut probing = state.clone();
        probing.db = database.clone();
        assert_eq!(status(&probing, "/health/ready").await, StatusCode::OK);
        postgres.pause(true);
        stalled(&probing).await;
        postgres.pause(false);
        assert_eq!(status(&probing, "/health/ready").await, StatusCode::OK);
        let held = database.acquire().await.unwrap();
        stalled(&probing).await;
        drop(held);
        assert_eq!(status(&probing, "/health/ready").await, StatusCode::OK);
        database.close().await;

        let mut redis_url = url::Url::parse(&config.redis_url).unwrap();
        let redis = StallingRelay::start(
            redis_url.host_str().unwrap().to_owned(),
            redis_url.port_or_known_default().unwrap_or(6379),
        )
        .await;
        redis_url.set_host(Some("127.0.0.1")).unwrap();
        redis_url.set_port(Some(redis.address.port())).unwrap();
        probing = state.clone();
        probing.redis = ConnectionManager::new(redis::Client::open(redis_url.as_str()).unwrap())
            .await
            .unwrap();
        assert_eq!(status(&probing, "/health/ready").await, StatusCode::OK);
        redis.pause(true);
        stalled(&probing).await;
        redis.pause(false);
        assert_eq!(status(&probing, "/health/ready").await, StatusCode::OK);

        let unavailable = PgPoolOptions::new().connect_lazy_with(
            config
                .database
                .clone()
                .host("127.0.0.1")
                .port(postgres.address.port()),
        );
        postgres.pause(true);
        probing.db = unavailable.clone();
        stalled(&probing).await;
        postgres.pause(false);
        assert_eq!(status(&probing, "/health/ready").await, StatusCode::OK);
        unavailable.close().await;

        probing.db = database;
        assert_eq!(
            status(&probing, "/health/ready").await,
            StatusCode::SERVICE_UNAVAILABLE
        );
        assert_eq!(status(&state, "/health/ready").await, StatusCode::OK);
    })
    .catch_unwind()
    .await;
    sqlx::query(sqlx::AssertSqlSafe(format!(
        "DROP SCHEMA {} CASCADE",
        config.schema
    )))
    .execute(&state.db)
    .await
    .unwrap();
    state.db.close().await;
    if let Err(error) = outcome {
        std::panic::resume_unwind(error);
    }
}
