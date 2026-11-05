use axum::{
    Router,
    body::Body,
    extract::{Path, State},
    http::{HeaderMap, StatusCode, header},
    response::{IntoResponse, Response},
    routing::get,
};
use std::{
    process::{Child, Command, Stdio},
    sync::{Mutex, OnceLock},
};
use url::Url;

mod ipc;

static PROCESS: OnceLock<Mutex<Option<Child>>> = OnceLock::new();
pub fn is_running() -> Result<bool, String> {
    let mut process = PROCESS
        .get_or_init(|| Mutex::new(None))
        .lock()
        .map_err(|_| "Player unavailable")?;
    match process.as_mut() {
        Some(child) => Ok(child
            .try_wait()
            .map_err(|_| "Player state unavailable")?
            .is_none()),
        None => Ok(false),
    }
}
pub fn stop_process() -> Result<(), String> {
    let mut process = PROCESS
        .get_or_init(|| Mutex::new(None))
        .lock()
        .map_err(|_| "Player unavailable")?;
    if let Some(child) = process.as_mut() {
        if child
            .try_wait()
            .map_err(|_| "Player state unavailable")?
            .is_none()
        {
            child.kill().map_err(|_| "Native player could not stop")?;
        }
        child.wait().map_err(|_| "Native player could not stop")?;
    }
    *process = None;
    Ok(())
}
#[derive(Default)]
pub struct Player {
    operation: tokio::sync::Mutex<()>,
    pipe: tokio::sync::Mutex<Option<(uuid::Uuid, String)>>,
    relay: tokio::sync::Mutex<Option<tokio::task::JoinHandle<()>>>,
}
#[derive(Clone)]
struct Relay {
    client: reqwest::Client,
    origin: Url,
    source: Url,
}
#[derive(serde::Serialize)]
pub struct Snapshot {
    pub position: Option<f64>,
    pub duration: Option<f64>,
    pub paused: bool,
    pub hardware_decoder: Option<String>,
    pub ended: bool,
}
fn manifest_asset(source: &Url, uri: &str) -> Result<String, ()> {
    let target = source.join(uri).map_err(|_| ())?;
    let source_directory = source.path().rsplit_once('/').ok_or(())?.0;
    let (directory, name) = target.path().rsplit_once('/').ok_or(())?;
    if target.origin() != source.origin()
        || directory != source_directory
        || name.is_empty()
        || name.len() > 80
        || name.starts_with('.')
        || !name
            .bytes()
            .all(|c| c.is_ascii_alphanumeric() || matches!(c, b'.' | b'_' | b'-'))
    {
        return Err(());
    }
    Ok(name.to_owned())
}
fn rewrite_manifest(source: &Url, text: &str) -> Result<String, ()> {
    text.lines()
        .map(|line| {
            if let Some((start, rest)) = line.split_once("URI=\"") {
                let (uri, end) = rest.split_once('"').ok_or(())?;
                Ok(format!(
                    "{start}URI=\"{}\"{end}",
                    manifest_asset(source, uri)?
                ))
            } else if line.starts_with('#') || line.is_empty() {
                Ok(line.to_owned())
            } else {
                manifest_asset(source, line)
            }
        })
        .collect::<Result<Vec<_>, _>>()
        .map(|lines| lines.join("\n"))
}
async fn media(
    State(relay): State<Relay>,
    Path(asset): Path<String>,
    headers: HeaderMap,
) -> Response {
    let source = if asset == "original" || asset == "index.m3u8" {
        relay.source.clone()
    } else {
        if asset.starts_with('.')
            || !asset
                .bytes()
                .all(|c| c.is_ascii_alphanumeric() || matches!(c, b'.' | b'_' | b'-'))
        {
            return StatusCode::NOT_FOUND.into_response();
        }
        let mut source = match relay.source.join(&asset) {
            Ok(source) => source,
            Err(_) => return StatusCode::BAD_REQUEST.into_response(),
        };
        source.set_query(relay.source.query());
        source
    };
    if source.origin() != relay.origin.origin() {
        return StatusCode::FORBIDDEN.into_response();
    }
    let mut request = relay.client.get(source);
    for name in [header::RANGE, header::IF_RANGE] {
        if let Some(value) = headers.get(&name) {
            request = request.header(name, value);
        }
    }
    let mut response = match request.send().await {
        Ok(response) => response,
        Err(_) => return StatusCode::BAD_GATEWAY.into_response(),
    };
    if response.status().is_redirection() {
        return StatusCode::BAD_GATEWAY.into_response();
    }
    let status = response.status();
    let mut response_headers = HeaderMap::new();
    for name in [
        header::CONTENT_TYPE,
        header::CONTENT_LENGTH,
        header::CONTENT_RANGE,
        header::ACCEPT_RANGES,
        header::ETAG,
    ] {
        if let Some(value) = response.headers().get(&name) {
            response_headers.insert(name, value.clone());
        }
    }
    response_headers.insert(header::CACHE_CONTROL, "no-store".parse().unwrap());
    if asset.ends_with("m3u8") {
        let mut bytes = Vec::new();
        loop {
            match response.chunk().await {
                Ok(Some(chunk)) => {
                    if bytes.len() + chunk.len() > 1024 * 1024 {
                        return StatusCode::BAD_GATEWAY.into_response();
                    }
                    bytes.extend_from_slice(&chunk);
                }
                Ok(None) => break,
                Err(_) => return StatusCode::BAD_GATEWAY.into_response(),
            }
        }
        let text = match std::str::from_utf8(&bytes)
            .map_err(|_| ())
            .and_then(|text| rewrite_manifest(&relay.source, text))
        {
            Ok(text) => text,
            Err(_) => return StatusCode::BAD_GATEWAY.into_response(),
        };
        response_headers.remove(header::CONTENT_LENGTH);
        return (status, response_headers, text).into_response();
    }
    (
        status,
        response_headers,
        Body::from_stream(response.bytes_stream()),
    )
        .into_response()
}
impl Player {
    pub async fn snapshot(&self, session_id: uuid::Uuid) -> Result<Snapshot, String> {
        let _operation = self.operation.lock().await;
        let pipe = self.pipe.lock().await;
        let (active_session, pipe) = pipe.as_ref().ok_or("No active player")?;
        if *active_session != session_id {
            return Err("Playback session changed".into());
        }
        let connection = tokio::net::windows::named_pipe::ClientOptions::new()
            .open(pipe)
            .map_err(|_| "Native player unavailable")?;
        let commands: Vec<_> = [
            "time-pos",
            "duration",
            "pause",
            "hwdec-current",
            "eof-reached",
        ]
        .iter()
        .map(|property| ipc::Command {
            arguments: serde_json::json!(["get_property", property]),
            optional_property: !matches!(*property, "pause" | "eof-reached"),
        })
        .collect();
        let values = ipc::exchange(connection, &commands).await?;
        Ok(Snapshot {
            position: values[0].as_f64().filter(|v| v.is_finite() && *v >= 0.),
            duration: values[1].as_f64().filter(|v| v.is_finite() && *v > 0.),
            paused: values[2].as_bool().ok_or("Invalid player state")?,
            hardware_decoder: values[3]
                .as_str()
                .filter(|value| !value.is_empty() && *value != "no")
                .map(str::to_owned),
            ended: values[4]
                .as_bool()
                .ok_or("Invalid player completion state")?,
        })
    }
    pub async fn load(
        &self,
        origin: String,
        media_url: String,
        session_id: uuid::Uuid,
    ) -> Result<(), String> {
        let _operation = self.operation.lock().await;
        let origin = Url::parse(&origin).map_err(|_| "Invalid server origin")?;
        let source = Url::parse(&media_url).map_err(|_| "Invalid playback URL")?;
        let original = format!("/api/v1/playback/sessions/{session_id}/original");
        let manifest = format!("/api/v1/playback/sessions/{session_id}/hls/index.m3u8");
        if !crate::server_url::uses_allowed_transport(&origin)
            || source.origin() != origin.origin()
            || !origin.username().is_empty()
            || origin.password().is_some()
            || !source.username().is_empty()
            || source.password().is_some()
            || !matches!(source.path(), path if path == original || path == manifest)
            || source.query_pairs().find(|(k, _)| k == "ticket").is_none()
        {
            return Err("Playback URL rejected".into());
        }
        self.stop().await?;
        let executable = std::env::var("MEDIA_MPV_EXECUTABLE")
            .map_err(|_| "Configure an audited native mpv executable")?;
        let client = reqwest::Client::builder()
            .connect_timeout(std::time::Duration::from_secs(10))
            .read_timeout(std::time::Duration::from_secs(30))
            .redirect(reqwest::redirect::Policy::none())
            .build()
            .map_err(|_| "Playback network unavailable")?;
        let listener = tokio::net::TcpListener::bind("127.0.0.1:0")
            .await
            .map_err(|_| "Playback relay unavailable")?;
        let port = listener
            .local_addr()
            .map_err(|_| "Playback relay unavailable")?
            .port();
        let secret = uuid::Uuid::new_v4().simple().to_string();
        let asset = if source.path().ends_with("original") {
            "original"
        } else {
            "index.m3u8"
        };
        let local_url = format!("http://127.0.0.1:{port}/{secret}/{asset}");
        let app = Router::new()
            .route(&format!("/{secret}/{{asset}}"), get(media))
            .with_state(Relay {
                client,
                origin,
                source,
            });
        *self.relay.lock().await = Some(tokio::spawn(async move {
            let _ = axum::serve(listener, app).await;
        }));
        let pipe = format!("\\\\.\\pipe\\foxytail-{}", uuid::Uuid::new_v4());
        let child = Command::new(executable)
            .args([
                "--no-config",
                "--hwdec=d3d11va",
                "--vo=gpu-next",
                "--gpu-api=d3d11",
                "--hwdec-software-fallback=no",
                "--no-terminal",
                "--no-osc",
                "--keep-open=yes",
                "--sid=no",
                "--input-default-bindings=yes",
            ])
            .arg(format!("--input-ipc-server={pipe}"))
            .arg(local_url)
            .stdin(Stdio::null())
            .stdout(Stdio::null())
            .stderr(Stdio::null())
            .spawn();
        let child = match child {
            Ok(child) => child,
            Err(_) => {
                if let Some(relay) = self.relay.lock().await.take() {
                    relay.abort();
                }
                return Err("Native player could not start".into());
            }
        };
        *PROCESS
            .get_or_init(|| Mutex::new(None))
            .lock()
            .map_err(|_| "Player unavailable")? = Some(child);
        *self.pipe.lock().await = Some((session_id, pipe));
        Ok(())
    }
    async fn stop(&self) -> Result<(), String> {
        stop_process()?;
        if let Some(relay) = self.relay.lock().await.take() {
            relay.abort();
        }
        *self.pipe.lock().await = None;
        Ok(())
    }
    pub async fn control(
        &self,
        session_id: uuid::Uuid,
        action: String,
        position: Option<f64>,
    ) -> Result<(), String> {
        let _operation = self.operation.lock().await;
        let pipe = self.pipe.lock().await;
        let matching = pipe
            .as_ref()
            .is_some_and(|(active, _)| *active == session_id);
        if !matching {
            return if action == "stop" {
                Ok(())
            } else {
                Err("Playback session changed".into())
            };
        }
        if action == "stop" {
            drop(pipe);
            return self.stop().await;
        }
        let command = match action.as_str() {
            "play" => serde_json::json!(["set_property", "pause", false]),
            "pause" => serde_json::json!(["set_property", "pause", true]),
            "seek" => {
                let position = position
                    .filter(|v| v.is_finite() && *v >= 0.)
                    .ok_or("Invalid position")?;
                serde_json::json!(["seek", position, "absolute"])
            }
            _ => return Err("Unknown player control".into()),
        };
        let connection = tokio::net::windows::named_pipe::ClientOptions::new()
            .open(&pipe.as_ref().ok_or("No active player")?.1)
            .map_err(|_| "Native player unavailable")?;
        ipc::exchange(
            connection,
            &[ipc::Command {
                arguments: command,
                optional_property: false,
            }],
        )
        .await?;
        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[tokio::test]
    async fn stale_controls_leave_the_current_player_running() {
        let player = Player::default();
        let current = uuid::Uuid::new_v4();
        let stale = uuid::Uuid::new_v4();
        *player.pipe.lock().await = Some((current, "unused".into()));
        player.control(stale, "stop".into(), None).await.unwrap();
        assert_eq!(player.pipe.lock().await.as_ref().unwrap().0, current);
        assert!(player.control(stale, "pause".into(), None).await.is_err());
        assert!(player.snapshot(stale).await.is_err());
    }

    #[test]
    fn manifests_cannot_escape_the_playback_session() {
        let source = Url::parse(
            "https://media.example/api/v1/playback/sessions/one/hls/index.m3u8?ticket=secret",
        )
        .unwrap();
        assert_eq!(rewrite_manifest(&source, "#EXTM3U\n#EXT-X-MAP:URI=\"init.mp4?ticket=secret\"\nsegment_000001.m4s?ticket=secret").unwrap(), "#EXTM3U\n#EXT-X-MAP:URI=\"init.mp4\"\nsegment_000001.m4s");
        for uri in [
            "../original",
            "../../two/hls/init.mp4",
            "https://evil.example/init.mp4",
            "file:///init.mp4",
            "%2e%2e/original",
            "//evil.example/init.mp4",
        ] {
            assert!(manifest_asset(&source, uri).is_err(), "{uri}");
        }
    }
}
