use crate::television::{filename, numbering::Numbering};
use std::path::Path;

const SEASON_WORDS: &[&str] = &["season", "staffel", "saison", "temporada"];
const EPISODE_WORDS: &[&str] = &["episode", "ep", "folge", "episodio", "capitulo"];

fn words(name: &str) -> Vec<String> {
    name.split(|character: char| !character.is_alphanumeric())
        .filter(|word| !word.is_empty())
        .map(str::to_lowercase)
        .collect()
}

fn small_number(value: &str) -> Option<u32> {
    (!value.is_empty() && value.len() <= 4 && value.bytes().all(|byte| byte.is_ascii_digit()))
        .then(|| value.parse().ok())
        .flatten()
}

fn folder_season(name: &str) -> Option<u32> {
    let words = words(name);
    words.iter().enumerate().find_map(|(index, word)| {
        if SEASON_WORDS.contains(&word.as_str()) {
            return small_number(words.get(index + 1)?);
        }
        small_number(word.strip_prefix('s')?)
    })
}

fn year_like(value: u32) -> bool {
    (1900..=2100).contains(&value)
}

fn word_numbered(stem: &str) -> Option<u32> {
    let words = words(stem);
    words.iter().enumerate().find_map(|(index, word)| {
        if EPISODE_WORDS.contains(&word.as_str()) {
            return small_number(words.get(index + 1)?);
        }
        word.strip_prefix("ep")
            .or_else(|| word.strip_prefix('e'))
            .and_then(small_number)
    })
}

fn dash_numbered(stem: &str) -> Option<u32> {
    stem.match_indices(" - ").find_map(|(start, _)| {
        let rest = &stem[start + 3..];
        let digits = rest.bytes().take_while(u8::is_ascii_digit).count();
        let boundary = rest[digits..]
            .chars()
            .next()
            .is_none_or(|next| !next.is_alphanumeric());
        (boundary).then(|| small_number(&rest[..digits])).flatten()
    })
}

fn bracket_numbered(stem: &str) -> Option<u32> {
    stem.split('[')
        .skip(1)
        .filter_map(|part| small_number(part.split_once(']')?.0))
        .filter(|number| !year_like(*number))
        .last()
}

fn scene_number(stem: &str, season: u32) -> Option<u32> {
    words(stem).iter().find_map(|word| {
        if !(3..=4).contains(&word.len()) || !word.bytes().all(|byte| byte.is_ascii_digit()) {
            return None;
        }
        let (prefix, episode) = word.split_at(word.len() - 2);
        (prefix.parse::<u32>().ok()? == season)
            .then(|| episode.parse().ok())
            .flatten()
    })
}

fn leading_number(stem: &str) -> Option<u32> {
    let digits = stem.bytes().take_while(u8::is_ascii_digit).count();
    let separated = stem[digits..]
        .chars()
        .next()
        .is_some_and(|next| !next.is_alphanumeric());
    if !separated {
        return None;
    }
    small_number(&stem[..digits]).filter(|number| !year_like(*number))
}

pub(super) fn from_path(
    relative: &Path,
    kind: &str,
    fallback_season: Option<u32>,
) -> Option<Numbering> {
    if let Some(found) = filename::parse(relative, kind) {
        return Some(found);
    }
    let season = relative
        .parent()
        .into_iter()
        .flat_map(Path::ancestors)
        .filter_map(|folder| folder.file_name()?.to_str())
        .find_map(folder_season)
        .or(fallback_season)?;
    let stem = relative.file_stem()?.to_str()?;
    let episode = word_numbered(stem)
        .or_else(|| scene_number(stem, season))
        .or_else(|| dash_numbered(stem))
        .or_else(|| bracket_numbered(stem))
        .or_else(|| leading_number(stem))
        .filter(|episode| *episode > 0)?;
    Some(Numbering {
        season: Some(season as i32),
        episodes: vec![episode as i32],
        absolute: Vec::new(),
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    fn read(path: &str, fallback: Option<u32>) -> Option<(Option<i32>, Vec<i32>)> {
        from_path(Path::new(path), "series", fallback).map(|found| (found.season, found.episodes))
    }

    #[test]
    fn explicit_markers_win_over_every_other_hint() {
        assert_eq!(
            read("Season 9/Show.S01E02E03.mkv", Some(4)),
            Some((Some(1), vec![2, 3]))
        );
        assert_eq!(read("Show.1x05.mkv", None), Some((Some(1), vec![5])));
        assert_eq!(
            read("Show.S02E01-E03.mkv", None),
            Some((Some(2), vec![1, 2, 3]))
        );
    }

    #[test]
    fn folders_and_the_selected_pack_give_bare_files_their_season() {
        for (path, fallback, season, episode) in [
            ("Season 2/05 - The Title.mkv", None, 2, 5),
            ("Staffel 3/Folge 7.mkv", None, 3, 7),
            ("Show.S04.1080p/E09.mkv", None, 4, 9),
            ("Episode 12.mkv", Some(1), 1, 12),
            ("Ep03.mkv", Some(1), 1, 3),
            ("07. A Title.mkv", Some(2), 2, 7),
            ("[Group] Show - 11 [1080p].mkv", Some(1), 1, 11),
            (
                "[LinRip] Tate no Yuusha no Nariagari S4 [BDRip 1080p HEVC-10bit FLAC][07].mkv",
                Some(4),
                4,
                7,
            ),
            ("one.step.beyond.103.dvdrip.xvid-ositv.avi", Some(1), 1, 3),
            ("show.1204.hdtv.x264-grp.mkv", Some(12), 12, 4),
        ] {
            assert_eq!(
                read(path, fallback),
                Some((Some(season), vec![episode])),
                "{path}"
            );
        }
    }

    #[test]
    fn numbers_that_are_not_episodes_are_not_guessed() {
        assert_eq!(read("05 - The Title.mkv", None), None);
        assert_eq!(read("Featurette.mkv", Some(1)), None);
        assert_eq!(read("one.step.beyond.203.dvdrip.avi", Some(1)), None);
        assert_eq!(read("Movie.1959.dvdrip.avi", Some(1)), None);
        assert_eq!(read("2019 Recap.mkv", Some(1)), None);
        assert_eq!(read("1080p.mkv", Some(1)), None);
        assert_eq!(read("Epic Finale.mkv", Some(1)), None);
        assert_eq!(read("Ep00.mkv", Some(1)), None);
        assert_eq!(read("[Group] Show [2019].mkv", Some(1)), None);
        assert_eq!(read("[Group] Show [1080p].mkv", Some(1)), None);
    }

    #[test]
    fn folder_names_do_not_mistake_words_for_seasons() {
        assert_eq!(folder_season("Specials"), None);
        assert_eq!(folder_season("Season 02"), Some(2));
        assert_eq!(folder_season("S03"), Some(3));
        assert_eq!(folder_season("Show.S11.German"), Some(11));
    }
}
