pub(super) const SAMPLE_RATE: u32 = 16_000;
pub(super) const MAX_SECONDS: usize = 30;
const MIN_SAMPLES: usize = SAMPLE_RATE as usize / 4;
const MAX_SAMPLES: usize = SAMPLE_RATE as usize * MAX_SECONDS;
const PCM: u16 = 1;

fn u16_at(bytes: &[u8], offset: usize) -> Option<u16> {
    Some(u16::from_le_bytes(
        bytes.get(offset..offset + 2)?.try_into().ok()?,
    ))
}

fn u32_at(bytes: &[u8], offset: usize) -> Option<u32> {
    Some(u32::from_le_bytes(
        bytes.get(offset..offset + 4)?.try_into().ok()?,
    ))
}

pub(super) fn samples(wav: &[u8]) -> Option<Vec<f32>> {
    if wav.get(0..4)? != b"RIFF" || wav.get(8..12)? != b"WAVE" {
        return None;
    }
    let mut offset = 12;
    let mut format = false;
    while offset + 8 <= wav.len() {
        let id = &wav[offset..offset + 4];
        let size = u32_at(wav, offset + 4)? as usize;
        let body = wav.get(offset + 8..(offset + 8).checked_add(size)?)?;
        match id {
            b"fmt " => {
                format = u16_at(body, 0)? == PCM
                    && u16_at(body, 2)? == 1
                    && u32_at(body, 4)? == SAMPLE_RATE
                    && u16_at(body, 14)? == 16;
            }
            b"data" if format => {
                let count = body.len() / 2;
                if !(MIN_SAMPLES..=MAX_SAMPLES).contains(&count) {
                    return None;
                }
                return Some(
                    body.as_chunks::<2>()
                        .0
                        .iter()
                        .map(|pair| f32::from(i16::from_le_bytes(*pair)) / 32_768.0)
                        .collect(),
                );
            }
            _ => {}
        }
        offset += 8 + size + size % 2;
    }
    None
}

#[cfg(test)]
mod tests {
    use super::*;

    fn wav(rate: u32, channels: u16, samples: &[i16]) -> Vec<u8> {
        let data: Vec<u8> = samples
            .iter()
            .flat_map(|sample| sample.to_le_bytes())
            .collect();
        let mut bytes = Vec::new();
        bytes.extend_from_slice(b"RIFF");
        bytes.extend_from_slice(&(36 + data.len() as u32).to_le_bytes());
        bytes.extend_from_slice(b"WAVEfmt ");
        bytes.extend_from_slice(&16u32.to_le_bytes());
        bytes.extend_from_slice(&PCM.to_le_bytes());
        bytes.extend_from_slice(&channels.to_le_bytes());
        bytes.extend_from_slice(&rate.to_le_bytes());
        bytes.extend_from_slice(&(rate * 2 * u32::from(channels)).to_le_bytes());
        bytes.extend_from_slice(&(2 * channels).to_le_bytes());
        bytes.extend_from_slice(&16u16.to_le_bytes());
        bytes.extend_from_slice(b"data");
        bytes.extend_from_slice(&(data.len() as u32).to_le_bytes());
        bytes.extend_from_slice(&data);
        bytes
    }

    #[test]
    fn mono_16_khz_pcm_is_decoded_to_normalized_samples() {
        let mut input = vec![0i16; SAMPLE_RATE as usize];
        input[0] = i16::MIN;
        input[1] = 16_384;
        let decoded = samples(&wav(SAMPLE_RATE, 1, &input)).unwrap();
        assert_eq!(decoded.len(), input.len());
        assert_eq!(decoded[0], -1.0);
        assert_eq!(decoded[1], 0.5);
    }

    #[test]
    fn other_formats_and_lengths_are_rejected() {
        let second = vec![0i16; SAMPLE_RATE as usize];
        assert!(samples(&wav(44_100, 1, &second)).is_none());
        assert!(samples(&wav(SAMPLE_RATE, 2, &second)).is_none());
        assert!(samples(&wav(SAMPLE_RATE, 1, &second[..100])).is_none());
        assert!(samples(&wav(SAMPLE_RATE, 1, &vec![0; MAX_SAMPLES + 1])).is_none());
        assert!(samples(b"RIFF\0\0\0\0WAVE").is_none());
        let mut truncated = wav(SAMPLE_RATE, 1, &second);
        truncated.truncate(100);
        assert!(samples(&truncated).is_none());
    }
}
