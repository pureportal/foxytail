use super::{LocalSubtitle, RemoteSubtitle, relative, transfer::Failure};
use reqwest::{Client, StatusCode};
use std::path::Path;
use url::Url;

const LIMIT: usize = 8 * 1024 * 1024;

pub(super) fn to_webvtt(text: &str) -> String {
    let text = text.trim_start_matches('\u{feff}').replace("\r\n", "\n");
    let cues: Vec<String> = text
        .lines()
        .map(|line| {
            if line.contains("-->") {
                line.replace(',', ".")
            } else {
                line.to_owned()
            }
        })
        .collect();
    format!("WEBVTT\n\n{}\n", cues.join("\n").trim())
}

pub(super) async fn fetch(
    client: &Client,
    subtitle: &RemoteSubtitle,
    url: &Url,
    folder: &Path,
) -> Result<Option<LocalSubtitle>, Failure> {
    if !matches!(subtitle.codec.as_str(), "subrip" | "webvtt") {
        return Ok(None);
    }
    let id = uuid::Uuid::parse_str(&subtitle.id).map_err(|_| Failure::Transfer)?;
    let response = client.get(url.clone()).send().await?;
    if response.status() != StatusCode::OK {
        return Ok(None);
    }
    let bytes = response.bytes().await?;
    if bytes.len() > LIMIT {
        return Ok(None);
    }
    let text = String::from_utf8_lossy(&bytes);
    let text = if subtitle.codec == "subrip" {
        to_webvtt(&text)
    } else {
        text.trim_start_matches('\u{feff}').to_owned()
    };
    let directory = folder.join("subtitles");
    tokio::fs::create_dir_all(&directory).await?;
    let path = directory.join(format!("{id}.vtt"));
    tokio::fs::write(&path, text).await?;
    Ok(Some(LocalSubtitle {
        path: relative(folder, &path),
        label: subtitle
            .title
            .clone()
            .or_else(|| subtitle.language.clone())
            .unwrap_or_else(|| "Subtitles".into()),
        language: subtitle.language.clone(),
        forced: subtitle.forced,
    }))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn subrip_cues_become_webvtt() {
        assert_eq!(
            to_webvtt("\u{feff}1\r\n00:00:01,500 --> 00:00:02,250\r\nHello, there\r\n"),
            "WEBVTT\n\n1\n00:00:01.500 --> 00:00:02.250\nHello, there\n"
        );
    }
}
