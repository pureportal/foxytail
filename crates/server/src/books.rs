pub mod archive;
pub mod assistant;
pub mod catalog;
pub mod discover;
pub(crate) mod editions;
pub mod index;
pub mod inspect;
pub mod languages;
pub mod models;
pub mod reading;
pub(crate) mod release;
pub mod text;

use std::path::Path;

pub const KINDS: [&str; 4] = ["book", "children", "comic", "manga"];
const PREFERENCE: [&str; 16] = [
    "epub", "azw3", "mobi", "azw", "fb2", "fbz", "cbz", "cbr", "cb7", "cbt", "pdf", "djvu", "txt",
    "docx", "odt", "rtf",
];

pub fn is_book_kind(kind: &str) -> bool {
    KINDS.contains(&kind)
}

#[derive(Clone, Copy, PartialEq, Eq, Debug)]
pub enum Reader {
    Reflowable,
    Pdf,
    Pages,
    Download,
}

impl Reader {
    pub fn value(self) -> &'static str {
        match self {
            Self::Reflowable => "reflowable",
            Self::Pdf => "pdf",
            Self::Pages => "pages",
            Self::Download => "download",
        }
    }
}

pub fn format(path: &Path) -> Option<&'static str> {
    let name = path.file_name()?.to_str()?.to_ascii_lowercase();
    if name.ends_with(".fb2.zip") {
        return Some("fbz");
    }
    let extension = name.rsplit_once('.')?.1;
    Some(match extension {
        "epub" | "kepub" => "epub",
        "mobi" | "prc" => "mobi",
        "azw" => "azw",
        "azw3" => "azw3",
        "azw4" => "azw4",
        "kfx" => "kfx",
        "fb2" => "fb2",
        "fbz" => "fbz",
        "pdf" => "pdf",
        "cbz" => "cbz",
        "cbr" => "cbr",
        "cb7" => "cb7",
        "cbt" => "cbt",
        "djvu" | "djv" => "djvu",
        "txt" => "txt",
        "rtf" => "rtf",
        "docx" => "docx",
        "odt" => "odt",
        "lit" => "lit",
        "pdb" => "pdb",
        _ => return None,
    })
}

pub fn rank(format: &str) -> usize {
    PREFERENCE
        .iter()
        .position(|known| *known == format)
        .unwrap_or(PREFERENCE.len())
}

pub fn reader(format: &str) -> Reader {
    match format {
        "epub" | "mobi" | "azw" | "azw3" | "fb2" | "fbz" | "txt" => Reader::Reflowable,
        "pdf" => Reader::Pdf,
        "cbz" | "cbr" | "cb7" | "cbt" => Reader::Pages,
        _ => Reader::Download,
    }
}

pub fn mime(format: &str) -> &'static str {
    match format {
        "epub" => "application/epub+zip",
        "mobi" | "azw" | "azw3" | "azw4" | "kfx" => "application/x-mobipocket-ebook",
        "fb2" => "application/x-fictionbook+xml",
        "fbz" => "application/x-zip-compressed-fb2",
        "pdf" => "application/pdf",
        "cbz" => "application/vnd.comicbook+zip",
        "cbr" => "application/vnd.comicbook-rar",
        "cb7" => "application/x-cb7",
        "cbt" => "application/x-cbt",
        "djvu" => "image/vnd.djvu",
        "txt" => "text/plain; charset=utf-8",
        "rtf" => "application/rtf",
        "docx" => "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
        "odt" => "application/vnd.oasis.opendocument.text",
        _ => "application/octet-stream",
    }
}

pub fn signature_matches(format: &str, head: &[u8]) -> bool {
    match format {
        "epub" | "fbz" | "cbz" | "docx" | "odt" => head.starts_with(b"PK\x03\x04"),
        "pdf" => head.starts_with(b"%PDF"),
        "mobi" | "azw" | "azw3" | "azw4" => head
            .get(60..68)
            .is_some_and(|kind| matches!(kind, b"BOOKMOBI" | b"TEXtREAd")),
        "cbr" => head.starts_with(b"Rar!"),
        "cb7" => head.starts_with(&[b'7', b'z', 0xBC, 0xAF, 0x27, 0x1C]),
        "djvu" => head.starts_with(b"AT&TFORM"),
        "rtf" => head.starts_with(b"{\\rtf"),
        _ => !head.is_empty(),
    }
}

pub fn category(kind: &str, fields: &serde_json::Value) -> &'static str {
    match kind {
        "manga" => "manga",
        "comic" if fields["reading_direction"] == "rtl" => "manga",
        "comic" => "comic",
        "children" => "children",
        _ => "book",
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn known_book_files_map_to_formats_and_readers() {
        for (name, expected_format, expected_reader) in [
            ("Dune.epub", "epub", Reader::Reflowable),
            ("Dune.kepub", "epub", Reader::Reflowable),
            ("Dune.AZW3", "azw3", Reader::Reflowable),
            ("Dune.mobi", "mobi", Reader::Reflowable),
            ("Dune.prc", "mobi", Reader::Reflowable),
            ("Dune.fb2", "fb2", Reader::Reflowable),
            ("Dune.fb2.zip", "fbz", Reader::Reflowable),
            ("Dune.txt", "txt", Reader::Reflowable),
            ("Dune.pdf", "pdf", Reader::Pdf),
            ("Akira v01.cbz", "cbz", Reader::Pages),
            ("Akira v01.cbr", "cbr", Reader::Pages),
            ("Akira v01.cb7", "cb7", Reader::Pages),
            ("Akira v01.cbt", "cbt", Reader::Pages),
            ("Scan.djvu", "djvu", Reader::Download),
            ("Notes.docx", "docx", Reader::Download),
        ] {
            let found = format(Path::new(name)).unwrap();
            assert_eq!(found, expected_format, "{name}");
            assert_eq!(reader(found), expected_reader, "{name}");
        }
        assert_eq!(format(Path::new("cover.jpg")), None);
        assert_eq!(format(Path::new("archive.zip")), None);
    }
}
