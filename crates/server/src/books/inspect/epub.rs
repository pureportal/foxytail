use super::{Embedded, isbn, year};
use anyhow::{Context, Result, ensure};
use roxmltree::{Document, Node};
use std::{io::Read, path::Path};

const XML_LIMIT: u64 = 4 * 1024 * 1024;
const IMAGE_LIMIT: u64 = 16 * 1024 * 1024;

fn entry(archive: &mut zip::ZipArchive<std::fs::File>, name: &str, limit: u64) -> Result<Vec<u8>> {
    let file = archive.by_name(name)?;
    ensure!(file.size() <= limit, "EPUB entry too large");
    let mut bytes = Vec::new();
    file.take(limit + 1).read_to_end(&mut bytes)?;
    ensure!(bytes.len() as u64 <= limit, "EPUB entry too large");
    Ok(bytes)
}

fn text(node: Node) -> String {
    node.descendants()
        .filter(|descendant| descendant.is_text())
        .filter_map(|descendant| descendant.text())
        .collect()
}

fn local<'a, 'input>(
    parent: Node<'a, 'input>,
    name: &'a str,
) -> impl Iterator<Item = Node<'a, 'input>> {
    parent
        .children()
        .filter(move |child| child.is_element() && child.tag_name().name() == name)
}

fn resolve(base: &str, href: &str) -> String {
    let href = percent_decode(href.split('#').next().unwrap_or(href));
    let mut parts: Vec<&str> = base.split('/').filter(|part| !part.is_empty()).collect();
    for part in href.split('/') {
        match part {
            "" | "." => {}
            ".." => {
                parts.pop();
            }
            part => parts.push(part),
        }
    }
    parts.join("/")
}

fn percent_decode(value: &str) -> String {
    let bytes = value.as_bytes();
    let mut decoded = Vec::with_capacity(bytes.len());
    let mut index = 0;
    while index < bytes.len() {
        if bytes[index] == b'%'
            && index + 2 < bytes.len()
            && let Ok(byte) = u8::from_str_radix(&value[index + 1..index + 3], 16)
        {
            decoded.push(byte);
            index += 3;
        } else {
            decoded.push(bytes[index]);
            index += 1;
        }
    }
    String::from_utf8_lossy(&decoded).into_owned()
}

pub(crate) struct Chapter {
    pub title: Option<String>,
    pub markup: String,
}

fn label(node: Node) -> Option<String> {
    let title = text(node).split_whitespace().collect::<Vec<_>>().join(" ");
    (!title.is_empty()).then(|| title.chars().take(120).collect())
}

fn nav_titles(markup: &str, base: &str) -> Vec<(String, String)> {
    let Ok(document) = Document::parse(markup) else {
        return Vec::new();
    };
    let navs: Vec<Node> = document
        .descendants()
        .filter(|node| node.tag_name().name() == "nav")
        .collect();
    let toc = navs
        .iter()
        .find(|nav| {
            nav.attributes()
                .any(|attribute| attribute.name() == "type" && attribute.value().contains("toc"))
        })
        .or(navs.first());
    toc.map(|nav| {
        nav.descendants()
            .filter(|node| node.tag_name().name() == "a")
            .filter_map(|link| Some((resolve(base, link.attribute("href")?), label(link)?)))
            .collect()
    })
    .unwrap_or_default()
}

fn ncx_titles(markup: &str, base: &str) -> Vec<(String, String)> {
    let Ok(document) = Document::parse(markup) else {
        return Vec::new();
    };
    document
        .descendants()
        .filter(|node| node.tag_name().name() == "navPoint")
        .filter_map(|point| {
            let title = local(point, "navLabel").next().and_then(label)?;
            let source = local(point, "content").next()?.attribute("src")?;
            Some((resolve(base, source), title))
        })
        .collect()
}

fn directory(path: &str) -> &str {
    path.rsplit_once('/').map_or("", |(directory, _)| directory)
}

fn contents(
    archive: &mut zip::ZipArchive<std::fs::File>,
    base: &str,
    items: &[Node],
    spine: Node,
) -> Vec<(String, String)> {
    let nav = items.iter().find(|item| {
        item.attribute("properties")
            .is_some_and(|properties| properties.split_whitespace().any(|value| value == "nav"))
    });
    let ncx = spine
        .attribute("toc")
        .and_then(|id| items.iter().find(|item| item.attribute("id") == Some(id)));
    let read = |archive: &mut zip::ZipArchive<std::fs::File>, item: &Node| {
        let path = resolve(base, item.attribute("href")?);
        let markup = String::from_utf8(entry(archive, &path, XML_LIMIT).ok()?).ok()?;
        Some((markup, directory(&path).to_owned()))
    };
    if let Some((markup, location)) = nav.and_then(|item| read(archive, item)) {
        let titles = nav_titles(&markup, &location);
        if !titles.is_empty() {
            return titles;
        }
    }
    ncx.and_then(|item| read(archive, item))
        .map(|(markup, location)| ncx_titles(&markup, &location))
        .unwrap_or_default()
}

pub(crate) fn documents(path: &Path) -> Result<Vec<Chapter>> {
    let mut archive = zip::ZipArchive::new(std::fs::File::open(path)?)?;
    let container = String::from_utf8(entry(&mut archive, "META-INF/container.xml", XML_LIMIT)?)?;
    let container = Document::parse(&container)?;
    let opf_path = container
        .descendants()
        .find(|node| node.tag_name().name() == "rootfile")
        .and_then(|node| node.attribute("full-path"))
        .context("EPUB package missing")?
        .to_owned();
    let opf = String::from_utf8(entry(&mut archive, &opf_path, XML_LIMIT)?)?;
    let opf = Document::parse(&opf)?;
    let package = opf.root_element();
    let base = directory(&opf_path);
    let items: Vec<Node> = local(package, "manifest")
        .next()
        .map(|manifest| local(manifest, "item").collect())
        .unwrap_or_default();
    let spine = local(package, "spine")
        .next()
        .context("EPUB spine missing")?;
    let titles = contents(&mut archive, base, &items, spine);
    let mut documents = Vec::new();
    let mut total = 0;
    for reference in local(spine, "itemref").take(5000) {
        if reference.attribute("linear") == Some("no") {
            continue;
        }
        let Some(href) = reference.attribute("idref").and_then(|id| {
            items
                .iter()
                .find(|item| item.attribute("id") == Some(id))
                .and_then(|item| item.attribute("href"))
        }) else {
            continue;
        };
        let location = resolve(base, href);
        let bytes = entry(&mut archive, &location, XML_LIMIT)?;
        total += bytes.len();
        ensure!(total <= 64 * 1024 * 1024, "EPUB text too large");
        documents.push(Chapter {
            title: titles
                .iter()
                .find(|(target, _)| *target == location)
                .map(|(_, title)| title.clone()),
            markup: String::from_utf8_lossy(&bytes).into_owned(),
        });
    }
    Ok(documents)
}

pub(super) fn inspect(path: &Path) -> Result<Embedded> {
    let mut archive = zip::ZipArchive::new(std::fs::File::open(path)?)?;
    let container = String::from_utf8(entry(&mut archive, "META-INF/container.xml", XML_LIMIT)?)?;
    let container = Document::parse(&container)?;
    let opf_path = container
        .descendants()
        .find(|node| node.tag_name().name() == "rootfile")
        .and_then(|node| node.attribute("full-path"))
        .context("EPUB package missing")?
        .to_owned();
    let opf = String::from_utf8(entry(&mut archive, &opf_path, XML_LIMIT)?)?;
    let opf = Document::parse(&opf)?;
    let package = opf.root_element();
    let metadata = local(package, "metadata")
        .next()
        .context("EPUB metadata missing")?;
    let manifest = local(package, "manifest").next();
    let spine = local(package, "spine").next();
    let base = opf_path
        .rsplit_once('/')
        .map_or("", |(directory, _)| directory);
    let mut embedded = Embedded::default();
    embedded.text("title", local(metadata, "title").next().map(text));
    let creators: Vec<Node> = local(metadata, "creator").collect();
    let authors: Vec<String> = creators
        .iter()
        .filter(|creator| {
            let role = creator
                .attributes()
                .find(|attribute| attribute.name() == "role")
                .map(|attribute| attribute.value());
            let refined = metadata.children().any(|meta| {
                meta.attribute("property") == Some("role")
                    && meta
                        .attribute("refines")
                        .map(|value| value.trim_start_matches('#'))
                        == creator.attribute("id")
                    && text(meta).trim() != "aut"
            });
            role.is_none_or(|role| role == "aut") && !refined
        })
        .map(|creator| text(*creator))
        .collect();
    embedded.list("authors", authors);
    embedded.text("overview", local(metadata, "description").next().map(text));
    embedded.text("publisher", local(metadata, "publisher").next().map(text));
    embedded.text("language", local(metadata, "language").next().map(text));
    embedded.integer(
        "year",
        local(metadata, "date")
            .next()
            .and_then(|date| year(&text(date))),
    );
    embedded.text(
        "isbn",
        local(metadata, "identifier").find_map(|identifier| isbn(text(identifier).trim())),
    );
    embedded.list("genres", local(metadata, "subject").map(text).collect());
    let meta = |name: &str| {
        local(metadata, "meta")
            .find(|meta| meta.attribute("name") == Some(name))
            .and_then(|meta| meta.attribute("content"))
            .map(str::to_owned)
    };
    if let Some(series) = meta("calibre:series") {
        embedded.text("series", Some(series));
        embedded.number(
            "volume",
            meta("calibre:series_index").and_then(|index| index.parse().ok()),
        );
    } else if let Some(collection) = local(metadata, "meta")
        .find(|meta| meta.attribute("property") == Some("belongs-to-collection"))
    {
        embedded.text("series", Some(text(collection)));
        let id = collection.attribute("id");
        embedded.number(
            "volume",
            local(metadata, "meta")
                .find(|meta| {
                    meta.attribute("property") == Some("group-position")
                        && meta
                            .attribute("refines")
                            .map(|value| value.trim_start_matches('#'))
                            == id
                })
                .and_then(|meta| text(meta).trim().parse().ok()),
        );
    }
    if spine.and_then(|spine| spine.attribute("page-progression-direction")) == Some("rtl") {
        embedded
            .fields
            .insert("reading_direction".into(), serde_json::json!("rtl"));
    }
    let items: Vec<Node> = manifest
        .map(|manifest| local(manifest, "item").collect())
        .unwrap_or_default();
    let cover_id = meta("cover");
    let cover = items
        .iter()
        .find(|item| {
            item.attribute("properties").is_some_and(|properties| {
                properties
                    .split_whitespace()
                    .any(|value| value == "cover-image")
            })
        })
        .or_else(|| {
            items
                .iter()
                .find(|item| cover_id.is_some() && item.attribute("id") == cover_id.as_deref())
        })
        .or_else(|| {
            items.iter().find(|item| {
                item.attribute("media-type")
                    .is_some_and(|kind| kind.starts_with("image/"))
                    && [item.attribute("id"), item.attribute("href")]
                        .into_iter()
                        .flatten()
                        .any(|value| value.to_ascii_lowercase().contains("cover"))
            })
        })
        .filter(|item| {
            item.attribute("media-type")
                .is_some_and(|kind| kind.starts_with("image/"))
        })
        .and_then(|item| item.attribute("href"));
    if let Some(href) = cover {
        embedded.cover = entry(&mut archive, &resolve(base, href), IMAGE_LIMIT).ok();
    }
    Ok(embedded)
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::io::Write;

    fn sample(path: &Path, opf: &str) {
        let mut writer = zip::ZipWriter::new(std::fs::File::create(path).unwrap());
        let options = zip::write::SimpleFileOptions::default()
            .compression_method(zip::CompressionMethod::Stored);
        writer.start_file("mimetype", options).unwrap();
        writer.write_all(b"application/epub+zip").unwrap();
        writer
            .start_file("META-INF/container.xml", options)
            .unwrap();
        writer.write_all(br#"<?xml version="1.0"?><container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container"><rootfiles><rootfile full-path="OEBPS/content.opf" media-type="application/oebps-package+xml"/></rootfiles></container>"#).unwrap();
        writer.start_file("OEBPS/content.opf", options).unwrap();
        writer.write_all(opf.as_bytes()).unwrap();
        writer
            .start_file("OEBPS/images/cover art.jpg", options)
            .unwrap();
        writer.write_all(b"jpeg-bytes").unwrap();
        writer.finish().unwrap();
    }

    #[test]
    fn chapters_take_titles_from_the_table_of_contents() {
        let directory = tempfile::tempdir().unwrap();
        let path = directory.path().join("book.epub");
        let mut writer = zip::ZipWriter::new(std::fs::File::create(&path).unwrap());
        let options = zip::write::SimpleFileOptions::default()
            .compression_method(zip::CompressionMethod::Stored);
        let files = [
            (
                "META-INF/container.xml",
                r#"<?xml version="1.0"?><container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container"><rootfiles><rootfile full-path="OEBPS/content.opf"/></rootfiles></container>"#,
            ),
            (
                "OEBPS/content.opf",
                r#"<?xml version="1.0"?><package xmlns="http://www.idpf.org/2007/opf" version="3.0"><metadata/><manifest><item id="nav" href="nav.xhtml" properties="nav"/><item id="c1" href="text/one.xhtml"/><item id="c2" href="text/two%20b.xhtml"/></manifest><spine><itemref idref="c1"/><itemref idref="c2"/></spine></package>"#,
            ),
            (
                "OEBPS/nav.xhtml",
                r#"<?xml version="1.0"?><html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops"><body><nav epub:type="landmarks"><a href="text/two%20b.xhtml">Wrong</a></nav><nav epub:type="toc"><ol><li><a href="text/one.xhtml">  The   Beginning </a></li><li><a href="text/two%20b.xhtml#part">Second</a></li></ol></nav></body></html>"#,
            ),
            (
                "OEBPS/text/one.xhtml",
                "<html><body><p>One</p></body></html>",
            ),
            (
                "OEBPS/text/two b.xhtml",
                "<html><body><p>Two</p></body></html>",
            ),
        ];
        for (name, content) in files {
            writer.start_file(name, options).unwrap();
            writer.write_all(content.as_bytes()).unwrap();
        }
        writer.finish().unwrap();
        let chapters = documents(&path).unwrap();
        assert_eq!(
            chapters
                .iter()
                .map(|chapter| chapter.title.as_deref())
                .collect::<Vec<_>>(),
            [Some("The Beginning"), Some("Second")]
        );
    }

    #[test]
    fn package_metadata_series_direction_and_cover_are_read() {
        let directory = tempfile::tempdir().unwrap();
        let path = directory.path().join("dune.epub");
        sample(
            &path,
            r##"<?xml version="1.0"?>
<package xmlns="http://www.idpf.org/2007/opf" version="3.0">
  <metadata xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:opf="http://www.idpf.org/2007/opf">
    <dc:title>Dune</dc:title>
    <dc:creator id="a1">Frank Herbert</dc:creator>
    <dc:creator id="e1">Some Editor</dc:creator>
    <meta property="role" refines="#e1">edt</meta>
    <dc:description>&lt;p&gt;Spice &amp;amp; sand.&lt;/p&gt;</dc:description>
    <dc:language>en</dc:language>
    <dc:date>1965-08-01</dc:date>
    <dc:identifier opf:scheme="ISBN">978-0-441-17271-9</dc:identifier>
    <dc:subject>Science Fiction</dc:subject>
    <meta name="calibre:series" content="Dune"/>
    <meta name="calibre:series_index" content="1"/>
  </metadata>
  <manifest><item id="art" href="images/cover%20art.jpg" media-type="image/jpeg" properties="cover-image"/></manifest>
  <spine page-progression-direction="rtl"/>
</package>"##,
        );
        let embedded = inspect(&path).unwrap();
        assert_eq!(
            serde_json::Value::Object(embedded.fields),
            serde_json::json!({"title":"Dune","authors":["Frank Herbert"],"overview":"Spice & sand.","language":"en","year":1965,"isbn":"9780441172719","genres":["Science Fiction"],"series":"Dune","volume":1.0,"reading_direction":"rtl"})
        );
        assert_eq!(embedded.cover.as_deref(), Some(&b"jpeg-bytes"[..]));
    }
}
