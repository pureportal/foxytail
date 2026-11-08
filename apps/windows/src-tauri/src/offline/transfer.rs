use super::{Download, Entry, Offline, entry_mut, relative, storage, subtitles, validated_url};
use reqwest::{Client, StatusCode, header};
use std::{
    path::{Path, PathBuf},
    time::{Duration, Instant},
};
use tauri::{AppHandle, Manager};
use tokio::io::AsyncWriteExt;
use url::Url;

const REPORT_INTERVAL: Duration = Duration::from_millis(500);
const PERSIST_INTERVAL: Duration = Duration::from_secs(5);
const SPACE_MARGIN: u64 = 256 * 1024 * 1024;
const MANIFEST_LIMIT: usize = 8 * 1024 * 1024;
const ATTEMPTS: u32 = 4;
const PREPARING_ATTEMPTS: u32 = 150;

pub(super) enum Failure {
    StorageFull,
    Network,
    SourceChanged,
    Transfer,
}

impl Failure {
    fn code(&self) -> &'static str {
        match self {
            Self::StorageFull => "storage_full",
            Self::Network => "network_unavailable",
            Self::SourceChanged => "source_changed",
            Self::Transfer => "transfer_failed",
        }
    }
}

impl From<std::io::Error> for Failure {
    fn from(error: std::io::Error) -> Self {
        if error.kind() == std::io::ErrorKind::StorageFull || error.raw_os_error() == Some(112) {
            Self::StorageFull
        } else {
            Self::Transfer
        }
    }
}

impl From<reqwest::Error> for Failure {
    fn from(_: reqwest::Error) -> Self {
        Self::Network
    }
}

struct Reporter<'a> {
    offline: &'a Offline,
    item: &'a str,
    received: u64,
    reported: Instant,
    persisted: Instant,
}

impl Reporter<'_> {
    async fn advance(&mut self, bytes: u64) {
        self.received += bytes;
        if self.reported.elapsed() < REPORT_INTERVAL {
            return;
        }
        self.reported = Instant::now();
        let persist = self.persisted.elapsed() >= PERSIST_INTERVAL;
        if persist {
            self.persisted = Instant::now();
        }
        let mut index = self.offline.index.lock().await;
        if let Some(entry) = entry_mut(&mut index, self.item) {
            entry.received = self.received;
        }
        if persist {
            let _ = self.offline.persist(&index).await;
        }
        drop(index);
        self.offline.announce();
    }
}

pub(super) fn spawn(
    app: AppHandle,
    item: String,
    download_id: String,
    download: Download,
) -> tokio::task::AbortHandle {
    tokio::spawn(async move {
        let offline = app.state::<Offline>();
        let outcome = run(&offline, &item, &download_id, &download).await;
        let _ = offline
            .modify(|index| {
                if let Some(entry) = entry_mut(index, &item) {
                    match outcome {
                        Ok(finished) => {
                            entry.state = "ready".into();
                            entry.error = None;
                            entry.preparation = None;
                            entry.received = finished.size;
                            entry.size = Some(finished.size);
                            entry.media = Some(finished.media);
                            entry.subtitles = finished.subtitles;
                            entry.artwork = finished.artwork;
                        }
                        Err(failure) => {
                            entry.state = "failed".into();
                            entry.error = Some(failure.code().into());
                        }
                    }
                }
            })
            .await;
        offline.transfers.lock().await.remove(&item);
    })
    .abort_handle()
}

struct Finished {
    size: u64,
    media: String,
    subtitles: Vec<super::LocalSubtitle>,
    artwork: Option<String>,
}

async fn run(
    offline: &Offline,
    item: &str,
    download_id: &str,
    download: &Download,
) -> Result<Finished, Failure> {
    let _slot = offline
        .slots
        .clone()
        .acquire_owned()
        .await
        .map_err(|_| Failure::Transfer)?;
    let received = {
        let mut index = offline.index.lock().await;
        let entry: &mut Entry = entry_mut(&mut index, item).ok_or(Failure::Transfer)?;
        entry.state = "downloading".into();
        entry.error = None;
        let received = entry.received;
        let _ = offline.persist(&index).await;
        received
    };
    offline.announce();
    let folder = offline.folder(item);
    tokio::fs::create_dir_all(&folder).await?;
    if let Some(size) = download.size
        && storage::available(&offline.root)
            .is_some_and(|free| free < size.saturating_sub(received) + SPACE_MARGIN)
    {
        return Err(Failure::StorageFull);
    }
    let client = Client::builder()
        .connect_timeout(Duration::from_secs(15))
        .read_timeout(Duration::from_secs(60))
        .redirect(reqwest::redirect::Policy::none())
        .build()
        .map_err(|_| Failure::Network)?;
    let artwork = match &download.artwork_url {
        Some(url) => small(
            &client,
            &validated_url(url, download_id).map_err(|_| Failure::Transfer)?,
        )
        .await
        .ok()
        .map(|bytes| (folder.join("artwork.jpg"), bytes)),
        None => None,
    };
    let artwork = match artwork {
        Some((path, bytes)) => {
            tokio::fs::write(&path, bytes).await?;
            Some(relative(&folder, &path))
        }
        None => None,
    };
    let mut local_subtitles = Vec::new();
    for subtitle in &download.subtitles {
        let url = validated_url(&subtitle.url, download_id).map_err(|_| Failure::Transfer)?;
        if let Some(local) = subtitles::fetch(&client, subtitle, &url, &folder).await? {
            local_subtitles.push(local);
        }
    }
    let mut reporter = Reporter {
        offline,
        item,
        received: 0,
        reported: Instant::now(),
        persisted: Instant::now(),
    };
    let media_url = validated_url(
        download.media_url.as_deref().ok_or(Failure::Transfer)?,
        download_id,
    )
    .map_err(|_| Failure::Transfer)?;
    let media = if download.delivery == "converted" {
        converted(&client, &media_url, &folder, download_id, &mut reporter).await?
    } else {
        original(&client, &media_url, &folder, download.size, &mut reporter).await?
    };
    Ok(Finished {
        size: reporter.received,
        media,
        subtitles: local_subtitles,
        artwork,
    })
}

async fn send(client: &Client, url: &Url, offset: u64) -> Result<reqwest::Response, Failure> {
    let mut last = Failure::Network;
    for attempt in 0..ATTEMPTS {
        if attempt > 0 {
            tokio::time::sleep(Duration::from_secs(2u64.pow(attempt))).await;
        }
        let mut request = client.get(url.clone());
        if offset > 0 {
            request = request.header(header::RANGE, format!("bytes={offset}-"));
        }
        match request.send().await {
            Ok(response) => return Ok(response),
            Err(error) => last = error.into(),
        }
    }
    Err(last)
}

async fn small(client: &Client, url: &Url) -> Result<Vec<u8>, Failure> {
    let response = send(client, url, 0).await?;
    if response.status() != StatusCode::OK {
        return Err(Failure::Transfer);
    }
    let bytes = response.bytes().await?;
    if bytes.len() > 16 * 1024 * 1024 {
        return Err(Failure::Transfer);
    }
    Ok(bytes.to_vec())
}

fn extension(response: &reqwest::Response) -> &'static str {
    let mime = response
        .headers()
        .get(header::CONTENT_TYPE)
        .and_then(|value| value.to_str().ok())
        .and_then(|value| value.split(';').next())
        .unwrap_or("")
        .trim()
        .to_ascii_lowercase();
    match mime.as_str() {
        "video/mp4" => "mp4",
        "video/x-matroska" => "mkv",
        "video/webm" => "webm",
        "video/quicktime" => "mov",
        "video/x-msvideo" => "avi",
        "video/mp2t" => "ts",
        "audio/mpeg" => "mp3",
        "audio/flac" | "audio/x-flac" => "flac",
        "audio/mp4" | "audio/m4a" | "audio/x-m4a" => "m4a",
        "audio/ogg" => "ogg",
        "audio/opus" => "opus",
        "audio/wav" | "audio/x-wav" => "wav",
        _ => "bin",
    }
}

fn status_failure(status: StatusCode) -> Failure {
    match status {
        StatusCode::NOT_FOUND | StatusCode::CONFLICT => Failure::SourceChanged,
        _ => Failure::Transfer,
    }
}

async fn stream_into(
    mut response: reqwest::Response,
    path: &Path,
    append: bool,
    reporter: &mut Reporter<'_>,
) -> Result<(), Failure> {
    let mut file = tokio::fs::OpenOptions::new()
        .create(true)
        .write(true)
        .append(append)
        .truncate(!append)
        .open(path)
        .await?;
    while let Some(chunk) = response.chunk().await? {
        file.write_all(&chunk).await?;
        reporter.advance(chunk.len() as u64).await;
    }
    file.flush().await?;
    file.sync_all().await?;
    Ok(())
}

async fn original(
    client: &Client,
    url: &Url,
    folder: &Path,
    size: Option<u64>,
    reporter: &mut Reporter<'_>,
) -> Result<String, Failure> {
    let part = folder.join("media.part");
    let offset = tokio::fs::metadata(&part)
        .await
        .map(|metadata| metadata.len())
        .unwrap_or(0);
    let offset = if size.is_some_and(|size| offset >= size) {
        0
    } else {
        offset
    };
    reporter.received = offset;
    let response = send(client, url, offset).await?;
    let append = match response.status() {
        StatusCode::PARTIAL_CONTENT => true,
        StatusCode::OK => {
            reporter.received = 0;
            false
        }
        status => return Err(status_failure(status)),
    };
    let target = folder.join(format!("media.{}", extension(&response)));
    stream_into(response, &part, append, reporter).await?;
    if size.is_some_and(|size| reporter.received != size) {
        return Err(Failure::Transfer);
    }
    tokio::fs::rename(&part, &target).await?;
    Ok(relative(folder, &target))
}

fn asset_name(reference: &str) -> Option<String> {
    let name = reference.split('?').next()?;
    (!name.is_empty()
        && name.len() <= 80
        && !name.starts_with('.')
        && name
            .bytes()
            .all(|byte| byte.is_ascii_alphanumeric() || matches!(byte, b'.' | b'_' | b'-')))
    .then(|| name.to_owned())
}

pub(super) struct Package {
    pub(super) manifest: String,
    pub(super) assets: Vec<(String, String)>,
}

pub(super) fn package(manifest: &str) -> Option<Package> {
    let mut assets = Vec::new();
    let mut lines = Vec::new();
    for line in manifest.lines() {
        if let Some(rest) = line.strip_prefix("#EXT-X-MAP:") {
            let (_, after) = rest.split_once("URI=\"")?;
            let (reference, _) = after.split_once('"')?;
            let name = asset_name(reference)?;
            lines.push(line.replace(reference, &name));
            assets.push((name, reference.to_owned()));
        } else if line.starts_with('#') || line.is_empty() {
            lines.push(line.to_owned());
        } else {
            let name = asset_name(line)?;
            lines.push(name.clone());
            assets.push((name, line.to_owned()));
        }
    }
    (manifest.contains("#EXT-X-ENDLIST") && !assets.is_empty()).then(|| Package {
        manifest: lines.join("\n"),
        assets,
    })
}

async fn converted(
    client: &Client,
    url: &Url,
    folder: &Path,
    download_id: &str,
    reporter: &mut Reporter<'_>,
) -> Result<String, Failure> {
    let response = send(client, url, 0).await?;
    if response.status() != StatusCode::OK {
        return Err(status_failure(response.status()));
    }
    let text = response.text().await?;
    if text.len() > MANIFEST_LIMIT {
        return Err(Failure::Transfer);
    }
    let package = package(&text).ok_or(Failure::Transfer)?;
    let directory = folder.join("hls");
    tokio::fs::create_dir_all(&directory).await?;
    for (name, reference) in &package.assets {
        let target: PathBuf = directory.join(name);
        if let Ok(metadata) = tokio::fs::metadata(&target).await {
            reporter.advance(metadata.len()).await;
            continue;
        }
        let source = url.join(reference).map_err(|_| Failure::Transfer)?;
        validated_url(source.as_str(), download_id).map_err(|_| Failure::Transfer)?;
        let part = directory.join(format!("{name}.part"));
        let mut waited = 0;
        let response = loop {
            let response = send(client, &source, 0).await?;
            if response.status() != StatusCode::SERVICE_UNAVAILABLE || waited >= PREPARING_ATTEMPTS
            {
                break response;
            }
            waited += 1;
            tokio::time::sleep(Duration::from_secs(2)).await;
        };
        if response.status() != StatusCode::OK {
            return Err(status_failure(response.status()));
        }
        stream_into(response, &part, false, reporter).await?;
        tokio::fs::rename(&part, &target).await?;
    }
    let manifest = directory.join("index.m3u8");
    tokio::fs::write(&manifest, &package.manifest).await?;
    Ok(relative(folder, &manifest))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn packages_keep_only_local_asset_names() {
        let local = package("#EXTM3U\n#EXT-X-MAP:URI=\"init.mp4?ticket=secret\"\n#EXTINF:4.0,\nsegment_000001.m4s?ticket=secret\n#EXT-X-ENDLIST").unwrap();
        assert_eq!(
            local.manifest,
            "#EXTM3U\n#EXT-X-MAP:URI=\"init.mp4\"\n#EXTINF:4.0,\nsegment_000001.m4s\n#EXT-X-ENDLIST"
        );
        assert_eq!(
            local.assets,
            vec![
                ("init.mp4".into(), "init.mp4?ticket=secret".into()),
                (
                    "segment_000001.m4s".into(),
                    "segment_000001.m4s?ticket=secret".into()
                )
            ]
        );
    }

    #[test]
    fn packages_reject_unfinished_or_escaping_manifests() {
        assert!(package("#EXTM3U\nsegment_000001.m4s?ticket=a").is_none());
        for reference in [
            "../original",
            "https://evil.example/a.m4s",
            ".hidden",
            "a/b.m4s",
        ] {
            assert!(
                package(&format!("#EXTM3U\n{reference}\n#EXT-X-ENDLIST")).is_none(),
                "{reference}"
            );
        }
    }

    #[test]
    fn offline_addresses_stay_on_their_download() {
        let download = "8b4bb1d6-7d8b-4cb0-9d1a-3b7a0d0d0c11";
        assert!(
            validated_url(
                &format!(
                    "https://media.example/api/v1/offline/downloads/{download}/media?ticket=a"
                ),
                download
            )
            .is_ok()
        );
        for url in [
            format!("http://media.example/api/v1/offline/downloads/{download}/media?ticket=a"),
            "https://media.example/api/v1/offline/downloads/other/media?ticket=a".to_string(),
            format!(
                "https://user@media.example/api/v1/offline/downloads/{download}/media?ticket=a"
            ),
            format!("https://media.example/api/v1/offline/downloads/{download}/media?ticket=a&x=1"),
            format!("https://media.example/api/v1/playback/sessions/{download}/original?ticket=a"),
        ] {
            assert!(validated_url(&url, download).is_err(), "{url}");
        }
    }
}
