use serde_json::Value;
use std::collections::HashSet;

#[test]
fn operations_use_unique_ids_and_scoped_security() {
    let document = serde_json::to_value(media_server::api::document()).unwrap();
    assert_eq!(document["openapi"], "3.1.0");
    let mut ids = HashSet::new();
    for (path, item) in document["paths"].as_object().unwrap() {
        for (method, operation) in item.as_object().unwrap() {
            if !["get", "post", "put", "patch", "delete", "head"].contains(&method.as_str()) {
                continue;
            }
            let id = operation["operationId"].as_str().unwrap();
            assert!(ids.insert(id), "Duplicate operation ID: {id}");
            let offline_delivery = path.starts_with("/api/v1/offline/downloads/{id}/")
                && (path.ends_with("/media")
                    || path.ends_with("/artwork")
                    || path.contains("/subtitles/"));
            if path.ends_with("/original")
                || path.contains("/hls/")
                || path.ends_with("/subtitles.vtt")
                || path.ends_with("/preview.jpg")
                || offline_delivery
            {
                assert_eq!(operation["security"], serde_json::json!([{"ticket":[]}]));
            } else if path.starts_with("/api/v1/")
                && ![
                    "/api/v1/auth/login",
                    "/api/v1/setup",
                    "/api/v1/auth/device/start",
                    "/api/v1/auth/device/poll",
                    "/api/v1/auth/device/cancel",
                    "/api/v1/auth/device/invitations/claim",
                    "/api/v1/auth/device/refresh",
                    "/api/v1/auth/refresh",
                    "/api/v1/openapi.json",
                ]
                .contains(&path.as_str())
            {
                let security = operation["security"].as_array().unwrap();
                assert!(security.iter().any(|entry| entry.get("bearer").is_some()));
                assert!(security.iter().any(|entry| entry.get("cookie").is_some()));
                if !["get", "head"].contains(&method.as_str()) {
                    assert!(
                        security
                            .iter()
                            .any(|entry| entry.get("cookie").is_some()
                                && entry.get("csrf").is_some())
                    );
                }
            }
        }
    }
    assert!(ids.len() > 55);
    let integration = &document["components"]["schemas"]["Integration"]["properties"];
    assert!(integration.get("enabled").is_some());
    assert!(integration.get("secret").is_none());
    assert!(integration.get("encrypted_secret").is_none());
}

#[test]
fn schema_export_does_not_require_services_or_secrets() {
    let output = std::process::Command::new(env!("CARGO_BIN_EXE_media-server"))
        .arg("openapi")
        .env("DB_HOST", "invalid.example")
        .env("REDIS_HOST", "invalid.example")
        .env("MEDIA_MASTER_KEY", "invalid")
        .output()
        .unwrap();
    assert!(output.status.success());
    let document: Value = serde_json::from_slice(&output.stdout).unwrap();
    assert_eq!(document["openapi"], "3.1.0");
    assert!(document["paths"]["/api/v1/music/queue"]["put"].is_object());
}
