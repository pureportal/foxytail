use super::{fixtures, *};
use std::io::Write;

fn epub(path: &std::path::Path, title: &str, author: &str) {
    let package = format!(
        r#"<?xml version="1.0"?><package xmlns="http://www.idpf.org/2007/opf" version="3.0" unique-identifier="id"><metadata xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:identifier id="id">urn:uuid:catalog-book</dc:identifier><dc:title>{title}</dc:title><dc:creator>{author}</dc:creator><dc:language>en</dc:language></metadata><manifest><item id="one" href="one.xhtml" media-type="application/xhtml+xml"/></manifest><spine><itemref idref="one"/></spine></package>"#
    );
    let mut writer = zip::ZipWriter::new(std::fs::File::create(path).unwrap());
    let options =
        zip::write::SimpleFileOptions::default().compression_method(zip::CompressionMethod::Stored);
    for (name, bytes) in [
        ("mimetype", &b"application/epub+zip"[..]),
        ("META-INF/container.xml", br#"<?xml version="1.0"?><container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container"><rootfiles><rootfile full-path="content.opf" media-type="application/oebps-package+xml"/></rootfiles></container>"#),
        ("content.opf", package.as_bytes()),
        ("one.xhtml", br#"<?xml version="1.0"?><html xmlns="http://www.w3.org/1999/xhtml"><head><title>One</title></head><body><p>One.</p></body></html>"#),
    ] {
        writer.start_file(name, options).unwrap();
        writer.write_all(bytes).unwrap();
    }
    writer.finish().unwrap();
}

pub(super) async fn verify(state: &AppState, identity: &auth::Identity, root: &std::path::Path) {
    eprintln!("Catalog coverage: book request relinks after its library is replaced");
    let first = root.join("books");
    tokio::fs::create_dir_all(&first).await.unwrap();
    epub(
        &first.join("Catalog Book.epub"),
        "Catalog Book",
        "Writer, Ada",
    );
    let library = fixtures::library(state, &first, "book").await;
    jobs::scan_library(state, library).await.unwrap();
    let input = creation::ResolvedRequest {
        title: "Catalog Book".into(),
        kind: "book".into(),
        protected: false,
        scope: RequestScope::Title,
        source: Some(fixtures::source(
            "openlibrary",
            "work",
            "OL1W",
            json!({"title":"Catalog Book","author":"Ada Writer"}),
        )),
        episodes: Vec::new(),
        languages: Vec::new(),
        resolution: None,
        upgrade_files: Vec::new(),
    };
    let created = creation::create(state, identity, &input).await.unwrap();
    assert_eq!(created.status, "available");
    let second = root.join("replacement");
    tokio::fs::rename(&first, &second).await.unwrap();
    jobs::scan_library(state, library).await.unwrap();
    crate::requests::coverage::library(state, library)
        .await
        .unwrap();
    assert_eq!(
        fixtures::status(state, created.id).await,
        (
            "needs_attention".into(),
            Some("catalog_media_unavailable".into())
        )
    );
    let replacement = fixtures::library(state, &second, "book").await;
    jobs::scan_library(state, replacement).await.unwrap();
    crate::requests::coverage::library(state, replacement)
        .await
        .unwrap();
    assert_eq!(fixtures::status(state, created.id).await.0, "available");
}
