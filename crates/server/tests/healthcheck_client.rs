use axum::{
    Router,
    body::Body,
    http::{Response, StatusCode},
    routing::get,
};
use std::{
    net::{IpAddr, Ipv4Addr, Ipv6Addr, SocketAddr},
    sync::{
        Arc,
        atomic::{AtomicU16, AtomicUsize, Ordering},
    },
    time::Duration,
};
use uuid::Uuid;

async fn probe(address: SocketAddr, directory: &std::path::Path) -> std::process::Output {
    let mut command = tokio::process::Command::new(env!("CARGO_BIN_EXE_media-server"));
    command
        .arg("healthcheck")
        .current_dir(directory)
        .env("MEDIA_LISTEN", address.to_string())
        .env("MEDIA_PUBLIC_BASE_URL", "https://localhost")
        .env(
            "MEDIA_MASTER_KEY",
            format!("{}{}", Uuid::new_v4().simple(), Uuid::new_v4().simple()),
        )
        .env("DB_PASSWORD", Uuid::new_v4().to_string())
        .env("REDIS_PASSWORD", Uuid::new_v4().to_string())
        .env_remove("MEDIA_MASTER_KEY_FILE")
        .env_remove("DB_PASSWORD_FILE")
        .env_remove("REDIS_PASSWORD_FILE")
        .env("HTTP_PROXY", "http://127.0.0.1:1")
        .env("HTTPS_PROXY", "http://127.0.0.1:1")
        .env("ALL_PROXY", "http://127.0.0.1:1")
        .env("NO_PROXY", "")
        .env("http_proxy", "http://127.0.0.1:1")
        .env("https_proxy", "http://127.0.0.1:1")
        .env("all_proxy", "http://127.0.0.1:1")
        .env("no_proxy", "")
        .kill_on_drop(true);
    tokio::time::timeout(Duration::from_secs(5), command.output())
        .await
        .expect("The local healthcheck exceeded its process budget")
        .unwrap()
}

#[tokio::test]
async fn healthcheck_uses_loopback_for_wildcard_listeners_and_rejects_redirects() {
    let directory = tempfile::tempdir().unwrap();
    for (loopback, wildcard) in [
        (
            IpAddr::V4(Ipv4Addr::LOCALHOST),
            IpAddr::V4(Ipv4Addr::UNSPECIFIED),
        ),
        (
            IpAddr::V6(Ipv6Addr::LOCALHOST),
            IpAddr::V6(Ipv6Addr::UNSPECIFIED),
        ),
    ] {
        let listener = tokio::net::TcpListener::bind(SocketAddr::new(loopback, 0))
            .await
            .unwrap();
        let port = listener.local_addr().unwrap().port();
        let status = Arc::new(AtomicU16::new(200));
        let requests = Arc::new(AtomicUsize::new(0));
        let redirects = Arc::new(AtomicUsize::new(0));
        let ready_status = status.clone();
        let ready_requests = requests.clone();
        let redirect_requests = redirects.clone();
        let router = Router::new()
            .route(
                "/health/ready",
                get(move || {
                    let status = ready_status.clone();
                    let requests = ready_requests.clone();
                    async move {
                        requests.fetch_add(1, Ordering::SeqCst);
                        Response::builder()
                            .status(StatusCode::from_u16(status.load(Ordering::SeqCst)).unwrap())
                            .header("location", "/redirect-target")
                            .body(Body::empty())
                            .unwrap()
                    }
                }),
            )
            .route(
                "/redirect-target",
                get(move || {
                    let requests = redirect_requests.clone();
                    async move {
                        requests.fetch_add(1, Ordering::SeqCst);
                        StatusCode::OK
                    }
                }),
            );
        let server = tokio::spawn(async move { axum::serve(listener, router).await.unwrap() });
        for address in [loopback, wildcard] {
            let output = probe(SocketAddr::new(address, port), directory.path()).await;
            assert!(
                output.status.success(),
                "{}",
                String::from_utf8_lossy(&output.stderr)
            );
        }
        for rejected in [503, 302] {
            status.store(rejected, Ordering::SeqCst);
            let output = probe(SocketAddr::new(wildcard, port), directory.path()).await;
            assert!(!output.status.success());
            assert!(String::from_utf8_lossy(&output.stderr).contains("Server is not ready"));
        }
        assert_eq!(requests.load(Ordering::SeqCst), 4);
        assert_eq!(redirects.load(Ordering::SeqCst), 0);
        server.abort();
        assert!(server.await.unwrap_err().is_cancelled());
    }
}
