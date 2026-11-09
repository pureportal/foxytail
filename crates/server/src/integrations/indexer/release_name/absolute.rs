use super::{tokens, without_leading_group};

const EPISODE_WORDS: &[&str] = &["ep", "episode", "folge", "episodio"];

pub(crate) struct Absolute {
    pub title: String,
    pub episodes: Vec<u32>,
}

fn number(value: &str) -> Option<u32> {
    (!value.is_empty() && value.len() <= 4 && value.bytes().all(|byte| byte.is_ascii_digit()))
        .then(|| value.parse().ok())
        .flatten()
        .filter(|number| *number > 0 && !(1900..=2100).contains(number))
}

fn digits(value: &str) -> usize {
    value.bytes().take_while(u8::is_ascii_digit).count()
}

fn dashed(title: &str) -> Option<(usize, Vec<u32>)> {
    title.match_indices(" - ").find_map(|(start, _)| {
        let rest = &title[start + 3..];
        let mut end = digits(rest);
        let first = number(&rest[..end])?;
        let mut last = first;
        if let Some(range) = rest[end..].strip_prefix('-')
            && let Some(value) = number(&range[..digits(range)])
                .filter(|value| *value > first && *value - first < 100)
        {
            end += 1 + digits(range);
            last = value;
        }
        let rest = &rest[end..];
        let rest = rest
            .strip_prefix(['v', 'V'])
            .map_or(rest, |revision| &revision[digits(revision)..]);
        rest.chars()
            .next()
            .is_none_or(|next| !next.is_alphanumeric())
            .then(|| (start, (first..=last).collect()))
    })
}

fn worded(title: &str) -> Option<(Vec<String>, u32)> {
    let mut words = tokens(title);
    let (index, episode) = words.iter().enumerate().skip(1).find_map(|(index, word)| {
        let episode = if EPISODE_WORDS.contains(&word.as_str()) {
            number(words.get(index + 1)?)?
        } else {
            number(word.strip_prefix("ep")?)?
        };
        Some((index, episode))
    })?;
    words.truncate(index);
    Some((words, episode))
}

pub(crate) fn absolute(raw_title: &str) -> Option<Absolute> {
    let title = without_leading_group(raw_title);
    let (words, episodes) = match dashed(title) {
        Some((start, episodes)) => (tokens(&title[..start]), episodes),
        None => worded(title).map(|(words, episode)| (words, vec![episode]))?,
    };
    (!words.is_empty()).then(|| Absolute {
        title: words.join(" "),
        episodes,
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    fn read(title: &str) -> Option<(String, Vec<u32>)> {
        absolute(title).map(|found| (found.title, found.episodes))
    }

    #[test]
    fn reads_dashed_and_worded_episode_numbers() {
        for (title, name, episodes) in [
            ("[Hentai] Oni Chichi - 01 [1080p]", "oni chichi", vec![1]),
            ("Oni Chichi - 02v2 (DVD 720x480)", "oni chichi", vec![2]),
            (
                "[Group] Series - 012-014 [1080p]",
                "series",
                vec![12, 13, 14],
            ),
            ("Oni.Chichi.Ep.03.1080p", "oni chichi", vec![3]),
            ("Oni Chichi Episode 4", "oni chichi", vec![4]),
            (
                "JK to Inkou Kyoushi 4 EP02 720p",
                "jk to inkou kyoushi 4",
                vec![2],
            ),
        ] {
            assert_eq!(read(title), Some((name.into(), episodes)), "{title}");
        }
    }

    #[test]
    fn ignores_years_titles_and_missing_names() {
        for title in [
            "Blade Runner - 2049 1080p",
            "Show - 01x 1080p",
            "Oni Chichi 2 1080p",
            "!! - 01 1080p",
            "Epic Story 2 1080p",
        ] {
            assert_eq!(read(title), None, "{title}");
        }
    }
}
