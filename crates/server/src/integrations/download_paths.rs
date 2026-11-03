use super::Integration;
use crate::AppState;
use anyhow::{Result, ensure};
use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::path::{Path, PathBuf};
use uuid::Uuid;

#[derive(Deserialize, Serialize)]
#[serde(deny_unknown_fields)]
pub(crate) struct DownloadPath {
    pub remote_root: String,
    pub local_root: String,
}

fn portable(path: &str) -> String {
    let windows = path.starts_with("\\\\") || path.get(..2).is_some_and(is_drive);
    let path = if windows {
        path.replace('\\', "/")
    } else {
        path.to_owned()
    };
    path.trim_end_matches('/').to_owned()
}

fn is_drive(segment: &str) -> bool {
    let bytes = segment.as_bytes();
    bytes.len() == 2 && bytes[0].is_ascii_alphabetic() && bytes[1] == b':'
}

fn segments(path: &str) -> Result<Vec<String>> {
    ensure!(
        path.len() <= 4096 && !path.chars().any(char::is_control),
        "Invalid download path"
    );
    let path = portable(path);
    let (prefix, rest) = match path.split_once('/') {
        Some((first, rest)) if first.is_empty() || is_drive(first) => (first, rest),
        _ => anyhow::bail!("Invalid download path"),
    };
    let rest = rest.strip_prefix('/').unwrap_or(rest);
    let segments = rest.split('/').map(str::to_owned).collect::<Vec<_>>();
    ensure!(
        segments
            .iter()
            .all(|s| !s.is_empty() && s != "." && s != ".." && !s.contains([':', '\\'])),
        "Invalid download path"
    );
    let mut parts = Vec::with_capacity(segments.len() + 1);
    if !prefix.is_empty() {
        parts.push(prefix.to_ascii_uppercase());
    }
    parts.extend(segments);
    Ok(parts)
}

fn same_segment(left: &str, right: &str) -> bool {
    if cfg!(windows) {
        left.eq_ignore_ascii_case(right)
    } else {
        left == right
    }
}

impl DownloadPath {
    pub async fn detect(state: &AppState, integration: &Integration) -> Result<Self> {
        let response = super::sab(
            state,
            integration,
            vec![
                ("mode", "get_config".to_owned()),
                ("section", "misc".to_owned()),
                ("keyword", "complete_dir".to_owned()),
            ],
        )
        .await?;
        let folder = response["config"]["misc"]["complete_dir"]
            .as_str()
            .ok_or_else(|| anyhow::anyhow!("SABnzbd completed folder unavailable"))?;
        segments(folder)?;
        Ok(Self {
            remote_root: portable(folder),
            local_root: folder.to_owned(),
        })
    }

    pub async fn normalize(state: &AppState, options: &mut Value) -> Result<Option<PathBuf>> {
        let Some(value) = options.get("download_path") else {
            return Ok(None);
        };
        let mut mapping: Self = serde_json::from_value(value.clone())?;
        mapping.remote_root = portable(&mapping.remote_root);
        segments(&mapping.remote_root)?;
        let root =
            crate::catalog::roots::resolve_download(&state.config, Path::new(&mapping.local_root))
                .await?;
        ensure!(root.is_dir(), "Download directory required");
        mapping.local_root = root.to_string_lossy().into_owned();
        options["download_path"] = serde_json::to_value(mapping)?;
        Ok(Some(root))
    }

    pub fn source(&self, storage: &str, acquisition: Uuid) -> Result<PathBuf> {
        let remote = segments(&self.remote_root)?;
        let parts = segments(storage)?;
        let expected = format!("foxytail-{acquisition}");
        let retry_prefix = format!("{expected}.");
        let tracked_folder = |folder: &str| {
            folder == expected
                || folder.strip_prefix(&retry_prefix).is_some_and(|suffix| {
                    !suffix.is_empty() && suffix.bytes().all(|b| b.is_ascii_digit())
                })
        };
        let folder = parts.last().unwrap().as_str();
        ensure!(
            tracked_folder(folder)
                || (crate::media::supported_file(Path::new(folder))
                    && parts.len() > 1
                    && tracked_folder(&parts[parts.len() - 2])),
            "Download identity mismatch"
        );
        ensure!(
            parts.len() > remote.len()
                && remote
                    .iter()
                    .zip(&parts)
                    .all(|(left, right)| same_segment(left, right)),
            "Download outside mapped root"
        );
        let mut source = PathBuf::from(&self.local_root);
        for part in &parts[remote.len()..] {
            source.push(part);
        }
        Ok(source)
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn maps_windows_download_folders_reported_by_sabnzbd() {
        let id = Uuid::new_v4();
        let mapping = DownloadPath {
            remote_root: r"D:\SABnzbd\Complete".into(),
            local_root: "data/incoming".into(),
        };
        let folder = format!(r"D:\SABnzbd\Complete\foxytail-{id}");
        assert_eq!(
            mapping.source(&folder, id).unwrap(),
            PathBuf::from("data/incoming").join(format!("foxytail-{id}"))
        );
        assert_eq!(
            mapping.source(&format!(r"{folder}\movie.mkv"), id).unwrap(),
            PathBuf::from("data/incoming").join(format!("foxytail-{id}/movie.mkv"))
        );
        assert!(
            mapping
                .source(&format!(r"E:\Other\foxytail-{id}"), id)
                .is_err()
        );
        assert!(
            mapping
                .source(&format!(r"D:\SABnzbd\Complete\..\foxytail-{id}"), id)
                .is_err()
        );
    }

    #[test]
    fn mapping_requires_the_tracked_folder_and_rejects_path_injection() {
        let id = Uuid::new_v4();
        let mapping = DownloadPath {
            remote_root: "/downloads".into(),
            local_root: "data/incoming".into(),
        };
        let path = format!("/downloads/music/foxytail-{id}");
        assert_eq!(
            mapping.source(&path, id).unwrap(),
            PathBuf::from("data/incoming/music").join(format!("foxytail-{id}"))
        );
        assert!(mapping.source(&format!("{path}.1"), id).is_ok());
        assert_eq!(
            mapping.source(&format!("{path}/track.flac"), id).unwrap(),
            PathBuf::from("data/incoming/music").join(format!("foxytail-{id}/track.flac"))
        );
        assert!(mapping.source(&format!("{path}.1/track.flac"), id).is_ok());
        for path in [
            format!("/downloads/../foxytail-{id}"),
            format!("/downloadss/foxytail-{id}"),
            format!("/downloads/C:/foxytail-{id}"),
            format!("/downloads/foxytail-{}", Uuid::new_v4()),
            format!("/downloads/music\\private/foxytail-{id}"),
            format!("/downloads/foxytail-{id}/script.sh"),
            format!("/downloads/foxytail-{}/track.flac", Uuid::new_v4()),
        ] {
            assert!(mapping.source(&path, id).is_err());
        }
    }
}
