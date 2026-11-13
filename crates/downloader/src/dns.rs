use anyhow::{Context, Result, ensure};
use std::net::Ipv4Addr;

pub(crate) fn query(id: u16, host: &str) -> Result<Vec<u8>> {
    let mut message = Vec::with_capacity(host.len() + 18);
    message.extend_from_slice(&id.to_be_bytes());
    message.extend_from_slice(&[0x01, 0x00, 0, 1, 0, 0, 0, 0, 0, 0]);
    for label in host.trim_end_matches('.').split('.') {
        ensure!(
            (1..=63).contains(&label.len())
                && label
                    .bytes()
                    .all(|byte| byte.is_ascii_alphanumeric() || byte == b'-'),
            "Invalid host name"
        );
        message.push(label.len() as u8);
        message.extend_from_slice(label.as_bytes());
    }
    message.extend_from_slice(&[0, 0, 1, 0, 1]);
    Ok(message)
}

fn skip_name(message: &[u8], mut offset: usize) -> Result<usize> {
    loop {
        let length = *message.get(offset).context("Truncated DNS name")?;
        if length & 0xC0 == 0xC0 {
            return Ok(offset + 2);
        }
        offset += 1;
        if length == 0 {
            return Ok(offset);
        }
        offset += usize::from(length);
    }
}

fn read_u16(message: &[u8], offset: usize) -> Result<u16> {
    let bytes = message
        .get(offset..offset + 2)
        .context("Truncated DNS message")?;
    Ok(u16::from_be_bytes([bytes[0], bytes[1]]))
}

pub(crate) fn response_id(message: &[u8]) -> Option<u16> {
    read_u16(message, 0).ok()
}

pub(crate) fn address(message: &[u8]) -> Result<Ipv4Addr> {
    ensure!(
        read_u16(message, 2)? & 0x000F == 0,
        "The host name could not be resolved"
    );
    let questions = read_u16(message, 4)?;
    let answers = read_u16(message, 6)?;
    let mut offset = 12;
    for _ in 0..questions {
        offset = skip_name(message, offset)? + 4;
    }
    for _ in 0..answers {
        offset = skip_name(message, offset)?;
        let kind = read_u16(message, offset)?;
        let length = usize::from(read_u16(message, offset + 8)?);
        let data = offset + 10;
        if kind == 1 && length == 4 {
            let bytes = message
                .get(data..data + 4)
                .context("Truncated DNS answer")?;
            return Ok(Ipv4Addr::new(bytes[0], bytes[1], bytes[2], bytes[3]));
        }
        offset = data + length;
    }
    anyhow::bail!("The host name has no IPv4 address")
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn queries_and_answers_round_trip() {
        let request = query(0x1234, "news.example.com").unwrap();
        assert_eq!(&request[..2], &[0x12, 0x34]);
        assert!(query(1, "bad host").is_err());
        let mut response = request.clone();
        response[2] = 0x81;
        response[3] = 0x80;
        response[7] = 2;
        response.extend_from_slice(&[0xC0, 12, 0, 5, 0, 1, 0, 0, 0, 60, 0, 2, 0xC0, 12]);
        response.extend_from_slice(&[0xC0, 12, 0, 1, 0, 1, 0, 0, 0, 60, 0, 4, 203, 0, 113, 7]);
        assert_eq!(response_id(&response), Some(0x1234));
        assert_eq!(address(&response).unwrap(), Ipv4Addr::new(203, 0, 113, 7));
        let mut failed = request;
        failed[3] = 0x83;
        assert!(address(&failed).is_err());
    }
}
