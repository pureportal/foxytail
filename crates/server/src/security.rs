use anyhow::{Result, anyhow};
use argon2::{
    Argon2, PasswordHasher, PasswordVerifier,
    password_hash::{PasswordHash, SaltString, rand_core::OsRng},
};
use chacha20poly1305::{
    ChaCha20Poly1305, KeyInit,
    aead::{Aead, OsRng as CryptoRng, rand_core::RngCore},
};
use sha2::{Digest, Sha256};

pub fn token() -> String {
    let mut bytes = [0u8; 32];
    rand::thread_rng().fill_bytes(&mut bytes);
    hex::encode(bytes)
}
pub fn digest(value: &str) -> String {
    hex::encode(Sha256::digest(value.as_bytes()))
}
pub fn hash_password(value: &str) -> Result<String> {
    Ok(Argon2::default()
        .hash_password(value.as_bytes(), &SaltString::generate(&mut OsRng))
        .map_err(|_| anyhow!("Password hashing failed"))?
        .to_string())
}
pub fn verify(value: &str, hash: &str) -> bool {
    PasswordHash::new(hash).is_ok_and(|hash| {
        Argon2::default()
            .verify_password(value.as_bytes(), &hash)
            .is_ok()
    })
}
pub fn encrypt(value: &str, key: &[u8; 32]) -> Result<String> {
    let cipher = ChaCha20Poly1305::new(key.into());
    let mut nonce = [0u8; 12];
    CryptoRng.fill_bytes(&mut nonce);
    let encrypted = cipher
        .encrypt((&nonce).into(), value.as_bytes())
        .map_err(|_| anyhow!("Encryption failed"))?;
    Ok(hex::encode([nonce.to_vec(), encrypted].concat()))
}
pub fn decrypt(value: &str, key: &[u8; 32]) -> Result<String> {
    let bytes = hex::decode(value)?;
    if bytes.len() < 28 {
        return Err(anyhow!("Invalid encrypted secret"));
    }
    let clear = ChaCha20Poly1305::new(key.into())
        .decrypt((&bytes[..12]).into(), &bytes[12..])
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
    #[test]
    fn passwords_are_salted() {
        let first = hash_password("valid password").unwrap();
        let second = hash_password("valid password").unwrap();
        assert_ne!(first, second);
        assert!(verify("valid password", &first));
        assert!(!verify("bad", &first));
    }
}
