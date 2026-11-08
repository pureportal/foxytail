use crate::AppState;
use anyhow::{Context, Result, ensure};
use std::{io::Read, path::Path, process::Stdio, time::Duration};
use tokio::io::AsyncReadExt;

const ENTRY_LIMIT: u64 = 64 * 1024 * 1024;
const LISTING_LIMIT: usize = 20_000;
const TOOL_TIMEOUT: Duration = Duration::from_secs(60);

#[derive(Clone, Debug, PartialEq)]
pub struct Entry {
    pub name: String,
    pub size: u64,
}

fn zipped(format: &str) -> bool {
    matches!(format, "cbz" | "epub" | "fbz")
}

pub fn image_type(name: &str) -> Option<&'static str> {
    let extension = name.rsplit_once('.')?.1.to_ascii_lowercase();
    Some(match extension.as_str() {
        "jpg" | "jpeg" => "image/jpeg",
        "png" => "image/png",
        "webp" => "image/webp",
        "gif" => "image/gif",
        "avif" => "image/avif",
        "bmp" => "image/bmp",
        _ => return None,
    })
}

fn natural_key(name: &str) -> Vec<(u8, u64, String)> {
    let mut key = Vec::new();
    let mut digits = String::new();
    let mut text = String::new();
    for character in name.to_lowercase().chars() {
        if character.is_ascii_digit() {
            if !text.is_empty() {
                key.push((1, 0, std::mem::take(&mut text)));
            }
            digits.push(character);
        } else {
            if !digits.is_empty() {
                key.push((0, digits.parse().unwrap_or(u64::MAX), String::new()));
                digits.clear();
            }
            text.push(character);
        }
    }
    if !digits.is_empty() {
        key.push((0, digits.parse().unwrap_or(u64::MAX), String::new()));
    }
    if !text.is_empty() {
        key.push((1, 0, text));
    }
    key
}

pub fn pages(entries: &[Entry]) -> Vec<String> {
    let mut pages: Vec<&Entry> = entries
        .iter()
        .filter(|entry| {
            entry.size > 0
                && image_type(&entry.name).is_some()
                && !entry
                    .name
                    .split(['/', '\\'])
                    .any(|part| part.starts_with('.') || part == "__MACOSX")
        })
        .collect();
    pages.sort_by_key(|entry| natural_key(&entry.name));
    pages.into_iter().map(|entry| entry.name.clone()).collect()
}

fn zip_entries(path: &Path) -> Result<Vec<Entry>> {
    let mut archive = zip::ZipArchive::new(std::fs::File::open(path)?)?;
    ensure!(
        archive.len() <= LISTING_LIMIT,
        "Archive has too many entries"
    );
    (0..archive.len())
        .map(|index| {
            let file = archive.by_index_raw(index)?;
            Ok(Entry {
                name: file.name()?.into_owned(),
                size: if file.is_dir() { 0 } else { file.size() },
            })
        })
        .collect()
}

fn zip_read(path: &Path, name: &str) -> Result<Vec<u8>> {
    let mut archive = zip::ZipArchive::new(std::fs::File::open(path)?)?;
    let file = archive.by_name(name)?;
    ensure!(file.size() <= ENTRY_LIMIT, "Archive entry too large");
    let mut bytes = Vec::with_capacity(file.size() as usize);
    file.take(ENTRY_LIMIT + 1).read_to_end(&mut bytes)?;
    ensure!(bytes.len() as u64 <= ENTRY_LIMIT, "Archive entry too large");
    Ok(bytes)
}

async fn tool(state: &AppState, arguments: &[&std::ffi::OsStr], limit: u64) -> Result<Vec<u8>> {
    let mut child = tokio::process::Command::new(&state.config.archive_tool)
        .args(arguments)
        .stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::null())
        .kill_on_drop(true)
        .spawn()
        .context("Archive tool unavailable")?;
    let mut output = Vec::new();
    let mut stdout = child.stdout.take().context("Archive output unavailable")?;
    tokio::time::timeout(TOOL_TIMEOUT, async {
        (&mut stdout)
            .take(limit + 1)
            .read_to_end(&mut output)
            .await?;
        ensure!(output.len() as u64 <= limit, "Archive output too large");
        ensure!(child.wait().await?.success(), "Archive could not be read");
        Ok(())
    })
    .await
    .context("Archive tool timed out")??;
    Ok(output)
}

fn listing(output: &str) -> Vec<Entry> {
    let mut entries = Vec::new();
    for block in output.split("\n\n") {
        let mut name = None;
        let mut size = 0;
        let mut folder = false;
        for line in block.lines() {
            if let Some(value) = line.strip_prefix("Path = ") {
                name = Some(value.trim_end_matches('\r').to_owned());
            } else if let Some(value) = line.strip_prefix("Size = ") {
                size = value.trim().parse().unwrap_or(0);
            } else if line.trim_end() == "Folder = +" || line.trim_end() == "Attributes = D" {
                folder = true;
            }
        }
        if let Some(name) = name.filter(|_| !folder) {
            entries.push(Entry { name, size });
        }
    }
    entries
}

pub async fn entries(state: &AppState, path: &Path, format: &str) -> Result<Vec<Entry>> {
    if zipped(format) {
        let path = path.to_owned();
        return tokio::task::spawn_blocking(move || zip_entries(&path)).await?;
    }
    let output = tool(
        state,
        &[
            "l".as_ref(),
            "-slt".as_ref(),
            "-ba".as_ref(),
            "--".as_ref(),
            path.as_os_str(),
        ],
        8 * 1024 * 1024,
    )
    .await?;
    let entries = listing(&String::from_utf8_lossy(&output));
    ensure!(
        entries.len() <= LISTING_LIMIT,
        "Archive has too many entries"
    );
    Ok(entries)
}

pub async fn read(state: &AppState, path: &Path, format: &str, name: &str) -> Result<Vec<u8>> {
    if zipped(format) {
        let path = path.to_owned();
        let name = name.to_owned();
        return tokio::task::spawn_blocking(move || zip_read(&path, &name)).await?;
    }
    tool(
        state,
        &[
            "e".as_ref(),
            "-so".as_ref(),
            "--".as_ref(),
            path.as_os_str(),
            name.as_ref(),
        ],
        ENTRY_LIMIT,
    )
    .await
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn pages_follow_natural_order_and_skip_noise() {
        let entries: Vec<Entry> = [
            "Chapter 1/page10.jpg",
            "Chapter 1/page2.jpg",
            "Chapter 1/page1.png",
            "__MACOSX/Chapter 1/._page1.png",
            ".hidden.jpg",
            "ComicInfo.xml",
            "Chapter 2/page1.webp",
        ]
        .iter()
        .map(|name| Entry {
            name: (*name).into(),
            size: 10,
        })
        .collect();
        assert_eq!(
            pages(&entries),
            [
                "Chapter 1/page1.png",
                "Chapter 1/page2.jpg",
                "Chapter 1/page10.jpg",
                "Chapter 2/page1.webp"
            ]
        );
    }

    #[test]
    fn seven_zip_listings_skip_folders() {
        let output = "Path = pages\nFolder = +\nSize = 0\n\nPath = pages/001.jpg\nFolder = -\nSize = 2048\n\nPath = ComicInfo.xml\nFolder = -\nSize = 120\n";
        assert_eq!(
            listing(output),
            vec![
                Entry {
                    name: "pages/001.jpg".into(),
                    size: 2048
                },
                Entry {
                    name: "ComicInfo.xml".into(),
                    size: 120
                }
            ]
        );
    }
}
