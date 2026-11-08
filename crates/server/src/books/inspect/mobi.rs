use super::{Embedded, isbn, year};
use anyhow::{Context, Result, ensure};
use std::{io::Read, path::Path};

const FILE_LIMIT: u64 = 256 * 1024 * 1024;

fn u16_at(bytes: &[u8], offset: usize) -> Option<usize> {
    Some(u16::from_be_bytes(bytes.get(offset..offset + 2)?.try_into().ok()?) as usize)
}

fn u32_at(bytes: &[u8], offset: usize) -> Option<usize> {
    Some(u32::from_be_bytes(bytes.get(offset..offset + 4)?.try_into().ok()?) as usize)
}

struct Records<'a> {
    bytes: &'a [u8],
    offsets: Vec<usize>,
}

impl<'a> Records<'a> {
    fn parse(bytes: &'a [u8]) -> Result<Self> {
        ensure!(bytes.len() >= 78, "Invalid PalmDB header");
        let count = u16_at(bytes, 76).context("Invalid PalmDB header")?;
        let offsets = (0..count)
            .map(|index| u32_at(bytes, 78 + index * 8).context("Invalid record list"))
            .collect::<Result<Vec<_>>>()?;
        Ok(Self { bytes, offsets })
    }

    fn get(&self, index: usize) -> Option<&'a [u8]> {
        let start = *self.offsets.get(index)?;
        let end = self
            .offsets
            .get(index + 1)
            .copied()
            .unwrap_or(self.bytes.len());
        self.bytes.get(start..end)
    }
}

fn decode(bytes: &[u8], encoding: usize) -> String {
    if encoding == 1252 {
        encoding_rs::WINDOWS_1252.decode(bytes).0.into_owned()
    } else {
        String::from_utf8_lossy(bytes).into_owned()
    }
}

pub(super) fn inspect(path: &Path) -> Result<Embedded> {
    let mut bytes = Vec::new();
    std::fs::File::open(path)?
        .take(FILE_LIMIT + 1)
        .read_to_end(&mut bytes)?;
    ensure!(bytes.len() as u64 <= FILE_LIMIT, "Book file too large");
    parse(&bytes)
}

fn parse(bytes: &[u8]) -> Result<Embedded> {
    let records = Records::parse(bytes)?;
    let header = records.get(0).context("Missing MOBI header")?;
    ensure!(header.get(16..20) == Some(b"MOBI"), "Not a MOBI book");
    let length = u32_at(header, 20).context("Invalid MOBI header")?;
    let encoding = u32_at(header, 28).unwrap_or(65001);
    let mut embedded = Embedded::default();
    if let (Some(offset), Some(size)) = (u32_at(header, 84), u32_at(header, 88))
        && let Some(name) = header.get(offset..offset + size)
    {
        embedded.text("title", Some(decode(name, encoding)));
    }
    let first_image = u32_at(header, 108);
    let has_exth = u32_at(header, 128).is_some_and(|flags| flags & 0x40 != 0);
    let mut cover = None;
    if has_exth
        && let Some(exth) = header.get(16 + length..)
        && exth.get(0..4) == Some(b"EXTH")
    {
        let count = u32_at(exth, 8).unwrap_or(0);
        let mut offset = 12;
        let mut authors = Vec::new();
        let mut subjects = Vec::new();
        for _ in 0..count.min(4096) {
            let (Some(kind), Some(size)) = (u32_at(exth, offset), u32_at(exth, offset + 4)) else {
                break;
            };
            if size < 8 {
                break;
            }
            let Some(data) = exth.get(offset + 8..offset + size) else {
                break;
            };
            let value = decode(data, encoding);
            match kind {
                100 => authors.push(value),
                101 => embedded.text("publisher", Some(value)),
                103 => embedded.text("overview", Some(value)),
                104 => embedded.text("isbn", isbn(&value)),
                105 => subjects.push(value),
                106 => embedded.integer("year", year(&value)),
                201 => cover = u32_at(data, 0),
                503 => embedded.text("title", Some(value)),
                524 => embedded.text("language", Some(value)),
                527 if value.trim() == "rtl" => {
                    embedded
                        .fields
                        .insert("reading_direction".into(), serde_json::json!("rtl"));
                }
                _ => {}
            }
            offset += size;
        }
        embedded.list("authors", authors);
        embedded.list("genres", subjects);
    }
    if let (Some(first), Some(cover)) = (first_image, cover)
        && let Some(image) = records.get(first + cover)
        && (image.starts_with(&[0xFF, 0xD8]) || image.starts_with(b"\x89PNG"))
    {
        embedded.cover = Some(image.to_vec());
    }
    Ok(embedded)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn exth(records: &[(u32, &[u8])]) -> Vec<u8> {
        let mut body = Vec::new();
        for (kind, data) in records {
            body.extend_from_slice(&kind.to_be_bytes());
            body.extend_from_slice(&((data.len() + 8) as u32).to_be_bytes());
            body.extend_from_slice(data);
        }
        let mut header = b"EXTH".to_vec();
        header.extend_from_slice(&((body.len() + 12) as u32).to_be_bytes());
        header.extend_from_slice(&(records.len() as u32).to_be_bytes());
        header.extend_from_slice(&body);
        header
    }

    #[test]
    fn exth_records_provide_metadata_and_cover() {
        let title = b"Original Name";
        let mut record0 = vec![0u8; 16];
        let mut mobi = vec![0u8; 232];
        mobi[0..4].copy_from_slice(b"MOBI");
        mobi[4..8].copy_from_slice(&232u32.to_be_bytes());
        mobi[12..16].copy_from_slice(&65001u32.to_be_bytes());
        mobi[92..96].copy_from_slice(&1u32.to_be_bytes());
        mobi[112..116].copy_from_slice(&0x40u32.to_be_bytes());
        record0.extend_from_slice(&mobi);
        record0.extend_from_slice(&exth(&[
            (100, b"Ursula K. Le Guin"),
            (101, b"Parnassus"),
            (104, b"978-0-553-38304-1"),
            (106, b"1968-11-01"),
            (201, &0u32.to_be_bytes()),
            (503, b"A Wizard of Earthsea"),
            (524, b"en"),
        ]));
        let name_offset = record0.len();
        record0.extend_from_slice(title);
        record0[16 + 68..16 + 72].copy_from_slice(&(name_offset as u32).to_be_bytes());
        record0[16 + 72..16 + 76].copy_from_slice(&(title.len() as u32).to_be_bytes());
        let image = [0xFF, 0xD8, 0xFF, 0xE0, 1, 2, 3];
        let mut file = vec![0u8; 78];
        file[76..78].copy_from_slice(&2u16.to_be_bytes());
        let start = 78 + 16;
        file.extend_from_slice(&(start as u32).to_be_bytes());
        file.extend_from_slice(&[0; 4]);
        file.extend_from_slice(&((start + record0.len()) as u32).to_be_bytes());
        file.extend_from_slice(&[0; 4]);
        file.extend_from_slice(&record0);
        file.extend_from_slice(&image);
        let embedded = parse(&file).unwrap();
        assert_eq!(
            serde_json::Value::Object(embedded.fields),
            serde_json::json!({"title":"A Wizard of Earthsea","publisher":"Parnassus","isbn":"9780553383041","year":1968,"language":"en","authors":["Ursula K. Le Guin"]})
        );
        assert_eq!(embedded.cover.as_deref(), Some(&image[..]));
    }
}
