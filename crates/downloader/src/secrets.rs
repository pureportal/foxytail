use anyhow::{Result, ensure};
use chacha20poly1305::{
    ChaCha20Poly1305, KeyInit,
    aead::{Aead, OsRng, rand_core::RngCore},
};
use sha2::{Digest, Sha256};

pub fn encrypt(value: &str, key: &str) -> Result<String> {
    let cipher = ChaCha20Poly1305::new(&Sha256::digest(key.as_bytes()));
    let mut nonce = [0u8; 12];
    OsRng.fill_bytes(&mut nonce);
    let encrypted = cipher
        .encrypt((&nonce).into(), value.as_bytes())
        .map_err(|_| anyhow::anyhow!("Could not protect archive password"))?;
    Ok(hex::encode([nonce.to_vec(), encrypted].concat()))
}

pub fn decrypt(value: &str, key: &str) -> Result<String> {
    let bytes = hex::decode(value)?;
    ensure!(bytes.len() >= 28, "Invalid protected password");
    let cipher = ChaCha20Poly1305::new(&Sha256::digest(key.as_bytes()));
    let clear = cipher
        .decrypt((&bytes[..12]).into(), &bytes[12..])
        .map_err(|_| anyhow::anyhow!("Archive password could not be read"))?;
    Ok(String::from_utf8(clear)?)
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn archive_passwords_are_authenticated_and_not_stored_as_plaintext() {
        let sealed = encrypt("archive secret", "service key").unwrap();
        assert!(!sealed.contains("archive secret"));
        assert_eq!(decrypt(&sealed, "service key").unwrap(), "archive secret");
        assert!(decrypt(&sealed, "wrong key").is_err());
    }
}
