use super::{Embedded, isbn, year};
use anyhow::{Context, Result, ensure};
use base64::Engine;
use roxmltree::{Document, Node};
use std::{io::Read, path::Path};

const XML_LIMIT: u64 = 64 * 1024 * 1024;

fn read(path: &Path, format: &str) -> Result<Vec<u8>> {
    let mut bytes = Vec::new();
    if format == "fbz" {
        let mut archive = zip::ZipArchive::new(std::fs::File::open(path)?)?;
        let name = (0..archive.len())
            .filter_map(|index| Some(archive.name_for_index(index)?.ok()?.into_owned()))
            .find(|name| name.to_ascii_lowercase().ends_with(".fb2"))
            .context("FB2 archive is empty")?;
        let file = archive.by_name(&name)?;
        ensure!(file.size() <= XML_LIMIT, "Book file too large");
        file.take(XML_LIMIT + 1).read_to_end(&mut bytes)?;
    } else {
        std::fs::File::open(path)?
            .take(XML_LIMIT + 1)
            .read_to_end(&mut bytes)?;
    }
    ensure!(bytes.len() as u64 <= XML_LIMIT, "Book file too large");
    Ok(bytes)
}

pub(super) fn decode(bytes: &[u8]) -> String {
    if let Ok(text) = std::str::from_utf8(bytes) {
        return text.trim_start_matches('\u{feff}').to_owned();
    }
    let head = String::from_utf8_lossy(&bytes[..bytes.len().min(200)]).to_ascii_lowercase();
    let label = head
        .split("encoding=")
        .nth(1)
        .and_then(|rest| {
            rest.trim_start_matches(['"', '\''])
                .split(['"', '\''])
                .next()
        })
        .unwrap_or("windows-1251");
    let encoding =
        encoding_rs::Encoding::for_label(label.as_bytes()).unwrap_or(encoding_rs::WINDOWS_1251);
    encoding.decode(bytes).0.into_owned()
}

fn child<'a, 'input>(node: Node<'a, 'input>, name: &str) -> Option<Node<'a, 'input>> {
    node.children()
        .find(|child| child.is_element() && child.tag_name().name() == name)
}

fn text(node: Option<Node>) -> Option<String> {
    node.map(|node| {
        node.descendants()
            .filter(|descendant| descendant.is_text())
            .filter_map(|descendant| descendant.text())
            .collect::<Vec<_>>()
            .join(" ")
    })
}

pub(crate) fn source(path: &Path, format: &str) -> Result<String> {
    Ok(decode(&read(path, format)?))
}

pub(super) fn inspect(path: &Path, format: &str) -> Result<Embedded> {
    let source = decode(&read(path, format)?);
    let source = source
        .find("<?xml")
        .map(|start| {
            let end = source[start..]
                .find("?>")
                .map_or(start, |end| start + end + 2);
            format!("{}{}", &source[..start], &source[end..])
        })
        .unwrap_or(source);
    let document = Document::parse_with_options(
        &source,
        roxmltree::ParsingOptions {
            allow_dtd: true,
            ..Default::default()
        },
    )?;
    let root = document.root_element();
    let description = child(root, "description").context("FB2 description missing")?;
    let info = child(description, "title-info").context("FB2 title info missing")?;
    let mut embedded = Embedded::default();
    embedded.text("title", text(child(info, "book-title")));
    embedded.list(
        "authors",
        info.children()
            .filter(|node| node.is_element() && node.tag_name().name() == "author")
            .filter_map(|author| {
                let parts: Vec<String> = ["first-name", "middle-name", "last-name"]
                    .iter()
                    .filter_map(|part| text(child(author, part)))
                    .map(|part| part.trim().to_owned())
                    .filter(|part| !part.is_empty())
                    .collect();
                if parts.is_empty() {
                    text(child(author, "nickname"))
                } else {
                    Some(parts.join(" "))
                }
            })
            .collect(),
    );
    embedded.text("overview", text(child(info, "annotation")));
    embedded.text("language", text(child(info, "lang")));
    embedded.list(
        "genres",
        info.children()
            .filter(|node| node.is_element() && node.tag_name().name() == "genre")
            .filter_map(|genre| genre.text().map(|value| value.replace('_', " ")))
            .collect(),
    );
    if let Some(sequence) = child(info, "sequence") {
        embedded.text("series", sequence.attribute("name").map(str::to_owned));
        embedded.number(
            "volume",
            sequence
                .attribute("number")
                .and_then(|number| number.trim().parse().ok()),
        );
    }
    let published = child(description, "publish-info");
    embedded.text(
        "publisher",
        text(published.and_then(|node| child(node, "publisher"))),
    );
    embedded.integer(
        "year",
        text(published.and_then(|node| child(node, "year")))
            .or_else(|| text(child(info, "date")))
            .and_then(|value| year(&value)),
    );
    embedded.text(
        "isbn",
        text(published.and_then(|node| child(node, "isbn"))).and_then(|value| isbn(&value)),
    );
    let cover = child(info, "coverpage")
        .and_then(|page| child(page, "image"))
        .and_then(|image| {
            image
                .attributes()
                .find(|attribute| attribute.name() == "href")
                .map(|attribute| attribute.value().trim_start_matches('#').to_owned())
        });
    if let Some(cover) = cover
        && let Some(binary) = root.children().find(|node| {
            node.is_element()
                && node.tag_name().name() == "binary"
                && node.attribute("id") == Some(&cover)
        })
    {
        let data: String = binary
            .text()
            .unwrap_or_default()
            .chars()
            .filter(|character| !character.is_whitespace())
            .collect();
        embedded.cover = base64::engine::general_purpose::STANDARD.decode(data).ok();
    }
    Ok(embedded)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn title_info_sequence_and_cover_are_read_from_legacy_encodings() {
        let directory = tempfile::tempdir().unwrap();
        let path = directory.path().join("book.fb2");
        let document = "<?xml version=\"1.0\" encoding=\"windows-1251\"?>\n<FictionBook xmlns=\"http://www.gribuser.ru/xml/fictionbook/2.0\" xmlns:l=\"http://www.w3.org/1999/xlink\"><description><title-info><genre>sf_space</genre><author><first-name>Аркадий</first-name><last-name>Стругацкий</last-name></author><book-title>Пикник на обочине</book-title><annotation><p>Зона.</p></annotation><date>1972</date><coverpage><image l:href=\"#cover.jpg\"/></coverpage><lang>ru</lang><sequence name=\"Мир Полудня\" number=\"7\"/></title-info></description><body><section><p>Текст</p></section></body><binary id=\"cover.jpg\" content-type=\"image/jpeg\">/9j/4A==</binary></FictionBook>";
        std::fs::write(&path, encoding_rs::WINDOWS_1251.encode(document).0).unwrap();
        let embedded = inspect(&path, "fb2").unwrap();
        assert_eq!(
            serde_json::Value::Object(embedded.fields),
            serde_json::json!({"title":"Пикник на обочине","authors":["Аркадий Стругацкий"],"overview":"Зона.","language":"ru","genres":["sf space"],"series":"Мир Полудня","volume":7.0,"year":1972})
        );
        assert_eq!(embedded.cover, Some(vec![0xFF, 0xD8, 0xFF, 0xE0]));
    }
}
