use regex::Regex;
use serde_json::{Map, Value, json};
use std::{path::Path, sync::LazyLock};

static YEAR: LazyLock<Regex> =
    LazyLock::new(|| Regex::new(r"[(\[]\s*((?:1[5-9]|20)\d{2})\s*[)\]]").unwrap());
static TAGS: LazyLock<Regex> = LazyLock::new(|| {
    Regex::new(r"(?i)[(\[][^()\[\]]*(?:retail|digital|scan|c2c|epub|mobi|azw3?|pdf|cbz|cbr|webrip|ebook|english|german|deutsch|fixed|repack)[^()\[\]]*[)\]]").unwrap()
});
static VOLUME: LazyLock<Regex> = LazyLock::new(|| {
    Regex::new(r"(?i)^(?P<series>.*?)[\s._-]*(?:\b(?:v|vol\.?|volume|t|tome|band|book)\s*|#\s*)(?P<number>\d+(?:\.\d+)?)\b(?P<rest>.*)$").unwrap()
});
static TRAILING: LazyLock<Regex> =
    LazyLock::new(|| Regex::new(r"^(?P<series>.*\D)\s+(?P<number>\d{1,4}(?:\.\d+)?)$").unwrap());
static CALIBRE_ID: LazyLock<Regex> = LazyLock::new(|| Regex::new(r"\s*\(\d+\)$").unwrap());
static SERIES: LazyLock<Regex> = LazyLock::new(|| {
    Regex::new(r"^(?P<title>.*?)\s*\((?P<series>[^()]+?)\s*#\s*(?P<number>\d+(?:\.\d+)?)\)$")
        .unwrap()
});

fn stem(path: &Path) -> String {
    let name = path
        .file_name()
        .and_then(|name| name.to_str())
        .unwrap_or("Untitled");
    let lower = name.to_ascii_lowercase();
    let cut = if lower.ends_with(".fb2.zip") {
        name.len() - ".fb2.zip".len()
    } else {
        name.rfind('.').unwrap_or(name.len())
    };
    name[..cut].to_owned()
}

fn tidy(value: &str) -> String {
    value
        .replace('_', " ")
        .split_whitespace()
        .collect::<Vec<_>>()
        .join(" ")
        .trim_matches(|character: char| {
            character == '-' || character == '.' || character.is_whitespace()
        })
        .to_owned()
}

fn same(left: &str, right: &str) -> bool {
    tidy(left).eq_ignore_ascii_case(&tidy(right))
}

pub fn fields(root: &Path, path: &Path, kind: &str) -> Value {
    let mut fields = Map::new();
    let mut name = stem(path);
    if let Some(found) = YEAR.captures(&name) {
        fields.insert("year".into(), json!(found[1].parse::<u32>().unwrap()));
    }
    name = YEAR.replace_all(&name, " ").into_owned();
    name = TAGS.replace_all(&name, " ").into_owned();
    let name = tidy(&crate::books::languages::without_tags(&name));
    let folders: Vec<String> = path
        .parent()
        .and_then(|parent| parent.strip_prefix(root).ok())
        .map(|relative| {
            relative
                .components()
                .filter_map(|part| part.as_os_str().to_str())
                .map(|part| CALIBRE_ID.replace(part, "").into_owned())
                .collect()
        })
        .unwrap_or_default();
    let comics = matches!(kind, "comic" | "manga");
    if comics {
        let numbered = VOLUME.captures(&name).or_else(|| TRAILING.captures(&name));
        if let Some(found) = numbered.filter(|found| !tidy(&found["series"]).is_empty()) {
            fields.insert("series".into(), json!(tidy(&found["series"])));
            if let Ok(number) = found["number"].parse::<f64>() {
                fields.insert("volume".into(), json!(number));
            }
            let rest = found
                .name("rest")
                .map(|rest| tidy(rest.as_str()))
                .unwrap_or_default();
            fields.insert(
                "title".into(),
                json!(if rest.is_empty() { name.clone() } else { rest }),
            );
        } else {
            if let Some(series) = folders.last() {
                fields.insert("series".into(), json!(tidy(series)));
            }
            fields.insert("title".into(), json!(name));
        }
        return json!({"fields": fields});
    }
    let (title, author) = match name.split_once(" - ") {
        Some((left, right)) => {
            let parent = folders.last();
            if parent.is_some_and(|parent| same(parent, left))
                || folders.first().is_some_and(|first| same(first, right))
            {
                (tidy(left), Some(tidy(right)))
            } else {
                (tidy(right), Some(tidy(left)))
            }
        }
        None => {
            let author = match folders.as_slice() {
                [.., grand, parent] if same(parent, &name) => Some(tidy(grand)),
                [.., parent] if !same(parent, &name) => Some(tidy(parent)),
                _ => None,
            };
            (name.clone(), author)
        }
    };
    if let Some(found) = SERIES.captures(&title) {
        fields.insert("title".into(), json!(tidy(&found["title"])));
        fields.insert("series".into(), json!(tidy(&found["series"])));
        fields.insert(
            "volume".into(),
            json!(found["number"].parse::<f64>().unwrap_or(0.)),
        );
    } else {
        fields.insert("title".into(), json!(title));
    }
    if let Some(author) = author.filter(|author| !author.is_empty()) {
        fields.insert("authors".into(), json!([author]));
    }
    json!({"fields": fields})
}

#[cfg(test)]
mod tests {
    use super::*;

    fn parse(path: &str, kind: &str) -> Value {
        fields(
            Path::new("/library"),
            &Path::new("/library").join(path),
            kind,
        )["fields"]
            .clone()
    }

    #[test]
    fn books_read_author_title_and_series_from_names() {
        assert_eq!(
            parse("Frank Herbert - Dune (1965) (retail).epub", "book"),
            json!({"title":"Dune","authors":["Frank Herbert"],"year":1965})
        );
        assert_eq!(
            parse("Frank Herbert/Dune (12)/Dune - Frank Herbert.epub", "book"),
            json!({"title":"Dune","authors":["Frank Herbert"]})
        );
        assert_eq!(
            parse("Children of Dune (Dune #3).fb2.zip", "children"),
            json!({"title":"Children of Dune","series":"Dune","volume":3.0})
        );
        assert_eq!(
            parse("Ursula K. Le Guin/A Wizard of Earthsea.mobi", "book"),
            json!({"title":"A Wizard of Earthsea","authors":["Ursula K. Le Guin"]})
        );
        assert_eq!(
            parse(
                "Fantasy/Ursula K. Le Guin/A Wizard of Earthsea.mobi",
                "book"
            ),
            json!({"title":"A Wizard of Earthsea","authors":["Ursula K. Le Guin"]})
        );
        assert_eq!(
            parse("Frank Herbert/Dune/Dune.azw3", "book"),
            json!({"title":"Dune","authors":["Frank Herbert"]})
        );
        assert_eq!(
            parse(
                "J.R.R. Tolkien/The Hobbit (1937)/The Hobbit [de].epub",
                "book"
            ),
            json!({"title":"The Hobbit","authors":["J.R.R. Tolkien"],})
        );
    }

    #[test]
    fn comics_read_series_and_volume_numbers() {
        assert_eq!(
            parse("Akira/Akira v03 (1988) (Digital).cbz", "manga"),
            json!({"series":"Akira","volume":3.0,"title":"Akira v03","year":1988})
        );
        assert_eq!(
            parse("One Piece - Vol. 101.cbr", "manga"),
            json!({"series":"One Piece","volume":101.0,"title":"One Piece - Vol. 101"})
        );
        assert_eq!(
            parse("Saga/Saga #12 - The War.cb7", "comic"),
            json!({"series":"Saga","volume":12.0,"title":"The War"})
        );
        assert_eq!(
            parse("Watchmen/Watchmen 004.cbz", "comic"),
            json!({"series":"Watchmen","volume":4.0,"title":"Watchmen 004"})
        );
        assert_eq!(
            parse("Maus/Complete.pdf", "comic"),
            json!({"series":"Maus","title":"Complete"})
        );
    }
}
