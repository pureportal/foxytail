#[path = "support/pairing.rs"]
#[allow(dead_code)]
mod fixture;

use fixture::{Fixture, response_json};
use futures_util::FutureExt;
use reqwest::Method;
use serde_json::json;
use std::path::{Path, PathBuf};
use time::{Duration, OffsetDateTime, format_description::well_known::Rfc3339};

const SUITE_TIMEOUT: std::time::Duration = std::time::Duration::from_secs(20 * 60);

fn repository() -> PathBuf {
    Path::new(env!("CARGO_MANIFEST_DIR")).join("../..")
}

fn web_root(directory: &Path) {
    let brand = directory.join("brand");
    std::fs::create_dir_all(&brand).unwrap();
    std::fs::write(
        directory.join("index.html"),
        "<!doctype html><title>Foxytail</title>",
    )
    .unwrap();
    for icon in ["foxytail.svg", "icon-512.png"] {
        std::fs::copy(
            repository().join("apps/web/public/brand").join(icon),
            brand.join(icon),
        )
        .unwrap();
    }
}

#[tokio::test]
#[ignore = "Runs the PurePortal conformance suite with Node against configured PostgreSQL/Redis"]
async fn the_mcp_server_passes_pureportal_conformance() {
    let web = tempfile::tempdir().unwrap();
    web_root(web.path());
    let fixture = Fixture::configured(|config| config.web_root = web.path().into()).await;
    let outcome = std::panic::AssertUnwindSafe(async {
        let first = fixture.actor("conformance-first", true, true).await;
        let second = fixture.actor("conformance-second", false, true).await;
        let expires_at = (OffsetDateTime::now_utc() + Duration::days(1))
            .format(&Rfc3339)
            .unwrap();
        let token = response_json(
            fixture
                .browser_request(
                    Method::POST,
                    "/api/v1/access-tokens",
                    &first,
                    json!({"name": "Conformance", "scopes": ["mcp:read", "mcp:write"], "expiresAt": expires_at}),
                )
                .await,
            201,
        )
        .await;
        let mut suite = tokio::process::Command::new("node")
            .arg("tests/agent-conformance.ts")
            .current_dir(repository())
            .env("FOXYTAIL_CONFORMANCE_URL", &fixture.origin)
            .env("FOXYTAIL_CONFORMANCE_COOKIE", &first.browser.cookie)
            .env("FOXYTAIL_CONFORMANCE_SECOND_COOKIE", &second.browser.cookie)
            .env("FOXYTAIL_CONFORMANCE_PAT", token["token"].as_str().unwrap())
            .kill_on_drop(true)
            .spawn()
            .unwrap();
        let status = tokio::time::timeout(SUITE_TIMEOUT, suite.wait())
            .await
            .expect("PurePortal conformance finishes")
            .unwrap();
        assert!(status.success(), "PurePortal conformance failed");
    })
    .catch_unwind()
    .await;
    fixture.finish(outcome).await;
}
