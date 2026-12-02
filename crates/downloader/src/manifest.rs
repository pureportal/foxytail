use anyhow::{Context, Result, ensure};
use roxmltree::{Document, ParsingOptions};
use serde::{Deserialize, Serialize};
use std::collections::BTreeMap;

pub const MAX_NZB_BYTES: usize = 64 * 1024 * 1024;
const NS: &str = "http://www.newzbin.com/DTD/2003/nzb";

#[derive(Clone, Serialize, Deserialize)]
pub struct Manifest {
    pub title: Option<String>,
    #[serde(skip)]
    pub password: Option<String>,
    pub files: Vec<NzbFile>,
}
#[derive(Clone, Serialize, Deserialize)]
pub struct NzbFile {
    pub subject: String,
    pub segments: Vec<Segment>,
}
#[derive(Clone, Serialize, Deserialize)]
pub struct Segment {
    pub number: u32,
    pub bytes: u64,
    pub message_id: String,
}

pub fn parse(input: &str) -> Result<Manifest> {
    ensure!(
        input.len() <= MAX_NZB_BYTES && !input.contains("<!ENTITY"),
        "Invalid NZB document"
    );
    let document = Document::parse_with_options(
        input,
        ParsingOptions {
            allow_dtd: true,
            nodes_limit: 2_000_000,
            entity_resolver: None,
        },
    )?;
    let root = document.root_element();
    ensure!(root.has_tag_name((NS, "nzb")), "Invalid NZB namespace");
    let mut title = None;
    let mut password = None;
    let mut files = Vec::new();
    for file in root.children().filter(|node| node.is_element()) {
        if file.has_tag_name((NS, "head")) {
            password = file
                .children()
                .find(|node| {
                    node.has_tag_name((NS, "meta")) && node.attribute("type") == Some("password")
                })
                .and_then(|node| node.text())
                .map(str::to_owned);
            title = file
                .children()
                .find(|node| {
                    node.has_tag_name((NS, "meta")) && node.attribute("type") == Some("title")
                })
                .and_then(|node| node.text())
                .map(str::to_owned);
            continue;
        }
        ensure!(file.has_tag_name((NS, "file")), "Invalid NZB file");
        let subject = file
            .attribute("subject")
            .context("Missing NZB subject")?
            .to_owned();
        ensure!(subject.len() <= 4096, "NZB subject is too long");
        let segments = file
            .children()
            .find(|node| node.has_tag_name((NS, "segments")))
            .context("Missing segments")?;
        let mut ordered = BTreeMap::new();
        for segment in segments.children().filter(|node| node.is_element()) {
            ensure!(segment.has_tag_name((NS, "segment")), "Invalid segment");
            let number: u32 = segment
                .attribute("number")
                .context("Missing segment number")?
                .parse()?;
            let bytes: u64 = segment
                .attribute("bytes")
                .context("Missing segment size")?
                .parse()?;
            let message_id = segment.text().context("Missing message ID")?.trim();
            ensure!(
                number > 0 && bytes > 0 && bytes <= 16 * 1024 * 1024,
                "Invalid segment bounds"
            );
            ensure!(
                !message_id.is_empty()
                    && message_id.len() <= 998
                    && !message_id
                        .chars()
                        .any(|c| c.is_whitespace() || matches!(c, '<' | '>')),
                "Invalid message ID"
            );
            ensure!(
                ordered
                    .insert(
                        number,
                        Segment {
                            number,
                            bytes,
                            message_id: message_id.into()
                        }
                    )
                    .is_none(),
                "Duplicate segment number"
            );
        }
        ensure!(!ordered.is_empty(), "Empty segment list");
        files.push(NzbFile {
            subject,
            segments: ordered.into_values().collect(),
        });
        ensure!(files.len() <= 10_000, "Too many NZB files");
    }
    ensure!(!files.is_empty(), "Empty NZB");
    Ok(Manifest {
        title,
        password,
        files,
    })
}

pub fn subject_filename(subject: &str) -> Option<String> {
    let has_extension = |name: &str| {
        name.rsplit_once('.').is_some_and(|(_, extension)| {
            (2..=4).contains(&extension.len())
                && extension.bytes().all(|byte| byte.is_ascii_alphanumeric())
        })
    };
    let quoted: Vec<&str> = subject
        .split('"')
        .skip(1)
        .step_by(2)
        .map(str::trim)
        .collect();
    let name = match quoted.as_slice() {
        [] => {
            let digits =
                |value: &str| !value.is_empty() && value.bytes().all(|byte| byte.is_ascii_digit());
            let subject = subject.trim_end();
            let subject = subject
                .rsplit_once(" (")
                .filter(|(_, counter)| {
                    counter
                        .strip_suffix(')')
                        .and_then(|counter| counter.split_once('/'))
                        .is_some_and(|(part, total)| digits(part) && digits(total))
                })
                .map_or(subject, |(head, _)| head.trim_end());
            let name = subject.strip_suffix(" yEnc").unwrap_or(subject).trim();
            if !has_extension(name) {
                return None;
            }
            name
        }
        [only] => only,
        names => names.iter().rev().find(|name| has_extension(name))?,
    };
    safe_filename(name).is_ok().then(|| name.to_owned())
}

pub fn safe_filename(name: &str) -> Result<()> {
    ensure!(
        !name.is_empty()
            && name.len() <= 240
            && !name.ends_with([' ', '.'])
            && !name.starts_with('.')
            && !name
                .chars()
                .any(|c| c.is_control() || "/\\:*?\"<>|".contains(c)),
        "Unsafe download filename"
    );
    let stem = name.split('.').next().unwrap().to_ascii_uppercase();
    ensure!(
        !matches!(stem.as_str(), "CON" | "PRN" | "AUX" | "NUL")
            && !(stem.len() == 4
                && (stem.starts_with("COM") || stem.starts_with("LPT"))
                && stem.as_bytes()[3].is_ascii_digit()),
        "Reserved filename"
    );
    Ok(())
}
