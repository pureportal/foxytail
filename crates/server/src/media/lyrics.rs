use crate::music::models::LyricLine;
use anyhow::{Result, bail, ensure};

pub(crate) const MAX_BYTES: usize = 128 * 1024;
const MAX_LINES: usize = 10_000;
const MAX_TIMESTAMP: u64 = 24 * 60 * 60 * 1000;

fn timestamp(value: &str) -> Result<u64> {
    let (minutes, seconds) = value
        .split_once(':')
        .ok_or_else(|| anyhow::anyhow!("Invalid timestamp"))?;
    ensure!(
        !minutes.is_empty()
            && minutes.len() <= 4
            && minutes.bytes().all(|byte| byte.is_ascii_digit()),
        "Invalid minutes"
    );
    let (seconds, fraction) = seconds.split_once('.').unwrap_or((seconds, ""));
    ensure!(
        seconds.len() == 2 && seconds.bytes().all(|byte| byte.is_ascii_digit()),
        "Invalid seconds"
    );
    ensure!(
        fraction.len() <= 3 && fraction.bytes().all(|byte| byte.is_ascii_digit()),
        "Invalid fraction"
    );
    let seconds: u64 = seconds.parse()?;
    ensure!(seconds < 60, "Invalid seconds");
    let millis = if fraction.is_empty() {
        0
    } else {
        fraction.parse::<u64>()? * 10u64.pow(3 - fraction.len() as u32)
    };
    let time = minutes.parse::<u64>()? * 60_000 + seconds * 1000 + millis;
    ensure!(time <= MAX_TIMESTAMP, "Timestamp exceeds limit");
    Ok(time)
}

pub(crate) fn parse(bytes: &[u8], timed: bool) -> Result<Vec<LyricLine>> {
    ensure!(
        !bytes.is_empty() && bytes.len() <= MAX_BYTES,
        "Lyrics size exceeds limit"
    );
    let text = std::str::from_utf8(bytes)?.trim_start_matches('\u{feff}');
    ensure!(
        !text
            .chars()
            .any(|character| character.is_control() && !matches!(character, '\n' | '\r' | '\t')),
        "Invalid lyrics text"
    );
    let mut lines = Vec::new();
    let mut offset = 0i64;
    let mut expanded_bytes = 0usize;
    for line in text.lines() {
        let line = if timed { line.trim() } else { line };
        ensure!(line.chars().count() <= 4096, "Lyrics line exceeds limit");
        if !timed {
            lines.push(LyricLine {
                start_ms: None,
                text: line.into(),
            });
        } else if let Some(value) = line
            .strip_prefix("[offset:")
            .and_then(|line| line.strip_suffix(']'))
        {
            offset = value.trim().parse()?;
            ensure!(
                (-600_000..=600_000).contains(&offset),
                "Lyrics offset exceeds limit"
            );
        } else if line.starts_with('[') {
            let mut rest = line;
            let mut times = Vec::new();
            while let Some(tag) = rest.strip_prefix('[') {
                let (tag, following) = tag
                    .split_once(']')
                    .ok_or_else(|| anyhow::anyhow!("Unclosed lyrics tag"))?;
                if tag.as_bytes().first().is_some_and(u8::is_ascii_digit) {
                    times.push(timestamp(tag)?);
                    rest = following;
                } else {
                    if !times.is_empty() {
                        break;
                    }
                    ensure!(
                        times.is_empty()
                            && following.is_empty()
                            && tag.split_once(':').is_some_and(|(name, _)| matches!(
                                name,
                                "ar" | "al" | "ti" | "au" | "by" | "re" | "ve" | "length" | "id"
                            )),
                        "Unsupported lyrics tag"
                    );
                    break;
                }
            }
            ensure!(
                !rest.split('<').skip(1).any(|part| part
                    .split_once('>')
                    .is_some_and(|(value, _)| timestamp(value).is_ok())),
                "Enhanced lyrics are unsupported"
            );
            for start_ms in times {
                expanded_bytes += rest.len();
                ensure!(
                    expanded_bytes <= MAX_BYTES,
                    "Expanded lyrics size exceeds limit"
                );
                lines.push(LyricLine {
                    start_ms: Some(start_ms),
                    text: rest.trim().into(),
                });
            }
        } else if !line.is_empty() {
            bail!("Timed lyrics require timestamps");
        }
        ensure!(lines.len() <= MAX_LINES, "Lyrics line count exceeds limit");
    }
    ensure!(
        lines.iter().any(|line| !line.text.is_empty()),
        "Lyrics are empty"
    );
    if timed {
        for line in &mut lines {
            let time = line
                .start_ms
                .ok_or_else(|| anyhow::anyhow!("Missing lyrics timestamp"))?;
            let adjusted = (time as i64 - offset).max(0) as u64;
            ensure!(
                adjusted <= MAX_TIMESTAMP,
                "Adjusted timestamp exceeds limit"
            );
            line.start_ms = Some(adjusted);
        }
        lines.sort_by_key(|line| line.start_ms);
    }
    Ok(lines)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn lyric_timing_handles_repeated_lines_precision_sorting_and_offsets() {
        let lines = parse(b"[ar:Artist]\n[offset:-500]\n[00:02.5][00:10.123]Repeated\n[00:00.10]Opening\n[00:01.00]\n", true).unwrap();
        assert_eq!(
            lines
                .iter()
                .map(|line| line.start_ms.unwrap())
                .collect::<Vec<_>>(),
            vec![600, 1500, 3000, 10623]
        );
        assert_eq!(lines[1].text, "");
        assert_eq!(lines[2].text, "Repeated");
        assert_eq!(lines[3].text, "Repeated");
    }

    #[test]
    fn untimed_lyrics_preserve_unicode_blank_lines_and_literal_markup() {
        let lines = parse(
            "\u{feff}星界\n\n<script>literal</script>\n".as_bytes(),
            false,
        )
        .unwrap();
        assert_eq!(lines.len(), 3);
        assert_eq!(lines[0].text, "星界");
        assert_eq!(lines[1].text, "");
        assert_eq!(lines[2].text, "<script>literal</script>");
        assert!(lines.iter().all(|line| line.start_ms.is_none()));
        assert_eq!(
            parse(b"  Indented verse", false).unwrap()[0].text,
            "  Indented verse"
        );
    }

    #[test]
    fn malformed_and_excessive_lyrics_are_rejected() {
        for text in [
            "[00:61]bad",
            "[00:01.1234]bad",
            "[bad:tag]",
            "[offset:600001]\n[00:00]bad",
            "[00:01]ok\nmissing timestamp",
            "[00:01]bad\0",
            "[00:00",
            "[ar:Artist]",
            "",
        ] {
            assert!(
                parse(text.as_bytes(), true).is_err(),
                "Unexpected valid input"
            );
        }
        assert!(parse(&[0xff], false).is_err());
        assert!(parse(b"[00:01]<00:01>Enhanced", true).is_err());
        let expanded = format!("{}{}", "[00:01]".repeat(1000), "x".repeat(1000));
        assert!(parse(expanded.as_bytes(), true).is_err());
        assert!(parse(&vec![b'x'; MAX_BYTES + 1], false).is_err());
        assert!(parse("[00:00]x\n".repeat(MAX_LINES + 1).as_bytes(), true).is_err());
    }
}
