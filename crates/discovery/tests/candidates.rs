use foxytail_discovery::{Candidate, SERVICE_TYPE};
use mdns_sd::ServiceInfo;
use uuid::Uuid;

fn candidate() -> Candidate {
    Candidate::new(Uuid::from_u128(42), "https://media.example:8443", "Home").unwrap()
}

#[test]
fn accepts_only_bounded_https_origins_and_visible_names() {
    let valid = candidate();
    assert_eq!(valid.origin, "https://media.example:8443");
    for origin in [
        "http://media.example",
        "https://user:secret@media.example",
        "https://media.example/a",
        "https://media.example/?token=secret",
        "https://media.example/#secret",
        "file:///media",
    ] {
        assert!(Candidate::new(valid.server_id, origin, "Home").is_err());
    }
    for name in ["", " Home", "Home\n", "Home\u{202e}", &"a".repeat(81)] {
        assert!(Candidate::new(valid.server_id, &valid.origin, name).is_err());
    }
    assert!(Candidate::new(Uuid::nil(), &valid.origin, &valid.name).is_err());
}

#[test]
fn forged_txt_records_remain_candidates_and_require_current_contract() {
    let valid = candidate();
    let id = valid.server_id.to_string();
    let original = [
        ("api", "1"),
        ("id", id.as_str()),
        ("url", valid.origin.as_str()),
        ("name", valid.name.as_str()),
    ];
    let service = |properties: &[(&str, &str)], port| {
        ServiceInfo::new(
            SERVICE_TYPE,
            "Home",
            "home.local.",
            "127.0.0.1",
            port,
            properties,
        )
        .unwrap()
        .as_resolved_service()
    };
    assert_eq!(
        Candidate::from_service(&service(&original, 8443)).unwrap(),
        valid
    );
    assert!(Candidate::from_service(&service(&original, 443)).is_err());
    for (key, value) in [
        ("api", "2"),
        ("id", "not-a-uuid"),
        ("id", "00000000-0000-0000-0000-00000000002A"),
        ("url", "http://media.example"),
        ("name", "Home\n"),
    ] {
        let mut changed = original;
        changed
            .iter_mut()
            .find(|property| property.0 == key)
            .unwrap()
            .1 = value;
        assert!(Candidate::from_service(&service(&changed, 8443)).is_err());
    }
    assert!(Candidate::from_service(&service(&original[..3], 8443)).is_err());
}
