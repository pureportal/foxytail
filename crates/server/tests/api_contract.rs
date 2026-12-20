use serde_json::Value;
use std::collections::HashSet;

#[test]
fn operations_use_unique_ids_and_hide_integration_secrets() {
    let document = media_server::api::document().unwrap();
    assert_eq!(document["openapi"], "3.1.0");
    let mut ids = HashSet::new();
    for (path, item) in document["paths"].as_object().unwrap() {
        for (method, operation) in item.as_object().unwrap() {
            if !["get", "post", "put", "patch", "delete"].contains(&method.as_str()) {
                continue;
            }
            let id = operation["operationId"].as_str().unwrap();
            assert!(ids.insert(id), "Duplicate operation ID: {id}");
            let public =
                ["/device-invitations/claim", "/device-pairings/cancel"].contains(&path.as_str());
            assert_eq!(
                operation["security"]
                    .as_array()
                    .is_some_and(|security| !security.is_empty()),
                !public,
                "{id} security"
            );
        }
    }
    assert!(ids.len() > 250);
    let integration = &document["components"]["schemas"]["Integration"]["properties"];
    assert!(integration.get("enabled").is_some());
    assert!(integration.get("secret").is_none());
    assert!(integration.get("encryptedSecret").is_none());
}

#[test]
fn schema_export_does_not_require_services_or_secrets() {
    let directory = tempfile::tempdir().unwrap();
    let output = directory.path().join("foxytail.openapi.json");
    let status = std::process::Command::new(env!("CARGO_BIN_EXE_media-server"))
        .arg("openapi")
        .arg(&output)
        .env("DB_HOST", "invalid.example")
        .env("REDIS_HOST", "invalid.example")
        .env("MEDIA_MASTER_KEY", "invalid")
        .status()
        .unwrap();
    assert!(status.success());
    let document: Value = serde_json::from_slice(&std::fs::read(output).unwrap()).unwrap();
    assert_eq!(document["openapi"], "3.1.0");
    assert!(document["paths"]["/music-queues/current"]["put"].is_object());
}
