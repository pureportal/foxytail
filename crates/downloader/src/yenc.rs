use anyhow::{Context, Result, ensure};

pub struct Part {
    pub received_bytes: u64,
    pub name: String,
    pub total: u64,
    pub begin: u64,
    pub end: u64,
    pub data: Vec<u8>,
}

fn field<'a>(line: &'a str, key: &str) -> Option<&'a str> {
    line.split_whitespace()
        .find_map(|word| word.strip_prefix(key))
}

pub fn decode(body: &[u8], maximum: u64) -> Result<Part> {
    let mut lines = body
        .split(|byte| *byte == b'\n')
        .map(|line| line.strip_suffix(b"\r").unwrap_or(line));
    let header = lines
        .find(|line| line.starts_with(b"=ybegin "))
        .context("Article has no yEnc header")?;
    let header = std::str::from_utf8(header).context("Non-UTF-8 filename")?;
    let name = header
        .split_once(" name=")
        .context("Missing yEnc filename")?
        .1
        .to_owned();
    crate::manifest::safe_filename(&name)?;
    let total: u64 = field(header, "size=")
        .context("Missing yEnc size")?
        .parse()?;
    ensure!(total > 0 && total <= maximum, "File exceeds download limit");
    let multipart = field(header, "part=").is_some();
    let (begin, end) = if multipart {
        let range = std::str::from_utf8(lines.next().context("Missing yEnc range")?)?;
        ensure!(range.starts_with("=ypart "), "Missing yEnc range");
        (
            field(range, "begin=")
                .context("Missing range start")?
                .parse()?,
            field(range, "end=").context("Missing range end")?.parse()?,
        )
    } else {
        (1, total)
    };
    ensure!(
        begin > 0 && end >= begin && end <= total && end - begin < 16 * 1024 * 1024,
        "Invalid yEnc range"
    );
    let mut data = Vec::with_capacity((end - begin + 1) as usize);
    let mut trailer = None;
    for line in lines {
        if line.starts_with(b"=yend ") {
            trailer = Some(std::str::from_utf8(line)?);
            break;
        }
        let mut bytes = line.iter().copied();
        while let Some(byte) = bytes.next() {
            let byte = if byte == b'=' {
                bytes
                    .next()
                    .context("Truncated yEnc escape")?
                    .wrapping_sub(64)
            } else {
                byte
            };
            data.push(byte.wrapping_sub(42));
            ensure!(
                data.len() as u64 <= end - begin + 1,
                "Article exceeds declared range"
            );
        }
    }
    let trailer = trailer.context("Truncated yEnc article")?;
    let size: usize = field(trailer, "size=")
        .context("Missing decoded size")?
        .parse()?;
    ensure!(
        size == data.len() && size as u64 == end - begin + 1,
        "Incorrect decoded size"
    );
    let checksum = field(trailer, if multipart { "pcrc32=" } else { "crc32=" })
        .context("Missing yEnc CRC32")?;
    ensure!(
        u32::from_str_radix(checksum, 16)? == crc32fast::hash(&data),
        "Article CRC32 mismatch"
    );
    Ok(Part {
        received_bytes: 0,
        name,
        total,
        begin,
        end,
        data,
    })
}
