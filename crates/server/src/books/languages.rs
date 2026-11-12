use crate::integrations::indexer::release_name::language_code;
use regex::Regex;
use serde_json::{Map, Value};
use std::{path::Path, sync::LazyLock};

const REQUEST_LIMIT: usize = 8;

static BRACKETED: LazyLock<Regex> =
    LazyLock::new(|| Regex::new(r"[(\[]\s*([A-Za-z]{2,10})\s*[)\]]").unwrap());

fn stem(path: &Path) -> &str {
    let name = path
        .file_name()
        .and_then(|name| name.to_str())
        .unwrap_or("");
    let lower = name.to_ascii_lowercase();
    if lower.ends_with(".fb2.zip") {
        return &name[..name.len() - ".fb2.zip".len()];
    }
    name.rsplit_once('.').map_or(name, |(stem, _)| stem)
}

pub fn without_tags(name: &str) -> String {
    BRACKETED
        .replace_all(name, |captures: &regex::Captures<'_>| {
            if language_code(&captures[1]).is_some() {
                " ".to_owned()
            } else {
                captures[0].to_owned()
            }
        })
        .into_owned()
}

fn from_name(path: &Path) -> Option<&'static str> {
    let stem = stem(path);
    BRACKETED
        .captures_iter(stem)
        .find_map(|captures| language_code(&captures[1]))
}

pub fn of_file(path: &Path, embedded: &Map<String, Value>) -> Option<&'static str> {
    from_name(path).or_else(|| {
        embedded
            .get("language")
            .and_then(Value::as_str)
            .and_then(language_code)
    })
}

pub fn requested(values: &[String]) -> Option<Vec<String>> {
    let mut languages: Vec<String> = Vec::new();
    for value in values {
        let code =
            language_code(value).filter(|code| *code == value.trim().to_ascii_lowercase())?;
        if !languages.iter().any(|known| known == code) {
            languages.push(code.to_owned());
        }
    }
    (languages.len() <= REQUEST_LIMIT).then_some(languages)
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn languages_are_read_from_name_tags_before_embedded_metadata() {
        assert_eq!(from_name(Path::new("The Hobbit [de].epub")), Some("de"));
        assert_eq!(from_name(Path::new("The Hobbit (German).mobi")), Some("de"));
        assert_eq!(from_name(Path::new("The Hobbit [en].fb2.zip")), Some("en"));
        assert_eq!(from_name(Path::new("Dr.No.epub")), None);
        assert_eq!(from_name(Path::new("The Hobbit (1937).epub")), None);
        assert_eq!(from_name(Path::new("Akira [Digital].cbz")), None);
        let embedded = json!({"language": "ger"});
        assert_eq!(
            of_file(Path::new("Der Hobbit.epub"), embedded.as_object().unwrap()),
            Some("de")
        );
        assert_eq!(
            of_file(
                Path::new("The Hobbit [en].epub"),
                embedded.as_object().unwrap()
            ),
            Some("en")
        );
        assert_eq!(
            without_tags("The Hobbit [de] (Digital)"),
            "The Hobbit   (Digital)"
        );
        assert_eq!(without_tags("Dr. No"), "Dr. No");
    }

    #[test]
    fn requested_languages_are_two_letter_codes_without_duplicates() {
        assert_eq!(
            requested(&["de".into(), "en".into(), "de".into()]),
            Some(vec!["de".to_owned(), "en".to_owned()])
        );
        assert_eq!(requested(&["german".into()]), None);
        assert_eq!(requested(&["xx".into()]), None);
        assert_eq!(requested(&[]), Some(Vec::new()));
        let many: Vec<String> = ["en", "de", "fr", "es", "it", "pt", "ru", "ja", "ko"]
            .map(String::from)
            .to_vec();
        assert_eq!(requested(&many), None);
    }
}
