fn activation_url(value: &str) -> Result<String, String> {
    let invalid = || "Invalid device activation URL".to_string();
    if value.len() > 2048
        || value
            .bytes()
            .any(|character| character <= 32 || character == 127)
    {
        return Err(invalid());
    }
    let url = url::Url::parse(value).map_err(|_| invalid())?;
    let code = url.query().and_then(|query| query.strip_prefix("code="));
    if !crate::server_url::uses_allowed_transport(&url)
        || url.host_str().is_none()
        || !url.username().is_empty()
        || url.password().is_some()
        || url.fragment().is_some()
        || url.path() != "/activate"
        || !code.is_some_and(|code| {
            code.len() == 8
                && code
                    .bytes()
                    .all(|character| matches!(character, b'0'..=b'9' | b'A'..=b'F'))
        })
    {
        return Err(invalid());
    }
    Ok(url.to_string())
}

#[tauri::command]
pub async fn open_activation(app: tauri::AppHandle, url: String) -> Result<(), String> {
    use tauri_plugin_opener::OpenerExt;
    let url = activation_url(&url)?;
    tauri::async_runtime::spawn_blocking(move || {
        app.opener().open_url(url, None::<&str>).map_err(|_| {
            "The activation page could not be opened. Open the displayed address in your browser."
                .to_string()
        })
    })
    .await
    .map_err(|_| "The activation page could not be opened. Try again.".to_string())?
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn activation_pages_keep_only_the_expected_https_route_and_public_code() {
        for (value, expected) in [
            (
                "https://MEDIA.example:443/activate?code=ABCDEF12",
                "https://media.example/activate?code=ABCDEF12",
            ),
            (
                "https://192.0.2.1:8443/activate?code=00000000",
                "https://192.0.2.1:8443/activate?code=00000000",
            ),
            (
                "https://[2001:db8::1]/activate?code=1234ABCD",
                "https://[2001:db8::1]/activate?code=1234ABCD",
            ),
        ] {
            assert_eq!(activation_url(value).unwrap(), expected);
        }
    }

    #[test]
    fn loopback_activation_pages_are_only_available_in_development() {
        for host in ["localhost", "127.0.0.1", "[::1]"] {
            let value = format!("http://{host}:43990/activate?code=ABCDEF12");
            let result = activation_url(&value);
            if cfg!(debug_assertions) {
                assert_eq!(result.unwrap(), value);
            } else {
                assert!(result.is_err());
            }
        }
    }

    #[test]
    fn commands_paths_credentials_and_other_query_values_are_rejected() {
        for value in [
            "",
            "file:///C:/Windows/notepad.exe",
            "javascript:alert(1)",
            "http://media.example/activate?code=ABCDEF12",
            "https://user:secret@media.example/activate?code=ABCDEF12",
            "https://media.example/activate?code=ABCDEF12#fragment",
            "https://media.example/activate?code=ABCDEF12#",
            "https://media.example/activate/other?code=ABCDEF12",
            "https://media.example/activate",
            "https://media.example/activate?code=abcdef12",
            "https://media.example/activate?code=ABCDEF1",
            "https://media.example/activate?code=ABCDEF123",
            "https://media.example/activate?code=ABCDEF12&token=secret",
            "https://media.example/activate?code=ABCDEF12&code=12345678",
            "https://media.example/activate?token=ABCDEF12",
            "https://media.example/activate?code=ABCDEF12&",
            "https://media.example/activate?code=ABCDEF12\n",
            " https://media.example/activate?code=ABCDEF12",
        ] {
            assert!(activation_url(value).is_err(), "{value}");
        }
        assert!(activation_url(&"a".repeat(2049)).is_err());
    }
}
