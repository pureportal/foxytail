use super::{Embedded, archive};
use crate::AppState;
use anyhow::Result;
use roxmltree::Document;
use std::path::Path;

pub(super) async fn inspect(state: &AppState, path: &Path, format: &str) -> Result<Embedded> {
    let entries = archive::entries(state, path, format).await?;
    let mut embedded = Embedded::default();
    let pages = archive::pages(&entries);
    embedded.pages = Some(pages.len() as u64).filter(|count| *count > 0);
    embedded.cover = (!pages.is_empty()).then(Vec::new);
    embedded.page_names = pages;
    let info = entries
        .iter()
        .filter(|entry| entry.size > 0 && entry.size <= 1024 * 1024)
        .find(|entry| {
            entry
                .name
                .rsplit(['/', '\\'])
                .next()
                .is_some_and(|name| name.eq_ignore_ascii_case("comicinfo.xml"))
        });
    if let Some(info) = info {
        let bytes = archive::read(state, path, format, &info.name).await?;
        apply(&mut embedded, &super::fb2::decode(&bytes));
    }
    Ok(embedded)
}

fn apply(embedded: &mut Embedded, source: &str) {
    let Ok(document) = Document::parse(source) else {
        return;
    };
    let root = document.root_element();
    let value = |name: &str| {
        root.children()
            .find(|node| node.is_element() && node.tag_name().name().eq_ignore_ascii_case(name))
            .and_then(|node| node.text())
            .map(str::to_owned)
    };
    let list = |name: &str| {
        value(name)
            .map(|text| text.split(',').map(|part| part.trim().to_owned()).collect())
            .unwrap_or_default()
    };
    embedded.text("title", value("Title"));
    embedded.text("series", value("Series"));
    embedded.number(
        "volume",
        value("Number")
            .or_else(|| value("Volume"))
            .and_then(|number| number.trim().parse().ok()),
    );
    embedded.text("overview", value("Summary"));
    embedded.text("publisher", value("Publisher"));
    embedded.text("language", value("LanguageISO"));
    embedded.integer(
        "year",
        value("Year").and_then(|year| year.trim().parse().ok()),
    );
    let mut authors: Vec<String> = list("Writer");
    if authors.is_empty() {
        authors = list("Penciller");
    }
    embedded.list("authors", authors);
    embedded.list("genres", list("Genre"));
    if value("Manga").is_some_and(|manga| manga.eq_ignore_ascii_case("YesAndRightToLeft")) {
        embedded
            .fields
            .insert("reading_direction".into(), serde_json::json!("rtl"));
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn comic_info_describes_manga_volumes() {
        let mut embedded = Embedded::default();
        apply(
            &mut embedded,
            r#"<?xml version="1.0"?><ComicInfo><Title>The Highway</Title><Series>Akira</Series><Number>1</Number><Summary>Neo-Tokyo, 2019.</Summary><Year>1984</Year><Writer>Katsuhiro Otomo</Writer><Genre>Science Fiction, Action</Genre><Manga>YesAndRightToLeft</Manga></ComicInfo>"#,
        );
        assert_eq!(
            serde_json::Value::Object(embedded.fields),
            serde_json::json!({"title":"The Highway","series":"Akira","volume":1.0,"overview":"Neo-Tokyo, 2019.","year":1984,"authors":["Katsuhiro Otomo"],"genres":["Science Fiction","Action"],"reading_direction":"rtl"})
        );
    }
}
