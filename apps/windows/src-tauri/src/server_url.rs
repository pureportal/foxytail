pub fn uses_allowed_transport(url: &url::Url) -> bool {
    url.scheme() == "https"
        || (cfg!(debug_assertions)
            && url.scheme() == "http"
            && matches!(url.host_str(), Some("localhost" | "127.0.0.1" | "[::1]")))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn loopback_http_is_only_available_in_development() {
        for origin in [
            "http://localhost:43990",
            "http://127.0.0.1:43990",
            "http://[::1]:43990",
        ] {
            assert_eq!(
                uses_allowed_transport(&url::Url::parse(origin).unwrap()),
                cfg!(debug_assertions),
                "{origin}"
            );
        }
    }

    #[test]
    fn remote_servers_require_https() {
        for origin in [
            "http://media.example",
            "http://192.168.1.2:43990",
            "http://127.0.0.1.example",
            "ftp://localhost",
            "file:///C:/Windows",
        ] {
            assert!(
                !uses_allowed_transport(&url::Url::parse(origin).unwrap()),
                "{origin}"
            );
        }
        assert!(uses_allowed_transport(
            &url::Url::parse("https://media.example").unwrap()
        ));
    }
}
