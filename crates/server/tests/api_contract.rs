use pureportal_api::mcp::{UNTRUSTED_DESCRIPTION, project_operations};
use serde_json::Value;
use std::collections::HashSet;

const UNTRUSTED_OUTPUTS: [(&str, &str); 38] = [
    ("get_item", "/properties/metadata"),
    (
        "search_library",
        "/properties/items/items/properties/metadata",
    ),
    ("get_request", "/properties/items/items/properties/metadata"),
    ("get_request", "/properties/request/properties/reason"),
    ("get_request", "/properties/history/items/properties/reason"),
    (
        "get_request",
        "/properties/request/properties/assistant/oneOf/0/properties/summary",
    ),
    (
        "get_request",
        "/properties/request/properties/download/oneOf/0/properties/releaseTitle",
    ),
    ("list_requests", "/properties/items/items/properties/reason"),
    (
        "discover_titles",
        "/properties/items/items/properties/overview",
    ),
    (
        "get_download_queue",
        "/properties/queue/items/properties/error",
    ),
    (
        "find_titles",
        "/properties/result/oneOf/0/oneOf/4/properties/page/properties/items/items/properties/disambiguation",
    ),
    (
        "find_titles",
        "/properties/result/oneOf/0/oneOf/6/properties/patch/properties/fields",
    ),
    (
        "list_releases",
        "/properties/items/items/properties/release/properties/title",
    ),
    (
        "list_releases",
        "/properties/items/items/properties/release/properties/subtitles",
    ),
    (
        "list_release_searches",
        "/properties/items/items/properties/releases/items/properties/title",
    ),
    (
        "list_release_searches",
        "/properties/items/items/properties/chosen",
    ),
    ("get_item_metadata", "/properties/metadata"),
    ("get_movie", "/properties/metadata"),
    (
        "get_movie",
        "/properties/details/oneOf/0/properties/overview",
    ),
    (
        "get_movie",
        "/properties/details/oneOf/0/properties/tagline",
    ),
    ("get_series", "/properties/metadata"),
    ("get_music_metadata", "/properties/sourceFields"),
    ("get_music_metadata", "/properties/overrides"),
    ("get_music_metadata", "/properties/fields"),
    ("get_title_details", "/properties/title/properties/overview"),
    ("get_title_details", "/properties/title/properties/tagline"),
    (
        "get_title_details",
        "/properties/similar/items/properties/overview",
    ),
    ("get_person_details", "/properties/biography"),
    ("get_franchise", "/properties/overview"),
    (
        "get_franchise",
        "/properties/parts/items/properties/overview",
    ),
    ("get_book", "/properties/overview"),
    (
        "get_book_text",
        "/properties/sections/items/properties/blocks/items/properties/text",
    ),
    (
        "get_youtube_channel",
        "/properties/channel/properties/description",
    ),
    (
        "get_youtube_channel_playlists",
        "/properties/items/items/properties/description",
    ),
    ("get_youtube_video", "/properties/description"),
    ("get_downloader_settings", "/properties/message"),
    (
        "list_devices",
        "/properties/items/items/properties/userAgent",
    ),
    ("list_plays", "/properties/items/items/properties/userAgent"),
];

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
fn agent_outputs_mark_text_from_people_and_external_systems() {
    let operations = project_operations(&media_server::api::document().unwrap()).unwrap();
    let output = |name: &str| {
        &operations
            .iter()
            .find(|operation| operation.name == name)
            .unwrap_or_else(|| panic!("{name} is not an operation"))
            .output_schema
    };
    for (name, pointer) in UNTRUSTED_OUTPUTS {
        assert_eq!(
            output(name)
                .pointer(pointer)
                .and_then(|field| field["description"].as_str()),
            Some(UNTRUSTED_DESCRIPTION),
            "{name} {pointer}"
        );
    }
    assert!(
        output("get_item")["properties"]["title"]
            .get("description")
            .is_none()
    );
    for operation in operations
        .iter()
        .filter(|operation| operation.agent_reachable())
    {
        assert!(
            !operation
                .input_schema
                .to_string()
                .contains(UNTRUSTED_DESCRIPTION),
            "{} marks its input",
            operation.name
        );
    }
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
