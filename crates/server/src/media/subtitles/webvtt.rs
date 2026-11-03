use anyhow::{Context, Result, ensure};

fn timestamp(value: &str) -> Result<i64> {
    let (clock, fraction) = value
        .split_once('.')
        .context("Invalid subtitle timestamp")?;
    ensure!(
        fraction.len() == 3 && fraction.bytes().all(|c| c.is_ascii_digit()),
        "Invalid subtitle fraction"
    );
    let parts: Vec<_> = clock.split(':').collect();
    ensure!(matches!(parts.len(), 2 | 3), "Invalid subtitle timestamp");
    ensure!(
        parts
            .iter()
            .all(|part| part.len() >= 2 && part.bytes().all(|c| c.is_ascii_digit())),
        "Invalid subtitle clock"
    );
    let seconds = parts[parts.len() - 1].parse::<i64>()?;
    let minutes = parts[parts.len() - 2].parse::<i64>()?;
    ensure!(
        parts[parts.len() - 1].len() == 2
            && parts[parts.len() - 2].len() == 2
            && seconds < 60
            && minutes < 60,
        "Invalid subtitle clock"
    );
    let hours = if parts.len() == 3 {
        parts[0].parse::<i64>()?
    } else {
        0
    };
    hours
        .checked_mul(3_600_000)
        .and_then(|v| v.checked_add(minutes * 60_000 + seconds * 1000))
        .and_then(|v| v.checked_add(fraction.parse::<i64>().ok()?))
        .context("Subtitle timestamp overflow")
}

fn display(value: i64) -> String {
    format!(
        "{:02}:{:02}:{:02}.{:03}",
        value / 3_600_000,
        value / 60_000 % 60,
        value / 1000 % 60,
        value % 1000
    )
}

pub(crate) fn shift(bytes: &[u8], offset: i32) -> Result<Vec<u8>> {
    let text = std::str::from_utf8(bytes)?.replace("\r\n", "\n");
    let text = text.strip_prefix('\u{feff}').unwrap_or(&text);
    ensure!(
        text.strip_prefix("WEBVTT")
            .is_some_and(|tail| tail.is_empty() || tail.starts_with(['\n', ' ', '\t'])),
        "Invalid subtitle output"
    );
    let mut output = String::new();
    for block in text.split("\n\n").filter(|block| !block.is_empty()) {
        let mut lines: Vec<String> = block.lines().map(str::to_owned).collect();
        ensure!(
            lines.first().is_none_or(|line| line != "STYLE"),
            "Styled WebVTT renderer unavailable"
        );
        let timing = if block.starts_with("WEBVTT")
            || block == "NOTE"
            || block.starts_with("NOTE ")
            || block.starts_with("NOTE\n")
            || block.starts_with("STYLE\n")
            || block.starts_with("REGION\n")
        {
            None
        } else {
            lines.iter().take(2).position(|line| line.contains("-->"))
        };
        if let Some(index) = timing {
            let (first, last) = lines[index]
                .split_once("-->")
                .context("Invalid subtitle timing")?;
            let last = last.trim_start_matches([' ', '\t']);
            let (last, settings) = last.split_once([' ', '\t']).unwrap_or((last, ""));
            let start = timestamp(first.trim_end_matches([' ', '\t']))?
                .checked_add(i64::from(offset))
                .context("Subtitle timestamp overflow")?;
            let end = timestamp(last)?
                .checked_add(i64::from(offset))
                .context("Subtitle timestamp overflow")?;
            ensure!(end >= start, "Subtitle ends before it starts");
            if end <= 0 || end == start {
                continue;
            }
            lines[index] = format!(
                "{} --> {}{}{}",
                display(start.max(0)),
                display(end),
                if settings.is_empty() { "" } else { " " },
                settings
            );
            for line in lines.iter_mut().skip(index + 1) {
                *line = shift_inline(line, offset, start.max(0), end)?;
            }
        }
        output.push_str(&lines.join("\n"));
        output.push_str("\n\n");
    }
    Ok(output.into_bytes())
}

fn shift_inline(value: &str, offset: i32, start: i64, end: i64) -> Result<String> {
    let mut result = String::new();
    let mut remaining = value;
    while let Some(index) = remaining.find('<') {
        result.push_str(&remaining[..index]);
        remaining = &remaining[index..];
        let Some(last) = remaining.find('>') else {
            break;
        };
        let tag = &remaining[1..last];
        if let Ok(time) = timestamp(tag) {
            let time = time
                .checked_add(i64::from(offset))
                .context("Subtitle timestamp overflow")?;
            if time > start && time < end {
                result.push('<');
                result.push_str(&display(time));
                result.push('>');
            }
        } else {
            result.push_str(&remaining[..=last]);
        }
        remaining = &remaining[last + 1..];
    }
    result.push_str(remaining);
    Ok(result)
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn offsets_preserve_identifiers_settings_and_payload() {
        let input=b"WEBVTT\n\ncue-id\n00:59:59.500 --> 01:00:02.000 line:20% position:40%\n<i>Caption</i>\nSecond line\n\n";
        let result = String::from_utf8(shift(input, 1250).unwrap()).unwrap();
        assert_eq!(
            result,
            "WEBVTT\n\ncue-id\n01:00:00.750 --> 01:00:03.250 line:20% position:40%\n<i>Caption</i>\nSecond line\n\n"
        );
    }
    #[test]
    fn earlier_offsets_clip_at_zero_and_remove_finished_cues() {
        let input=b"WEBVTT\n\n00:00:00.000 --> 00:00:01.000\nFinished\n\n00:00:01.000 --> 00:00:04.000\nVisible\n\n";
        let result = String::from_utf8(shift(input, -1500).unwrap()).unwrap();
        assert!(!result.contains("Finished"));
        assert!(result.contains("00:00:00.000 --> 00:00:02.500\nVisible"));
    }
    #[test]
    fn non_cue_blocks_and_payload_arrows_are_retained() {
        let input=b"WEBVTT\n\nNOTE --> annotation\n00:00:00.000 --> literal\n\n00:00:01.000 --> 00:00:02.000\nText --> remains\n\n";
        let result = String::from_utf8(shift(input, 1000).unwrap()).unwrap();
        assert!(result.contains("NOTE --> annotation\n00:00:00.000 --> literal"));
        assert!(result.contains("00:00:02.000 --> 00:00:03.000\nText --> remains"));
        for timestamp in [
            "00:99:00.000",
            "00:00:00.00",
            "9999999999999999999999:00:00.000",
        ] {
            assert!(
                shift(
                    format!("WEBVTT\n\n{timestamp} --> 00:00:01.000\nCaption\n\n").as_bytes(),
                    0
                )
                .is_err()
            );
        }
    }
    #[test]
    fn inline_timestamps_shift_with_the_cue_and_clip_at_the_new_start() {
        let input=b"\xef\xbb\xbfWEBVTT\n\n00:00:00.000\t-->\t00:00:04.000\nFirst <00:00:01.000><i>Second</i> <00:00:03.000>Third\n\n";
        let later = String::from_utf8(shift(input, 1000).unwrap()).unwrap();
        assert!(later.contains("First <00:00:02.000><i>Second</i> <00:00:04.000>Third"));
        let earlier = String::from_utf8(shift(input, -2000).unwrap()).unwrap();
        assert!(earlier.contains("First <i>Second</i> <00:00:01.000>Third"));
        assert!(shift(b"WEBVTT\n\nSTYLE\n::cue {color:red}\n\n", 0).is_err());
    }
}
