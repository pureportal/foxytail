use serde::Serialize;
use std::time::Duration;
use tokio::{
    io::{AsyncReadExt, AsyncWriteExt},
    net::{TcpListener, TcpStream},
};

pub const CLIENT_ID: &str = "foxytail-windows";
const SIGN_IN_TIMEOUT: Duration = Duration::from_secs(600);
const REQUEST_LIMIT: usize = 8192;
const COMPLETED_PAGE: &str =
    "<!doctype html><meta charset=\"utf-8\"><title>Foxytail</title><p>Return to Foxytail.</p>";

#[derive(Serialize)]
pub struct BrowserCallback {
    redirect_uri: String,
    callback: String,
}

fn valid_parameter(value: &str) -> bool {
    (16..=128).contains(&value.len())
        && value
            .bytes()
            .all(|character| character.is_ascii_alphanumeric() || matches!(character, b'-' | b'_'))
}

fn authorization_url(
    origin: &str,
    redirect_uri: &str,
    code_challenge: &str,
    state: &str,
) -> Result<url::Url, String> {
    let invalid = || "Invalid server address".to_string();
    let origin = url::Url::parse(origin).map_err(|_| invalid())?;
    if !crate::server_url::uses_allowed_transport(&origin)
        || origin.host_str().is_none()
        || !origin.username().is_empty()
        || origin.password().is_some()
        || origin.path() != "/"
        || origin.query().is_some()
        || origin.fragment().is_some()
    {
        return Err(invalid());
    }
    if !valid_parameter(code_challenge) || !valid_parameter(state) {
        return Err("Invalid sign-in request".into());
    }
    let mut url = origin.join("/authorize").map_err(|_| invalid())?;
    url.query_pairs_mut()
        .append_pair("response_type", "code")
        .append_pair("client_id", CLIENT_ID)
        .append_pair("redirect_uri", redirect_uri)
        .append_pair("code_challenge", code_challenge)
        .append_pair("code_challenge_method", "S256")
        .append_pair("state", state);
    Ok(url)
}

fn callback_target(request: &str) -> Option<&str> {
    let line = request.lines().next()?;
    let mut parts = line.split(' ');
    let (Some("GET"), Some(target), Some(version)) = (parts.next(), parts.next(), parts.next())
    else {
        return None;
    };
    (version.starts_with("HTTP/1.") && target.starts_with("/callback?")).then_some(target)
}

async fn read_request(stream: &mut TcpStream) -> Option<String> {
    let mut buffer = Vec::with_capacity(1024);
    let mut chunk = [0u8; 1024];
    while !buffer.windows(4).any(|window| window == b"\r\n\r\n") {
        let read = stream.read(&mut chunk).await.ok()?;
        if read == 0 || buffer.len() + read > REQUEST_LIMIT {
            return None;
        }
        buffer.extend_from_slice(&chunk[..read]);
    }
    String::from_utf8(buffer).ok()
}

async fn respond(stream: &mut TcpStream, status: &str, body: &str) {
    let response = format!(
        "HTTP/1.1 {status}\r\nContent-Type: text/html; charset=utf-8\r\nContent-Length: {}\r\nCache-Control: no-store\r\nReferrer-Policy: no-referrer\r\nConnection: close\r\n\r\n{body}",
        body.len()
    );
    let _ = stream.write_all(response.as_bytes()).await;
    let _ = stream.shutdown().await;
}

async fn await_callback(listener: TcpListener, redirect_uri: &str) -> Result<String, String> {
    loop {
        let (mut stream, _) = listener
            .accept()
            .await
            .map_err(|_| "Sign-in could not be completed. Try again.".to_string())?;
        let request = tokio::time::timeout(Duration::from_secs(10), read_request(&mut stream))
            .await
            .ok()
            .flatten();
        match request.as_deref().and_then(callback_target) {
            Some(target) => {
                let query = target.trim_start_matches("/callback");
                let callback = format!("{redirect_uri}{query}");
                respond(&mut stream, "200 OK", COMPLETED_PAGE).await;
                return Ok(callback);
            }
            None => respond(&mut stream, "404 Not Found", "").await,
        }
    }
}

#[tauri::command]
pub async fn authorize_in_browser(
    app: tauri::AppHandle,
    origin: String,
    code_challenge: String,
    state: String,
) -> Result<BrowserCallback, String> {
    use tauri_plugin_opener::OpenerExt;
    let listener = TcpListener::bind(("127.0.0.1", 0))
        .await
        .map_err(|_| "Sign-in could not be started. Try again.".to_string())?;
    let port = listener
        .local_addr()
        .map_err(|_| "Sign-in could not be started. Try again.".to_string())?
        .port();
    let redirect_uri = format!("http://127.0.0.1:{port}/callback");
    let url = authorization_url(&origin, &redirect_uri, &code_challenge, &state)?;
    app.opener()
        .open_url(url.as_str(), None::<&str>)
        .map_err(|_| "The browser could not be opened. Try again.".to_string())?;
    let callback = tokio::time::timeout(SIGN_IN_TIMEOUT, await_callback(listener, &redirect_uri))
        .await
        .map_err(|_| "Sign-in timed out. Try again.".to_string())??;
    Ok(BrowserCallback {
        redirect_uri,
        callback,
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    const CHALLENGE: &str = "E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM";
    const STATE: &str = "af0ifjsldkj-abcdefgh";

    #[test]
    fn authorization_urls_carry_the_loopback_redirect_and_pkce_challenge() {
        let url = authorization_url(
            "https://media.example",
            "http://127.0.0.1:50123/callback",
            CHALLENGE,
            STATE,
        )
        .unwrap();
        assert_eq!(url.path(), "/authorize");
        let query: Vec<(String, String)> = url.query_pairs().into_owned().collect();
        assert!(query.contains(&("client_id".into(), CLIENT_ID.into())));
        assert!(query.contains(&(
            "redirect_uri".into(),
            "http://127.0.0.1:50123/callback".into()
        )));
        assert!(query.contains(&("code_challenge".into(), CHALLENGE.into())));
        assert!(query.contains(&("code_challenge_method".into(), "S256".into())));
        assert!(query.contains(&("state".into(), STATE.into())));
    }

    #[test]
    fn unsafe_origins_and_parameters_are_rejected() {
        let redirect = "http://127.0.0.1:50123/callback";
        for origin in [
            "http://media.example",
            "https://user:secret@media.example",
            "https://media.example/path",
            "https://media.example/?next=1",
            "file:///C:/Windows",
        ] {
            assert!(
                authorization_url(origin, redirect, CHALLENGE, STATE).is_err(),
                "{origin}"
            );
        }
        for value in ["short", "has space in it here", "semicolon;injected-value"] {
            assert!(authorization_url("https://media.example", redirect, value, STATE).is_err());
            assert!(
                authorization_url("https://media.example", redirect, CHALLENGE, value).is_err()
            );
        }
    }

    #[test]
    fn only_callback_requests_are_accepted() {
        assert_eq!(
            callback_target("GET /callback?code=a&state=b HTTP/1.1\r\nHost: x\r\n\r\n"),
            Some("/callback?code=a&state=b")
        );
        for request in [
            "GET /favicon.ico HTTP/1.1\r\n\r\n",
            "POST /callback?code=a HTTP/1.1\r\n\r\n",
            "GET /callback HTTP/1.1\r\n\r\n",
            "GET /callbackx?code=a HTTP/1.1\r\n\r\n",
            "",
        ] {
            assert_eq!(callback_target(request), None, "{request}");
        }
    }
}
