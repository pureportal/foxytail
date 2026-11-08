mod comic;
pub(crate) mod epub;
pub(crate) mod fb2;
mod filename;
mod mobi;
mod pdf;

use super::{archive, reader};
use crate::AppState;
use anyhow::Result;
use serde_json::{Map, Value, json};
use std::path::Path;

pub use filename::fields as filename_fields;

const COVER_LIMIT: u64 = 16 * 1024 * 1024;

#[derive(Default)]
pub struct Embedded {
    pub fields: Map<String, Value>,
    pub cover: Option<Vec<u8>>,
    pub pages: Option<u64>,
    pub page_names: Vec<String>,
}

impl Embedded {
    fn text(&mut self, field: &str, value: Option<String>) {
        if let Some(value) = value
            .map(|value| clean(&value))
            .filter(|value| !value.is_empty())
        {
            self.fields.insert(field.into(), json!(value));
        }
    }

    fn list(&mut self, field: &str, values: Vec<String>) {
        let mut unique: Vec<String> = Vec::new();
        for value in values.iter().map(|value| clean(value)) {
            if !value.is_empty()
                && !unique
                    .iter()
                    .any(|known| known.eq_ignore_ascii_case(&value))
            {
                unique.push(value);
            }
        }
        if !unique.is_empty() {
            self.fields.insert(field.into(), json!(unique));
        }
    }

    fn number(&mut self, field: &str, value: Option<f64>) {
        if let Some(value) = value.filter(|value| value.is_finite() && *value >= 0.) {
            self.fields.insert(field.into(), json!(value));
        }
    }

    fn integer(&mut self, field: &str, value: Option<i64>) {
        if let Some(value) = value.filter(|value| *value > 0) {
            self.fields.insert(field.into(), json!(value));
        }
    }
}

pub(crate) fn clean(value: &str) -> String {
    let mut text = String::with_capacity(value.len());
    let mut inside = false;
    for character in value.chars() {
        match character {
            '<' => inside = true,
            '>' if inside => {
                inside = false;
                text.push(' ');
            }
            _ if !inside => text.push(character),
            _ => {}
        }
    }
    text.replace("&amp;", "&")
        .replace("&lt;", "<")
        .replace("&gt;", ">")
        .replace("&quot;", "\"")
        .replace("&#39;", "'")
        .replace("&nbsp;", " ")
        .split_whitespace()
        .collect::<Vec<_>>()
        .join(" ")
}

pub(super) fn year(value: &str) -> Option<i64> {
    let digits: String = value
        .trim()
        .chars()
        .take_while(char::is_ascii_digit)
        .collect();
    (digits.len() == 4)
        .then(|| digits.parse::<i64>().ok())
        .flatten()
        .filter(|year| (1000..=9999).contains(year))
}

pub(super) fn isbn(value: &str) -> Option<String> {
    let digits: String = value
        .trim_start_matches("urn:isbn:")
        .chars()
        .filter(|character| character.is_ascii_digit() || *character == 'X' || *character == 'x')
        .collect();
    matches!(digits.len(), 10 | 13).then(|| digits.to_uppercase())
}

fn read_embedded(path: &Path, format: &str) -> Result<Embedded> {
    match format {
        "epub" => epub::inspect(path),
        "mobi" | "azw" | "azw3" => mobi::inspect(path),
        "fb2" | "fbz" => fb2::inspect(path, format),
        "pdf" => pdf::inspect(path),
        _ => Ok(Embedded::default()),
    }
}

pub async fn embedded(state: &AppState, path: &Path, format: &str) -> Result<Embedded> {
    if reader(format) == super::Reader::Pages {
        return comic::inspect(state, path, format).await;
    }
    let path = path.to_owned();
    let format = format.to_owned();
    tokio::task::spawn_blocking(move || read_embedded(&path, &format)).await?
}

pub async fn cover(state: &AppState, path: &Path, format: &str) -> Result<Option<Vec<u8>>> {
    let cover = if reader(format) == super::Reader::Pages {
        let entries = archive::entries(state, path, format).await?;
        match archive::pages(&entries).first() {
            Some(first) => Some(archive::read(state, path, format, first).await?),
            None => None,
        }
    } else {
        embedded(state, path, format).await?.cover
    };
    Ok(cover.filter(|bytes| !bytes.is_empty() && bytes.len() as u64 <= COVER_LIMIT))
}
