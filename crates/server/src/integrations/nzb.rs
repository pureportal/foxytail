use anyhow::{Result, ensure};
use roxmltree::{Document, ParsingOptions};
use std::collections::HashSet;

pub(super) const MAX_BYTES: usize = 64 * 1024 * 1024;
const MAX_NODES: u32 = 8_000_000;
const NAMESPACE: &str = "http://www.newzbin.com/DTD/2003/nzb";

pub(super) fn validate(input: &str) -> Result<()> {
    ensure!(
        input.len() <= MAX_BYTES && !input.contains("<!ENTITY"),
        "Invalid NZB"
    );
    let document = Document::parse_with_options(
        input,
        ParsingOptions {
            allow_dtd: true,
            nodes_limit: MAX_NODES,
            entity_resolver: None,
        },
    )?;
    let root = document.root_element();
    ensure!(root.has_tag_name((NAMESPACE, "nzb")), "Invalid NZB root");
    let mut files = 0;
    for file in root.children().filter(|node| node.is_element()) {
        if file.has_tag_name((NAMESPACE, "head")) {
            continue;
        }
        ensure!(file.has_tag_name((NAMESPACE, "file")), "Invalid NZB file");
        ensure!(
            file.attribute("subject")
                .is_some_and(|value| !value.trim().is_empty()),
            "NZB subject is missing"
        );
        ensure!(
            file.attribute("poster")
                .is_some_and(|value| !value.trim().is_empty()),
            "NZB poster is missing"
        );
        ensure!(
            file.attribute("date")
                .and_then(|value| value.parse::<u64>().ok())
                .is_some(),
            "Invalid NZB date"
        );
        let children: Vec<_> = file.children().filter(|node| node.is_element()).collect();
        ensure!(children.len() == 2, "Invalid NZB file structure");
        let groups = children
            .iter()
            .find(|node| node.has_tag_name((NAMESPACE, "groups")))
            .ok_or_else(|| anyhow::anyhow!("NZB groups are missing"))?;
        let mut group_count = 0;
        for group in groups.children().filter(|node| node.is_element()) {
            ensure!(
                group.has_tag_name((NAMESPACE, "group"))
                    && group.text().is_some_and(|text| !text.trim().is_empty()),
                "Invalid NZB group"
            );
            group_count += 1;
        }
        ensure!(group_count > 0, "NZB groups are empty");
        let segments = children
            .iter()
            .find(|node| node.has_tag_name((NAMESPACE, "segments")))
            .ok_or_else(|| anyhow::anyhow!("NZB segments are missing"))?;
        let mut numbers = HashSet::new();
        for segment in segments.children().filter(|node| node.is_element()) {
            ensure!(
                segment.has_tag_name((NAMESPACE, "segment")),
                "Invalid NZB segment"
            );
            let number = segment
                .attribute("number")
                .and_then(|value| value.parse::<u32>().ok())
                .filter(|value| *value > 0)
                .ok_or_else(|| anyhow::anyhow!("Invalid NZB segment number"))?;
            ensure!(numbers.insert(number), "Duplicate NZB segment");
            ensure!(
                segment
                    .attribute("bytes")
                    .and_then(|value| value.parse::<u64>().ok())
                    .is_some_and(|value| value > 0),
                "Invalid NZB segment size"
            );
            let message = segment.text().unwrap_or("").trim();
            ensure!(
                !message.is_empty()
                    && message.len() <= 998
                    && !message.chars().any(char::is_control),
                "Invalid NZB message identifier"
            );
        }
        ensure!(!numbers.is_empty(), "NZB segments are empty");
        files += 1;
    }
    ensure!(files > 0, "NZB contains no files");
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    const VALID: &str = include_str!("../../tests/fixtures/valid.nzb");

    #[test]
    fn validates_files_segments_and_xml_entities() {
        validate(VALID).unwrap();
        validate(include_str!(
            "../../../downloader/tests/fixtures/sab-100MB.nzb"
        ))
        .unwrap();
        validate(&VALID.replace("Synthetic", "Music &amp; video")).unwrap();
        for input in [
            "<nzb/>",
            "not XML <nzb",
            "<nzb xmlns='http://www.newzbin.com/DTD/2003/nzb'/>",
        ] {
            assert!(validate(input).is_err());
        }
        for input in [VALID.replace("bytes=\"1024\"", "bytes=\"0\""), VALID.replace("number=\"1\"", "number=\"0\""), VALID.replace("<groups><group>alt.binaries.test</group></groups>", "<groups/>"), VALID.replace("</segment>", "</segment><segment bytes=\"1024\" number=\"1\">duplicate@foxytail.invalid</segment>")] {
            assert!(validate(&input).is_err());
        }
    }

    #[test]
    fn forbids_external_entities_and_oversized_documents() {
        assert!(
            validate(&format!(
                "<!DOCTYPE nzb SYSTEM 'http://127.0.0.1/private'>{VALID}"
            ))
            .is_err()
        );
        assert!(
            validate(&format!(
                "<!DOCTYPE nzb [<!ENTITY secret SYSTEM 'file:///private'>]>{}",
                VALID.replace("Synthetic", "&secret;")
            ))
            .is_err()
        );
        assert!(validate(&format!("{VALID}{}", " ".repeat(MAX_BYTES))).is_err());
        assert!(validate(&format!("{}<nzb/>", VALID)).is_err());
    }
}
