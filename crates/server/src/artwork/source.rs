use crate::{jobs, media::file_revision, security};
use anyhow::{Context, Result, ensure};
use serde_json::Value;
use std::{
    collections::HashMap,
    path::{Path, PathBuf},
};

pub(super) const INPUT_LIMIT: u64 = 16 * 1024 * 1024;

pub(crate) struct Media<'a> {
    pub path: &'a Path,
    pub probe: &'a Value,
    pub revision: &'a str,
}

pub(super) enum Input {
    Image,
    Embedded { path: PathBuf, stream: u64 },
    Book { format: &'static str },
}

pub(super) struct Source {
    pub key: String,
    pub revision: String,
    pub input: Input,
    pub path: PathBuf,
    pub snapshot: file_revision::Snapshot,
}

pub(crate) fn supported(path: &Path) -> bool {
    path.extension()
        .and_then(|value| value.to_str())
        .is_some_and(|value| matches!(value.to_ascii_lowercase().as_str(), "jpg" | "jpeg" | "png"))
}

pub(crate) struct Images {
    files: HashMap<(PathBuf, String), PathBuf>,
    directories: HashMap<String, PathBuf>,
    portraits: HashMap<String, Vec<PathBuf>>,
}

impl Images {
    pub(crate) fn new(mut paths: Vec<PathBuf>) -> Self {
        paths.sort();
        let mut images = HashMap::new();
        for path in paths {
            if let (Some(parent), Some(name)) = (
                path.parent(),
                path.file_name().and_then(|name| name.to_str()),
            ) {
                images
                    .entry((parent.to_owned(), name.to_lowercase()))
                    .or_insert(path);
            }
        }
        let directories = images
            .keys()
            .map(|(directory, _)| {
                (
                    security::digest(&directory.to_string_lossy()),
                    directory.clone(),
                )
            })
            .collect();
        let mut catalog = Self {
            files: images,
            directories,
            portraits: HashMap::new(),
        };
        for directory in catalog.directories.values() {
            if let Some(name) = directory.file_name().and_then(|value| value.to_str())
                && let Some(path) = catalog.named(directory, &["artist"])
            {
                catalog
                    .portraits
                    .entry(crate::music::metadata::normalized(name))
                    .or_default()
                    .push(path);
            }
        }
        for portraits in catalog.portraits.values_mut() {
            portraits.sort();
        }
        catalog
    }

    fn sidecar(&self, media: &Path) -> Option<&PathBuf> {
        let parent = media.parent()?;
        let stem = media.file_stem()?.to_str()?.to_lowercase();
        for name in [
            format!("{stem}-poster"),
            stem,
            "poster".into(),
            "cover".into(),
            "folder".into(),
        ] {
            for extension in ["jpg", "jpeg", "png"] {
                if let Some(path) = self
                    .files
                    .get(&(parent.to_owned(), format!("{name}.{extension}")))
                {
                    return Some(path);
                }
            }
        }
        None
    }

    pub(super) fn named(&self, directory: &Path, names: &[&str]) -> Option<PathBuf> {
        for name in names {
            for extension in ["jpg", "jpeg", "png"] {
                if let Some(path) = self
                    .files
                    .get(&(directory.to_owned(), format!("{name}.{extension}")))
                {
                    return Some(path.clone());
                }
            }
        }
        None
    }

    pub(super) fn series_poster(&self, anchor: &str) -> Option<PathBuf> {
        self.directories
            .get(anchor)
            .and_then(|directory| self.named(directory, &["poster", "tvshow", "folder", "cover"]))
    }

    pub(super) fn artist_portraits(&self, name: &str) -> Vec<PathBuf> {
        self.portraits
            .get(&crate::music::metadata::normalized(name))
            .cloned()
            .unwrap_or_default()
    }

    pub(super) async fn discover(&self, root: &Path, media: Media<'_>) -> Result<Option<Source>> {
        if let Some(path) = self.sidecar(media.path) {
            return image(root, path).await.map(Some);
        }
        if media.probe["book"].is_object() {
            return book(media).await;
        }
        let Some(stream) = media.probe["streams"].as_array().and_then(|streams| {
            streams
                .iter()
                .filter(|stream| {
                    stream["disposition"]["attached_pic"].as_u64() == Some(1)
                        && matches!(stream["codec_name"].as_str(), Some("mjpeg" | "png"))
                })
                .min_by_key(|stream| {
                    (
                        stream["tags"]["comment"]
                            .as_str()
                            .map(|value| value.to_ascii_lowercase())
                            .as_deref()
                            != Some("cover (front)"),
                        stream["index"].as_u64(),
                    )
                })
        }) else {
            return Ok(None);
        };
        dimensions(
            stream["width"]
                .as_u64()
                .context("Artwork width unavailable")?,
            stream["height"]
                .as_u64()
                .context("Artwork height unavailable")?,
        )?;
        let index = stream["index"]
            .as_u64()
            .context("Artwork stream unavailable")?;
        let snapshot = file_revision::capture(media.path).await?;
        ensure!(snapshot.revision == media.revision, "Artwork media changed");
        Ok(Some(Source {
            key: security::digest(&format!("embedded:{}:{index}", media.path.display())),
            revision: snapshot.revision.clone(),
            input: Input::Embedded {
                path: media.path.to_owned(),
                stream: index,
            },
            path: media.path.to_owned(),
            snapshot,
        }))
    }
}

async fn book(media: Media<'_>) -> Result<Option<Source>> {
    let Some(format) =
        crate::books::format(media.path).filter(|_| media.probe["book"]["cover"] == true)
    else {
        return Ok(None);
    };
    let snapshot = file_revision::capture(media.path).await?;
    ensure!(snapshot.revision == media.revision, "Artwork media changed");
    Ok(Some(Source {
        key: security::digest(&format!("book:{}", media.path.display())),
        revision: snapshot.revision.clone(),
        input: Input::Book { format },
        path: media.path.to_owned(),
        snapshot,
    }))
}

pub(super) async fn image(root: &Path, path: &Path) -> Result<Source> {
    let path = jobs::safe_path(root, path).await?;
    let snapshot = file_revision::capture(&path).await?;
    ensure!(
        snapshot.size > 0 && snapshot.size as u64 <= INPUT_LIMIT,
        "Artwork source too large"
    );
    Ok(Source {
        key: security::digest(&format!("image:{}", path.display())),
        revision: snapshot.revision.clone(),
        input: Input::Image,
        path,
        snapshot,
    })
}

pub(super) fn dimensions(width: u64, height: u64) -> Result<()> {
    ensure!(
        width > 0 && height > 0 && width <= 8192 && height <= 8192 && width * height <= 16_777_216,
        "Artwork dimensions exceed limits"
    );
    Ok(())
}

pub(super) fn image_header(bytes: &[u8]) -> Result<(&'static str, u64, u64)> {
    if bytes.len() >= 33
        && bytes.starts_with(b"\x89PNG\r\n\x1a\n")
        && &bytes[8..16] == b"\0\0\0\rIHDR"
    {
        return Ok((
            "png",
            u32::from_be_bytes(bytes[16..20].try_into()?) as u64,
            u32::from_be_bytes(bytes[20..24].try_into()?) as u64,
        ));
    }
    if bytes.len() >= 30 && bytes.starts_with(b"RIFF") && &bytes[8..12] == b"WEBP" {
        let (width, height) = match &bytes[12..16] {
            b"VP8 " => (
                u64::from(u16::from_le_bytes([bytes[26], bytes[27]]) & 0x3fff),
                u64::from(u16::from_le_bytes([bytes[28], bytes[29]]) & 0x3fff),
            ),
            b"VP8L" => {
                let bits = u32::from_le_bytes(bytes[21..25].try_into()?);
                (
                    u64::from(bits & 0x3fff) + 1,
                    u64::from((bits >> 14) & 0x3fff) + 1,
                )
            }
            b"VP8X" => {
                ensure!(bytes[20] & 0x02 == 0, "Animated artwork unsupported");
                (
                    u64::from(u32::from_le_bytes([bytes[24], bytes[25], bytes[26], 0])) + 1,
                    u64::from(u32::from_le_bytes([bytes[27], bytes[28], bytes[29], 0])) + 1,
                )
            }
            _ => anyhow::bail!("Unsupported artwork image"),
        };
        return Ok(("webp", width, height));
    }
    ensure!(
        bytes.starts_with(&[0xff, 0xd8]),
        "Unsupported artwork image"
    );
    let mut offset = 2;
    while offset + 4 <= bytes.len() {
        ensure!(bytes[offset] == 0xff, "Invalid artwork image");
        while bytes.get(offset) == Some(&0xff) {
            offset += 1;
        }
        let marker = *bytes.get(offset).context("Invalid artwork marker")?;
        offset += 1;
        ensure!(
            !matches!(marker, 0 | 0xd8 | 0xd9 | 0xda),
            "Artwork dimensions unavailable"
        );
        let length = bytes
            .get(offset..offset + 2)
            .context("Invalid artwork segment")?;
        let length = u16::from_be_bytes(length.try_into()?) as usize;
        ensure!(
            length >= 2 && offset + length <= bytes.len(),
            "Invalid artwork segment"
        );
        if matches!(marker, 0xc0..=0xc3 | 0xc5..=0xc7 | 0xc9..=0xcb | 0xcd..=0xcf) {
            ensure!(length >= 8, "Invalid artwork dimensions");
            let height = u16::from_be_bytes(bytes[offset + 3..offset + 5].try_into()?);
            let width = u16::from_be_bytes(bytes[offset + 5..offset + 7].try_into()?);
            return Ok(("mjpeg", width as u64, height as u64));
        }
        offset += length;
    }
    anyhow::bail!("Artwork dimensions unavailable")
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn selected_artwork_is_specific_then_shared_and_deterministic() {
        let images = Images::new(
            [
                "media/cover.png",
                "media/POSTER.JPG",
                "media/Film.png",
                "media/film-poster.jpeg",
            ]
            .map(PathBuf::from)
            .into(),
        );
        assert_eq!(
            images.sidecar(Path::new("media/Film.mkv")),
            Some(&PathBuf::from("media/film-poster.jpeg"))
        );
        assert_eq!(
            images.sidecar(Path::new("media/Other.flac")),
            Some(&PathBuf::from("media/POSTER.JPG"))
        );
        assert_eq!(images.sidecar(Path::new("other/Film.mkv")), None);
    }

    #[test]
    fn image_headers_and_pixel_limits_reject_unbounded_or_active_content() {
        for bytes in [
            b"<svg></svg>".as_slice(),
            &[0xff, 0xd8, 0xff, 0xc0, 0, 1],
            &[0xff, 0xd8, 0xff, 0xda, 0, 8],
        ] {
            assert!(image_header(bytes).is_err());
        }
        let mut lossless = b"RIFF\0\0\0\0WEBPVP8L\0\0\0\0\x2f".to_vec();
        lossless.extend_from_slice(&(511u32 | (767 << 14)).to_le_bytes());
        lossless.extend_from_slice(&[0; 8]);
        assert_eq!(image_header(&lossless).unwrap(), ("webp", 512, 768));
        assert!(dimensions(0, 1).is_err());
        assert!(dimensions(8192, 8192).is_err());
        assert!(dimensions(512, 768).is_ok());
    }

    #[test]
    fn series_and_artist_artwork_require_their_own_directory_assets() {
        let images = Images::new(
            [
                "media/Show/poster.jpg",
                "media/Show/Season 01/Episode-poster.jpg",
                "media/East Wind/artist.png",
                "media/East Wind/Album/cover.jpg",
            ]
            .map(PathBuf::from)
            .into(),
        );
        assert_eq!(
            images.series_poster(&security::digest(
                &Path::new("media/Show").to_string_lossy()
            )),
            Some(PathBuf::from("media/Show/poster.jpg"))
        );
        assert_eq!(
            images.series_poster(&security::digest(
                &Path::new("media/Show/Season 01").to_string_lossy()
            )),
            None
        );
        assert_eq!(
            images.artist_portraits(" EAST   WIND "),
            vec![PathBuf::from("media/East Wind/artist.png")]
        );
        assert!(images.artist_portraits("Album").is_empty());
    }

    #[tokio::test]
    async fn embedded_artwork_rejects_a_probe_from_an_older_file_revision() {
        let directory = tempfile::tempdir().unwrap();
        let path = directory.path().join("track.mp3");
        tokio::fs::write(&path, b"before").await.unwrap();
        let snapshot = file_revision::capture(&path).await.unwrap();
        tokio::fs::write(&path, b"replaced media").await.unwrap();
        let probe = serde_json::json!({"streams":[{"index":1,"codec_name":"mjpeg","width":512,"height":768,"disposition":{"attached_pic":1}}]});
        assert!(
            Images::new(Vec::new())
                .discover(
                    directory.path(),
                    Media {
                        path: &path,
                        probe: &probe,
                        revision: &snapshot.revision
                    }
                )
                .await
                .is_err()
        );
    }
}
