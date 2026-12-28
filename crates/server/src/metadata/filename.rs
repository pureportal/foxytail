use serde_json::{Value, json};
use std::path::Path;

pub(crate) fn inspect(root: &Path, media: &Path, kind: &str) -> Value {
    let filename = media
        .file_stem()
        .and_then(|name| name.to_str())
        .unwrap_or("Untitled");
    let mut payload = json!({"fields":{"title":filename},"external_ids":{}});
    let entity = match kind {
        "movie" => "movie",
        "series" | "anime" => "tv",
        _ => return payload,
    };
    let directory = media
        .parent()
        .into_iter()
        .flat_map(Path::ancestors)
        .take_while(|path| path.starts_with(root))
        .filter_map(|path| path.file_name().and_then(|name| name.to_str()))
        .find_map(|name| tagged_title(name, entity));
    let Some((title, year, ids)) = directory.or_else(|| {
        (kind == "movie")
            .then(|| tagged_title(filename, entity))
            .flatten()
    }) else {
        if matches!(kind, "series" | "anime") {
            apply_untagged_series(root, media, kind, &mut payload);
        }
        return payload;
    };
    let field = if kind == "movie" {
        "title"
    } else {
        "series_title"
    };
    payload["fields"][field] = json!(title);
    if matches!(kind, "series" | "anime")
        && let Some(numbering) = crate::television::filename::parse(media, kind)
    {
        payload["fields"]["title"] = json!(format!("{title} — {}", episode_label(&numbering)));
    }
    if let Some(year) = year {
        payload["fields"]["year"] = json!(year);
    }
    payload["external_ids"] = ids;
    payload
}

fn episode_label(numbering: &crate::television::numbering::Numbering) -> String {
    let episodes = if numbering.season.is_some() {
        &numbering.episodes
    } else {
        &numbering.absolute
    };
    let numbers = episodes
        .iter()
        .map(|episode| format!("E{episode:02}"))
        .collect::<String>();
    match numbering.season {
        Some(season) => format!("S{season:02}{numbers}"),
        None => numbers,
    }
}

fn apply_untagged_series(root: &Path, media: &Path, kind: &str, payload: &mut Value) {
    let Some(numbering) = crate::television::filename::parse(media, kind) else {
        return;
    };
    let Some((title, year, anchor)) =
        folder_series(root, media).or_else(|| filename_series(root, media))
    else {
        return;
    };
    let label = episode_label(&numbering);
    payload["fields"]["title"] = json!(format!("{title} — {label}"));
    payload["fields"]["series_title"] = json!(title);
    if let Some(year) = year {
        payload["fields"]["year"] = json!(year);
    }
    payload["catalog"] = json!({"series_anchor":anchor});
}

fn folder_series(root: &Path, media: &Path) -> Option<(String, Option<u16>, String)> {
    let parent = media.parent()?;
    let directory = if season_folder(parent.file_name()?.to_str()?) {
        parent.parent()?
    } else {
        parent
    };
    if directory == root || !directory.starts_with(root) {
        return None;
    }
    let (title, year) = plain_title(directory.file_name()?.to_str()?)?;
    let anchor = crate::security::digest(&directory.to_string_lossy());
    Some((title, year, anchor))
}

fn filename_series(root: &Path, media: &Path) -> Option<(String, Option<u16>, String)> {
    let stem = media.file_stem()?.to_str()?;
    let name = stem[..season_marker(stem)?].replace(['.', '_'], " ");
    let (title, year) = plain_title(name.trim_end_matches([' ', '-']))?;
    let anchor = crate::security::digest(&format!(
        "{}/{}",
        root.to_string_lossy(),
        title.to_lowercase()
    ));
    Some((title, year, anchor))
}

fn season_folder(name: &str) -> bool {
    let name = name.trim().to_lowercase();
    if name == "specials" {
        return true;
    }
    let number = ["season", "staffel", "saison", "temporada", "stagione", "s"]
        .iter()
        .find_map(|word| name.strip_prefix(word))
        .map(str::trim);
    number.is_some_and(|value| {
        !value.is_empty() && value.len() <= 4 && value.bytes().all(|byte| byte.is_ascii_digit())
    })
}

fn season_marker(stem: &str) -> Option<usize> {
    let bytes = stem.as_bytes();
    (0..bytes.len()).find(|&start| {
        if !matches!(bytes[start], b'S' | b's')
            || (start > 0 && bytes[start - 1].is_ascii_alphanumeric())
        {
            return false;
        }
        let digits = bytes[start + 1..]
            .iter()
            .take_while(|byte| byte.is_ascii_digit())
            .count();
        let next = start + 1 + digits;
        digits > 0
            && matches!(bytes.get(next), Some(b'E' | b'e'))
            && bytes.get(next + 1).is_some_and(u8::is_ascii_digit)
    })
}

fn plain_title(name: &str) -> Option<(String, Option<u16>)> {
    let name = name.trim();
    let name = name
        .strip_prefix('[')
        .and_then(|rest| rest.split_once(']'))
        .map_or(name, |(_, rest)| rest.trim_start());
    let end = name.find('[').unwrap_or(name.len());
    named_title(&name[..end])
}

fn named_title(name: &str) -> Option<(String, Option<u16>)> {
    let mut title = name.trim();
    let mut year = None;
    if let Some(prefix) = title.strip_suffix(')')
        && let Some((text, number)) = prefix.rsplit_once(" (")
        && number.len() == 4
        && let Ok(parsed) = number.parse::<u16>()
        && parsed > 0
    {
        title = text.trim();
        year = Some(parsed);
    }
    if title.is_empty() || title.len() > 300 || title.chars().any(char::is_control) {
        return None;
    }
    Some((title.to_owned(), year))
}

pub(crate) fn release_title(title: &str) -> bool {
    title
        .to_ascii_lowercase()
        .split(|character: char| !character.is_ascii_alphanumeric())
        .any(|word| {
            matches!(
                word,
                "720p"
                    | "1080p"
                    | "2160p"
                    | "bluray"
                    | "webrip"
                    | "webdl"
                    | "x264"
                    | "x265"
                    | "h264"
                    | "h265"
            )
        })
}

fn tagged_title(name: &str, entity: &str) -> Option<(String, Option<u16>, Value)> {
    let mut ids = json!({});
    let mut title_end = name.len();
    for (tag, provider) in [("[tmdbid=", "tmdb"), ("[imdbid=", "imdb")] {
        if let Some((position, _)) = name.match_indices(tag).next() {
            let rest = &name[position + tag.len()..];
            let (id, _) = rest.split_once(']')?;
            let digits = if provider == "imdb" {
                id.strip_prefix("tt")?
            } else {
                id
            };
            if digits.is_empty()
                || digits.len() > 18
                || !digits.bytes().all(|byte| byte.is_ascii_digit())
                || digits.bytes().all(|byte| byte == b'0')
                || rest.contains(tag)
            {
                return None;
            }
            ids[format!("{provider}:{entity}")] = json!({"entity":entity,"id":id});
            title_end = title_end.min(position);
        }
    }
    if ids.as_object()?.is_empty() {
        return None;
    }
    let (title, year) = named_title(&name[..title_end])?;
    Some((title, year, ids))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn movie_identity_comes_from_tagged_directory() {
        let value = inspect(
            Path::new("media"),
            Path::new("media/Free Guy (2021) [tmdbid=550988] [imdbid=tt6264654]/movie.mkv"),
            "movie",
        );
        assert_eq!(value["fields"], json!({"title":"Free Guy","year":2021}));
        assert_eq!(
            value["external_ids"]["tmdb:movie"],
            json!({"entity":"movie","id":"550988"})
        );
        assert_eq!(value["external_ids"]["imdb:movie"]["id"], "tt6264654");
    }

    #[test]
    fn television_identity_survives_season_directories_without_replacing_episode_title() {
        for kind in ["series", "anime"] {
            let value = inspect(
                Path::new("media"),
                Path::new("media/Arcane (2021) [tmdbid=94605]/Season 01/S01E02.mkv"),
                kind,
            );
            assert_eq!(
                value["fields"],
                json!({"title":"Arcane — S01E02","series_title":"Arcane","year":2021})
            );
            assert_eq!(
                value["external_ids"]["tmdb:tv"],
                json!({"entity":"tv","id":"94605"})
            );
        }
    }

    #[test]
    fn untagged_series_come_from_folders_and_season_directories() {
        let root = Path::new("media");
        for path in [
            "media/Arcane (2021)/Season 01/Arcane S01E02.mkv",
            "media/Arcane (2021)/Staffel 1/S01E02.mkv",
            "media/Arcane (2021)/Arcane S01E02.mkv",
        ] {
            let value = inspect(root, Path::new(path), "series");
            assert_eq!(
                value["fields"],
                json!({"title":"Arcane — S01E02","series_title":"Arcane","year":2021}),
                "{path}"
            );
            assert_eq!(
                value["catalog"]["series_anchor"],
                crate::security::digest(&Path::new("media/Arcane (2021)").to_string_lossy()),
                "{path}"
            );
        }
        let anime = inspect(
            root,
            Path::new("media/[Group] Mirelle [1080p]/Mirelle - 012 [1080p].mkv"),
            "anime",
        );
        assert_eq!(anime["fields"]["series_title"], "Mirelle");
        assert_eq!(anime["fields"]["title"], "Mirelle — E12");
    }

    #[test]
    fn untagged_flat_files_group_by_their_filename_title() {
        let root = Path::new("media");
        let first = inspect(
            root,
            Path::new("media/Copper.Line.S01E02.1080p.mkv"),
            "series",
        );
        let second = inspect(root, Path::new("media/copper line - S02E01.mkv"), "series");
        let other = inspect(
            root,
            Path::new("media/Season 1/Other Show S01E01.mkv"),
            "series",
        );
        assert_eq!(first["fields"]["series_title"], "Copper Line");
        assert_eq!(second["fields"]["series_title"], "copper line");
        assert_eq!(first["catalog"], second["catalog"]);
        assert_eq!(other["fields"]["series_title"], "Other Show");
        assert_ne!(first["catalog"], other["catalog"]);
    }

    #[test]
    fn unnumbered_or_unnamed_files_stay_unmatched() {
        let root = Path::new("media");
        for path in [
            "media/Arcane/Trailer.mkv",
            "media/S01E02.mkv",
            "media/Season 1/S01E02.mkv",
        ] {
            let value = inspect(root, Path::new(path), "series");
            assert!(value["fields"]["series_title"].is_null(), "{path}");
            assert!(value["catalog"].is_null(), "{path}");
        }
        assert!(inspect(root, Path::new("media/Show/S01E01.mkv"), "movie")["catalog"].is_null());
        assert!(!season_folder("Seasoned"));
        assert!(season_folder("season 12"));
        assert!(season_folder("S02"));
    }

    #[test]
    fn tagged_movie_filenames_work_without_a_title_directory() {
        let value = inspect(
            Path::new("media"),
            Path::new("media/Free Guy (2021) [tmdbid=550988] - x265.mkv"),
            "movie",
        );
        assert_eq!(value["fields"]["title"], "Free Guy");
        assert_eq!(value["external_ids"]["tmdb:movie"]["id"], "550988");
    }

    #[test]
    fn invalid_or_outside_identifiers_are_not_imported() {
        for name in [
            "Movie [tmdbid=0]",
            "Movie [tmdbid=bad]",
            "Movie [tmdbid=1] [tmdbid=2]",
            "Movie [imdbid=123]",
            "[tmdbid=1]",
            "Movie",
        ] {
            assert!(tagged_title(name, "movie").is_none(), "{name}");
        }
        let root = Path::new("Other (2020) [tmdbid=1]/library");
        let value = inspect(root, &root.join("episode.mkv"), "series");
        assert_eq!(value["external_ids"], json!({}));
        assert!(value["fields"]["series_title"].is_null());
    }

    #[test]
    fn release_tags_are_distinguished_from_titles() {
        assert!(release_title(
            "Brightwater.2021.S01E01.German.2160p.BluRay.x265-GRP"
        ));
        assert!(release_title(
            "Fernway.S02E06.German.AC3.DL.1080p.BluRay.x265-GRP.mkv"
        ));
        assert!(!release_title("The Base Violence Necessary for Change"));
        assert!(!release_title("1917"));
    }
}
