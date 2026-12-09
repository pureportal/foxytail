#[path = "support/server.rs"]
mod server;

use media_server::config::Config;
use uuid::Uuid;

#[tokio::test]
#[ignore = "Uses configured PostgreSQL/Redis, Node.js and the PurePortal conformance package in PUREPORTAL_CONFORMANCE"]
async fn sign_in_surface_passes_the_pureportal_auth_checks() {
    dotenvy::dotenv().ok();
    let conformance = std::env::var("PUREPORTAL_CONFORMANCE")
        .expect("PUREPORTAL_CONFORMANCE points to the @pureportal/conformance package");
    let directory = tempfile::tempdir().unwrap();
    let mut config = Config::load().unwrap();
    config.schema = format!("test_{}", Uuid::new_v4().simple());
    config.data_root = directory.path().into();
    config.local_http = true;
    let schema = config.schema.clone();
    let state = media_server::connect(config, true).await.unwrap();
    let (state, origin, task) = server::serve(state).await;
    let script =
        std::path::Path::new(env!("CARGO_MANIFEST_DIR")).join("tests/conformance/auth.mjs");
    let output = tokio::process::Command::new("node")
        .arg(script)
        .arg(&origin)
        .arg(&conformance)
        .output()
        .await
        .unwrap();
    drop(task);
    sqlx::query(sqlx::AssertSqlSafe(format!("DROP SCHEMA {schema} CASCADE")))
        .execute(&state.db)
        .await
        .unwrap();
    state.db.close().await;
    let report = String::from_utf8_lossy(&output.stdout);
    assert!(
        output.status.success(),
        "{report}{}",
        String::from_utf8_lossy(&output.stderr)
    );
    assert_eq!(
        report
            .lines()
            .filter(|line| line.starts_with("passed "))
            .count(),
        6,
        "{report}"
    );
}
