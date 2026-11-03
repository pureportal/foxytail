use super::numbering::Numbering;
use std::path::Path;

const MAX_NUMBER: i32 = 10000;
const MAX_EPISODES: usize = 100;

#[derive(Clone, Copy, PartialEq)]
enum Style {
    Season,
    Cross,
    Absolute,
}

fn number(bytes: &[u8], position: &mut usize) -> Option<i32> {
    let start = *position;
    let mut value = 0i32;
    while let Some(byte) = bytes.get(*position).filter(|byte| byte.is_ascii_digit()) {
        value = value
            .checked_mul(10)?
            .checked_add(i32::from(*byte - b'0'))?;
        *position += 1;
        if *position - start > 5 || value > MAX_NUMBER {
            return None;
        }
    }
    (*position > start).then_some(value)
}

fn boundary(name: &str, position: usize) -> bool {
    name.get(position..)
        .and_then(|rest| rest.chars().next())
        .is_none_or(|character| !character.is_alphanumeric())
}

fn tail(name: &str, mut position: usize, season: i32, style: Style) -> Option<(Vec<i32>, usize)> {
    let bytes = name.as_bytes();
    let first = number(bytes, &mut position)?;
    if first == 0 {
        return None;
    }
    let mut episodes = vec![first];
    loop {
        let next = bytes.get(position).copied();
        let repeated = match style {
            Style::Season => next.is_some_and(|value| matches!(value, b'E' | b'e')),
            Style::Cross => matches!(next, Some(b'x' | b'X')),
            Style::Absolute => false,
        };
        let range = next == Some(b'-')
            && bytes.get(position + 1).is_some_and(|value| {
                value.is_ascii_digit()
                    || (matches!(value, b'E' | b'e' | b'S' | b's')
                        && bytes.get(position + 2).is_some_and(u8::is_ascii_digit))
            });
        if !repeated && !range {
            break;
        }
        position += 1;
        if range {
            match (style, bytes.get(position).copied()) {
                (Style::Season, Some(b'S' | b's')) => {
                    position += 1;
                    if number(bytes, &mut position)? != season
                        || !matches!(bytes.get(position), Some(b'E' | b'e'))
                    {
                        return None;
                    }
                    position += 1;
                }
                (Style::Season, Some(b'E' | b'e')) => position += 1,
                (Style::Cross, _) => {
                    let mut end = position;
                    let value = number(bytes, &mut end)?;
                    if matches!(bytes.get(end), Some(b'x' | b'X')) {
                        if value != season {
                            return None;
                        }
                        position = end + 1;
                    }
                }
                _ => {}
            }
        }
        let value = number(bytes, &mut position)?;
        let previous = *episodes.last()?;
        if value <= previous {
            return None;
        }
        if range {
            if episodes.len() + (value - previous) as usize > MAX_EPISODES {
                return None;
            }
            episodes.extend(previous + 1..=value);
        } else {
            if episodes.len() == MAX_EPISODES {
                return None;
            }
            episodes.push(value);
        }
    }
    if matches!(bytes.get(position), Some(b'v' | b'V')) {
        position += 1;
        if !(1..=99).contains(&number(bytes, &mut position)?) {
            return None;
        }
    }
    if !boundary(name, position) {
        return None;
    }
    if bytes.get(position) == Some(&b'.') && bytes.get(position + 1).is_some_and(u8::is_ascii_digit)
    {
        let mut end = position + 1;
        number(bytes, &mut end)?;
        if boundary(name, end) {
            return None;
        }
    }
    Some((episodes, position))
}

pub fn parse(path: &Path, kind: &str) -> Option<Numbering> {
    if !matches!(kind, "series" | "anime") {
        return None;
    }
    let name = path.file_stem()?.to_str()?;
    if name.len() > 1024 || name.chars().any(char::is_control) {
        return None;
    }
    let bytes = name.as_bytes();
    let mut found = None;
    let mut consumed = 0;
    for (start, character) in name.char_indices() {
        if start < consumed
            || name[..start]
                .chars()
                .next_back()
                .is_some_and(char::is_alphanumeric)
        {
            continue;
        }
        let style = if matches!(character, 'S' | 's') {
            Style::Season
        } else if character.is_ascii_digit() {
            Style::Cross
        } else {
            continue;
        };
        let begin = start + usize::from(style == Style::Season);
        let mut separator = begin;
        while bytes.get(separator).is_some_and(u8::is_ascii_digit) {
            separator += 1;
        }
        if separator == begin
            || (style == Style::Cross && separator - begin > 2)
            || !match style {
                Style::Season => matches!(bytes.get(separator), Some(b'E' | b'e')),
                Style::Cross => matches!(bytes.get(separator), Some(b'x' | b'X')),
                Style::Absolute => false,
            }
        {
            continue;
        }
        let mut cursor = begin;
        let season = number(bytes, &mut cursor)?;
        let (episodes, end) = tail(name, separator + 1, season, style)?;
        if found.is_some() {
            return None;
        }
        found = Some(Numbering {
            season: Some(season),
            episodes,
            absolute: Vec::new(),
        });
        consumed = end;
    }
    if found.is_some() || kind != "anime" {
        return found;
    }
    for (start, _) in name.match_indices(" - ") {
        if !bytes.get(start + 3).is_some_and(u8::is_ascii_digit) {
            continue;
        }
        let (absolute, _) = tail(name, start + 3, 0, Style::Absolute)?;
        if found.is_some() {
            return None;
        }
        found = Some(Numbering {
            season: None,
            episodes: Vec::new(),
            absolute,
        });
    }
    found
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn explicit_episode_lists_ranges_specials_and_revisions_preserve_numbers() {
        for (name, season, expected) in [
            ("Show.S01E02E03.1080p.mkv", 1, vec![2, 3]),
            ("Show.s01e002-e004.mkv", 1, vec![2, 3, 4]),
            ("Show.S01E02-S01E04.mkv", 1, vec![2, 3, 4]),
            ("Show.1x02x03.mkv", 1, vec![2, 3]),
            ("Show.1x02-1x04.mkv", 1, vec![2, 3, 4]),
            ("Show.S00E01v2.mkv", 0, vec![1]),
            ("Show.S01E01-Story.mkv", 1, vec![1]),
            ("Show.1X02X03V2.mkv", 1, vec![2, 3]),
            ("Show.S01E01.1920x1080.mkv", 1, vec![1]),
            ("日本語.S01E03.mkv", 1, vec![3]),
            ("Show.S10000E10000.mkv", 10000, vec![10000]),
        ] {
            let result = parse(Path::new(name), "series").unwrap_or_else(|| panic!("{name}"));
            assert_eq!(result.season, Some(season), "{name}");
            assert_eq!(result.episodes, expected, "{name}");
            assert!(result.absolute.is_empty());
        }
    }

    #[test]
    fn anime_absolute_numbers_require_an_explicit_separator_and_preserve_ranges() {
        for (name, expected) in [
            (
                "[Group] Series - 012-014 [1080p][ABCDEF01].mkv",
                vec![12, 13, 14],
            ),
            ("Series - 012v2.mkv", vec![12]),
        ] {
            let result = parse(Path::new(name), "anime").unwrap();
            assert_eq!(result.absolute, expected);
            assert!(result.episodes.is_empty());
            assert!(result.season.is_none());
            assert!(parse(Path::new(name), "series").is_none());
        }
    }

    #[test]
    fn ambiguous_malformed_and_unbounded_numbers_are_not_guessed() {
        for name in [
            "AS01E01.mkv",
            "日本S01E01.mkv",
            "Show.S01E00.mkv",
            "Show.S01E01E01.mkv",
            "Show.S01E03-E01.mkv",
            "Show.S01E01-E101.mkv",
            "Show.S01E01-S02E02.mkv",
            "Show.S01E01.S02E02.mkv",
            "Show.S01E01E.mkv",
            "Show.S10001E01.mkv",
            "Show.S01E10001.mkv",
            "Show.S01E01.5.mkv",
            "Show.S01E01foo.mkv",
            "Series - 000.mkv",
            "Series - 003-001.mkv",
            "Series - 001 - 002.mkv",
            "Series - 001-101.mkv",
            "Series 2024 1080p.mkv",
            "Series 1920x1080.mkv",
            "Series 720x480.mkv",
            "Series - 001v0.mkv",
        ] {
            assert!(parse(Path::new(name), "anime").is_none(), "{name}");
        }
        assert!(parse(Path::new("Show.S01E01.mkv"), "movie").is_none());
        assert!(
            parse(
                Path::new(&format!("{} S01E01.mkv", "a".repeat(1025))),
                "series"
            )
            .is_none()
        );
    }
}
