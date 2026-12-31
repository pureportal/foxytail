use anyhow::{Result, anyhow};
use chacha20poly1305::{
    ChaCha20Poly1305, KeyInit, Nonce,
    aead::{Aead, Generate},
};
use sha2::{Digest, Sha256};

pub fn token() -> String {
    hex::encode(rand::random::<[u8; 32]>())
}
pub fn digest(value: &str) -> String {
    hex::encode(Sha256::digest(value.as_bytes()))
}
pub fn encrypt(value: &str, key: &[u8; 32]) -> Result<String> {
    let cipher = ChaCha20Poly1305::new(key.into());
    let nonce = Nonce::generate();
    let encrypted = cipher
        .encrypt(&nonce, value.as_bytes())
        .map_err(|_| anyhow!("Encryption failed"))?;
    Ok(hex::encode([nonce.to_vec(), encrypted].concat()))
}
pub fn decrypt(value: &str, key: &[u8; 32]) -> Result<String> {
    let bytes = hex::decode(value)?;
    if bytes.len() < 28 {
        return Err(anyhow!("Invalid encrypted secret"));
    }
    let nonce = Nonce::try_from(&bytes[..12])?;
    let clear = ChaCha20Poly1305::new(key.into())
        .decrypt(&nonce, &bytes[12..])
        .map_err(|_| anyhow!("Decryption failed"))?;
    Ok(String::from_utf8(clear)?)
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn secrets_are_authenticated() {
        let key = [42; 32];
        let sealed = encrypt("secret", &key).unwrap();
        assert_eq!(decrypt(&sealed, &key).unwrap(), "secret");
        assert!(decrypt(&sealed, &[41; 32]).is_err());
        assert!(decrypt("ab", &key).is_err());
    }
}
