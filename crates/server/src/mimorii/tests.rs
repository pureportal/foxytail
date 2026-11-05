use super::*;

#[test]
fn enrollment_requires_a_scoped_heartbeat_token() {
    let token = format!("mim_hb_{}", "a".repeat(43));
    assert_eq!(enrollment_token(&format!(" {token}\n")).unwrap(), token);
    for value in [
        "",
        "mim_hb_short",
        "mim_agent_aaaaaaaa",
        "https://mimorii.app/api/heartbeats/secret",
    ] {
        assert!(enrollment_token(value).is_err());
    }
    assert!(enrollment_token(&format!("mim_hb_{}", "/".repeat(43))).is_err());
}

#[test]
fn server_addresses_require_secure_transport_without_embedded_credentials() {
    assert_eq!(
        server_url(DEFAULT_URL).unwrap().as_str(),
        "https://mimorii.app/"
    );
    assert_eq!(
        server_url("https://monitor.example/mimorii/")
            .unwrap()
            .path(),
        "/mimorii"
    );
    assert!(server_url("http://127.0.0.1:4310").is_ok());
    for value in [
        "http://monitor.example",
        "https://user:password@monitor.example",
        "https://monitor.example/?token=secret",
        "https://monitor.example/#secret",
        "file:///secret",
        "invalid",
    ] {
        assert!(server_url(value).is_err(), "{value}");
    }
}
