use anyhow::{Result, ensure};
use serde_json::{Map, Value, json};
use sha2::{Digest, Sha256};
use std::path::Path;
use tokio::io::AsyncReadExt;

pub const MAX_NFO_BYTES: usize = 256 * 1024;

#[derive(Clone)]
pub(crate) struct NfoDocument {
    pub payload: Value,
    pub root: String,
    pub fingerprint: String,
    pub bytes: usize,
}

pub fn parse_nfo(text: &str) -> Result<Value> {
    parse_document(text).map(|(_, payload)| payload)
}

fn parse_document(text: &str) -> Result<(String, Value)> {
    ensure!(text.len() <= MAX_NFO_BYTES, "NFO exceeds size limit");
    let document = roxmltree::Document::parse_with_options(
        text,
        roxmltree::ParsingOptions {
            allow_dtd: false,
            nodes_limit: 10000,
            ..Default::default()
        },
    )?;
    let root = document.root_element();
    ensure!(
        matches!(
            root.tag_name().name(),
            "movie" | "tvshow" | "episodedetails" | "album" | "song"
        ),
        "Invalid NFO root"
    );
    let mut fields = Map::new();
    for (tag, field, limit) in [
        ("title", "title", 300),
        ("showtitle", "series_title", 300),
        ("plot", "overview", 16000),
        ("artist", "artist", 300),
        ("album", "album", 300),
        ("track", "track", 32),
        ("disc", "disc", 32),
    ] {
        if let Some(value) = root
            .children()
            .find(|node| node.has_tag_name(tag))
            .and_then(|node| node.text())
            .map(str::trim)
            .filter(|value| !value.is_empty())
        {
            ensure!(
                value.len() <= limit && !value.contains('\0'),
                "Invalid NFO field"
            );
            fields.insert(field.into(), json!(value));
        }
    }
    if let Some(year) = root
        .children()
        .find(|node| node.has_tag_name("year"))
        .and_then(|node| node.text())
        .map(str::trim)
        .filter(|value| !value.is_empty())
    {
        let year: u16 = year.parse()?;
        ensure!((1..=9999).contains(&year), "Invalid NFO year");
        fields.insert("year".into(), json!(year));
    }
    if root.has_tag_name("episodedetails")
        && let Some(value) = root
            .children()
            .find(|node| node.has_tag_name("aired"))
            .and_then(|node| node.text())
            .map(str::trim)
            .filter(|value| !value.is_empty())
    {
        let date = chrono::NaiveDate::parse_from_str(value, "%Y-%m-%d")?;
        ensure!(
            (1..=9999).contains(&chrono::Datelike::year(&date)),
            "Invalid episode date"
        );
        fields.insert("air_date".into(), json!(date));
    }
    for (tags, field) in [
        (&["genre"][..], "genres"),
        (&["originaltitle", "sorttitle"][..], "aliases"),
    ] {
        let values: Vec<_> = root
            .children()
            .filter(|node| tags.contains(&node.tag_name().name()))
            .filter_map(|node| node.text())
            .map(str::trim)
            .filter(|value| !value.is_empty())
            .collect();
        ensure!(
            values.len() <= 100
                && values
                    .iter()
                    .all(|value| value.len() <= 300 && !value.contains('\0')),
            "Invalid NFO list"
        );
        if !values.is_empty() {
            fields.insert(field.into(), json!(values));
        }
    }
    if let Some(value) = root
        .children()
        .find(|node| node.has_tag_name("season"))
        .and_then(|node| node.text())
    {
        let number: u32 = value.trim().parse()?;
        ensure!(number <= 10000, "Invalid season number");
        fields.insert("season".into(), json!(number));
    }
    for (tag, field) in [
        ("episode", "episode_numbers"),
        ("absolute_episode", "absolute_episode_numbers"),
    ] {
        let values: Vec<u32> = root
            .children()
            .filter(|node| node.has_tag_name(tag))
            .map(|node| {
                let number: u32 = node.text().unwrap_or("").trim().parse()?;
                ensure!((1..=10000).contains(&number), "Invalid episode number");
                Ok(number)
            })
            .collect::<Result<_>>()?;
        if !values.is_empty() {
            fields.insert(field.into(), json!(values));
        }
    }
    crate::television::numbering::partial(&Value::Object(fields.clone()))?;
    if root.has_tag_name("movie") {
        for (tag, field) in [("edition", "edition"), ("extra_type", "extra_type")] {
            if let Some(value) = root
                .children()
                .find(|node| node.has_tag_name(tag))
                .and_then(|node| node.text())
                .map(str::trim)
                .filter(|value| !value.is_empty())
            {
                fields.insert(field.into(), json!(value));
            }
        }
        crate::movies::local::validate(&Value::Object(fields.clone()))?;
    }
    let mut ids = Map::new();
    for node in root.children().filter(|node| node.has_tag_name("uniqueid")) {
        let namespace = node
            .attribute("type")
            .ok_or_else(|| anyhow::anyhow!("NFO identifier type required"))?;
        let id = node.text().unwrap_or("").trim();
        ensure!(
            !namespace.is_empty()
                && namespace.len() <= 32
                && namespace
                    .bytes()
                    .all(|byte| byte.is_ascii_alphanumeric() || matches!(byte, b'_' | b'-'))
                && !id.is_empty()
                && id.len() <= 128
                && !id.chars().any(char::is_control),
            "Invalid NFO identifier"
        );
        let entity = node
            .attribute("entity")
            .unwrap_or(match root.tag_name().name() {
                "tvshow" => "tv",
                "episodedetails" => "episode",
                "song" => "recording",
                "album" => "release",
                _ => "movie",
            });
        ensure!(
            !entity.is_empty()
                && entity.len() <= 32
                && entity.bytes().all(|b| b.is_ascii_lowercase() || b == b'-'),
            "Invalid NFO entity"
        );
        let namespace = format!("{}:{entity}", namespace.to_ascii_lowercase());
        ensure!(
            ids.len() < 32 && !ids.contains_key(&namespace),
            "Duplicate NFO identifier"
        );
        ids.insert(namespace, json!({"entity": entity, "id": id}));
    }
    Ok((
        root.tag_name().name().to_owned(),
        json!({"fields": fields, "external_ids": ids}),
    ))
}

pub async fn sidecar(root: &Path, media: &Path) -> Result<Option<Value>> {
    let path = media.with_extension("nfo");
    read(root, &path).await
}

pub(crate) async fn read(root: &Path, path: &Path) -> Result<Option<Value>> {
    Ok(document(root, path).await?.map(|document| document.payload))
}

pub(crate) async fn document(root: &Path, path: &Path) -> Result<Option<NfoDocument>> {
    match tokio::fs::symlink_metadata(&path).await {
        Ok(metadata) => {
            ensure!(metadata.is_file(), "Invalid NFO file");
            if metadata.len() > MAX_NFO_BYTES as u64 {
                return Ok(None);
            }
        }
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => return Ok(None),
        Err(error) => return Err(error.into()),
    }
    let path = crate::jobs::safe_path(root, path).await?;
    let mut bytes = Vec::new();
    tokio::fs::File::open(path)
        .await?
        .take(MAX_NFO_BYTES as u64 + 1)
        .read_to_end(&mut bytes)
        .await?;
    ensure!(bytes.len() <= MAX_NFO_BYTES, "NFO exceeds size limit");
    let Some(text) = std::str::from_utf8(&bytes).ok().filter(|text| {
        text.trim_start_matches('\u{feff}')
            .trim_start()
            .starts_with('<')
    }) else {
        return Ok(None);
    };
    let (root, payload) = parse_document(text)?;
    Ok(Some(NfoDocument {
        root,
        payload,
        fingerprint: format!("{:x}", Sha256::digest(&bytes)),
        bytes: bytes.len(),
    }))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_local_fields_and_namespaced_identifiers() {
        let parsed = parse_nfo("<movie><title>Local &amp; Title</title><plot>Local plot</plot><year>2024</year><genre>Drama</genre><originaltitle>Original</originaltitle><uniqueid type='tmdb'>42</uniqueid></movie>").unwrap();
        assert_eq!(parsed["fields"]["title"], "Local & Title");
        assert_eq!(parsed["fields"]["year"], 2024);
        assert_eq!(
            parsed["external_ids"]["tmdb:movie"],
            json!({"entity":"movie","id":"42"})
        );
    }

    #[tokio::test]
    async fn ignores_release_notes_that_are_not_metadata() {
        let folder = tempfile::tempdir().unwrap();
        let root = tokio::fs::canonicalize(folder.path()).await.unwrap();
        let note = root.join("Release.nfo");
        tokio::fs::write(&note, "  ___\n /_ _\\ Release group\n")
            .await
            .unwrap();
        assert!(document(&root, &note).await.unwrap().is_none());
        tokio::fs::write(&note, [0xdb_u8, 0xb2, 0xb1, 0xb0])
            .await
            .unwrap();
        assert!(document(&root, &note).await.unwrap().is_none());
        tokio::fs::write(&note, "<movie><title>Local</title></movie>")
            .await
            .unwrap();
        assert!(document(&root, &note).await.unwrap().is_some());
        tokio::fs::write(&note, "<movie><year>bad</year></movie>")
            .await
            .unwrap();
        assert!(document(&root, &note).await.is_err());
    }

    #[test]
    fn rejects_entities_duplicate_ids_and_invalid_values() {
        for value in [
            "<!DOCTYPE movie [<!ENTITY secret SYSTEM 'file:///secret'>]><movie><title>&secret;</title></movie>",
            "<movie><year>bad</year></movie>",
            "<movie><uniqueid type='tmdb'>1</uniqueid><uniqueid type='tmdb'>2</uniqueid></movie>",
            "<unknown/>",
        ] {
            assert!(parse_nfo(value).is_err());
        }
        assert!(parse_nfo(&"x".repeat(MAX_NFO_BYTES + 1)).is_err());
    }
}
