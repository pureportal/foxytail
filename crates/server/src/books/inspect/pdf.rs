use super::{Embedded, year};
use anyhow::Result;
use regex::bytes::Regex;
use std::{
    io::{Read, Seek, SeekFrom},
    path::Path,
    sync::LazyLock,
};

const WINDOW: u64 = 4 * 1024 * 1024;

static INFO: LazyLock<Regex> = LazyLock::new(|| {
    Regex::new(r"(?s)/(Title|Author|Subject|Keywords|CreationDate)\s*(\((?:\\.|[^\\)])*\)|<[0-9A-Fa-f\s]*>)").unwrap()
});
static XMP: LazyLock<Regex> = LazyLock::new(|| {
    Regex::new(r"(?s)<dc:(title|creator|description)>.*?<rdf:li[^>]*>(.*?)</rdf:li>").unwrap()
});
static PAGES: LazyLock<Regex> =
    LazyLock::new(|| Regex::new(r"/Type\s*/Pages\b[^>]*?/Count\s+(\d+)").unwrap());

fn literal(raw: &[u8]) -> String {
    if raw.first() == Some(&b'<') {
        let digits: Vec<u8> = raw[1..raw.len() - 1]
            .iter()
            .copied()
            .filter(u8::is_ascii_hexdigit)
            .collect();
        let bytes: Vec<u8> = digits
            .chunks(2)
            .filter_map(|pair| u8::from_str_radix(std::str::from_utf8(pair).ok()?, 16).ok())
            .collect();
        return text(&bytes);
    }
    let mut bytes = Vec::new();
    let mut escaped = false;
    for &byte in &raw[1..raw.len() - 1] {
        if escaped {
            bytes.push(match byte {
                b'n' => b'\n',
                b'r' => b'\r',
                b't' => b'\t',
                other => other,
            });
            escaped = false;
        } else if byte == b'\\' {
            escaped = true;
        } else {
            bytes.push(byte);
        }
    }
    text(&bytes)
}

fn text(bytes: &[u8]) -> String {
    if bytes.starts_with(&[0xFE, 0xFF]) {
        let units: Vec<u16> = bytes[2..]
            .as_chunks::<2>()
            .0
            .iter()
            .map(|pair| u16::from_be_bytes(*pair))
            .collect();
        String::from_utf16_lossy(&units)
    } else {
        encoding_rs::WINDOWS_1252.decode(bytes).0.into_owned()
    }
}

fn windows(path: &Path) -> Result<Vec<u8>> {
    let mut file = std::fs::File::open(path)?;
    let size = file.metadata()?.len();
    let mut bytes = Vec::new();
    (&mut file).take(WINDOW).read_to_end(&mut bytes)?;
    if size > WINDOW {
        file.seek(SeekFrom::Start(size.saturating_sub(WINDOW).max(WINDOW)))?;
        file.take(WINDOW).read_to_end(&mut bytes)?;
    }
    Ok(bytes)
}

pub(super) fn inspect(path: &Path) -> Result<Embedded> {
    let bytes = windows(path)?;
    let mut embedded = Embedded::default();
    for found in XMP.captures_iter(&bytes) {
        let value = super::clean(&String::from_utf8_lossy(&found[2]));
        match &found[1] {
            b"title" if !embedded.fields.contains_key("title") => {
                embedded.text("title", Some(value))
            }
            b"creator" if !embedded.fields.contains_key("authors") => {
                embedded.list("authors", vec![value])
            }
            b"description" => embedded.text("overview", Some(value)),
            _ => {}
        }
    }
    for found in INFO.captures_iter(&bytes) {
        let value = literal(&found[2]);
        match &found[1] {
            b"Title" if !embedded.fields.contains_key("title") => {
                embedded.text("title", Some(value))
            }
            b"Author" if !embedded.fields.contains_key("authors") => embedded.list(
                "authors",
                value.split([';', '&']).map(str::to_owned).collect(),
            ),
            b"Subject" if !embedded.fields.contains_key("overview") => {
                embedded.text("overview", Some(value))
            }
            b"CreationDate" if !embedded.fields.contains_key("year") => embedded.integer(
                "year",
                year(value.trim_start_matches("D:").get(..4).unwrap_or_default()),
            ),
            _ => {}
        }
    }
    embedded.pages = PAGES
        .captures_iter(&bytes)
        .filter_map(|found| std::str::from_utf8(&found[1]).ok()?.parse::<u64>().ok())
        .max();
    if embedded
        .fields
        .get("title")
        .and_then(|title| title.as_str())
        .is_some_and(|title| {
            title.to_ascii_lowercase().starts_with("microsoft word") || title.ends_with(".doc")
        })
    {
        embedded.fields.remove("title");
    }
    Ok(embedded)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn document_info_and_page_tree_are_read() {
        let directory = tempfile::tempdir().unwrap();
        let path = directory.path().join("guide.pdf");
        std::fs::write(
            &path,
            b"%PDF-1.4\n1 0 obj << /Type /Catalog /Pages 2 0 R >> endobj\n2 0 obj << /Type /Pages /Kids [3 0 R] /Count 42 >> endobj\n9 0 obj << /Title (The \\(Hitchhiker\\) Guide) /Author <FEFF0044006F00750067006C00610073> /CreationDate (D:19791012000000) >> endobj\ntrailer << /Info 9 0 R >>\n%%EOF",
        )
        .unwrap();
        let embedded = inspect(&path).unwrap();
        assert_eq!(
            serde_json::Value::Object(embedded.fields),
            serde_json::json!({"title":"The (Hitchhiker) Guide","authors":["Douglas"],"year":1979})
        );
        assert_eq!(embedded.pages, Some(42));
    }
}
