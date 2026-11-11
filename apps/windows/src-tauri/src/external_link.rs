use tauri::webview::NewWindowResponse;
use tauri_plugin_opener::OpenerExt;

fn opens_externally(url: &url::Url) -> bool {
    url.scheme() == "https" && url.username().is_empty() && url.password().is_none()
}

pub fn open<R: tauri::Runtime>(app: &tauri::AppHandle<R>, url: url::Url) -> NewWindowResponse<R> {
    if opens_externally(&url) {
        let app = app.clone();
        tauri::async_runtime::spawn_blocking(move || {
            if let Err(error) = app.opener().open_url(url.as_str(), None::<&str>) {
                eprintln!("{error}");
            }
        });
    }
    NewWindowResponse::Deny
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_plain_https_pages_leave_the_app() {
        for (value, expected) in [
            ("https://github.com/login/device", true),
            ("https://platform.openai.com/api-keys", true),
            ("http://example.com/", false),
            ("https://user:secret@example.com/", false),
            ("file:///C:/Windows/System32/cmd.exe", false),
            ("about:blank", false),
            ("javascript:alert(1)", false),
        ] {
            assert_eq!(
                opens_externally(&url::Url::parse(value).unwrap()),
                expected,
                "{value}"
            );
        }
    }
}
