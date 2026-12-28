use super::{Delivery, Subscription};
use crate::{
    AppState,
    error::{ApiError, ApiResult},
    integrations,
    notifications::Notification,
    security,
};
use anyhow::{Context, Result, anyhow, ensure};
use axum::http::StatusCode;
use base64::{Engine, engine::general_purpose::URL_SAFE_NO_PAD};
use chrono::{TimeDelta, Utc};
use ring::{
    aead, agreement, hkdf,
    rand::{SecureRandom, SystemRandom},
    signature::{ECDSA_P256_SHA256_FIXED_SIGNING, EcdsaKeyPair, KeyPair},
};
use serde_json::json;

pub(super) const PUBLIC_KEY_LENGTH: usize = 65;
pub(super) const AUTH_SECRET_LENGTH: usize = 16;
const SALT_LENGTH: usize = 16;
const RECORD_SIZE: u32 = 4096;
const LAST_RECORD: u8 = 2;
const LIFETIME_SECONDS: &str = "86400";

pub(super) struct ServerKey(EcdsaKeyPair);

impl ServerKey {
    fn parse(document: &[u8]) -> Result<Self> {
        EcdsaKeyPair::from_pkcs8(
            &ECDSA_P256_SHA256_FIXED_SIGNING,
            document,
            &SystemRandom::new(),
        )
        .map(Self)
        .map_err(|_| anyhow!("Invalid push key"))
    }

    pub(super) fn public(&self) -> &[u8] {
        self.0.public_key().as_ref()
    }

    fn authorization(&self, audience: &str, contact: &str) -> Result<String> {
        let header = URL_SAFE_NO_PAD.encode(json!({"typ":"JWT","alg":"ES256"}).to_string());
        let claims = URL_SAFE_NO_PAD.encode(
            json!({
                "aud": audience,
                "exp": (Utc::now() + TimeDelta::hours(12)).timestamp(),
                "sub": contact
            })
            .to_string(),
        );
        let signed = format!("{header}.{claims}");
        let signature = self
            .0
            .sign(&SystemRandom::new(), signed.as_bytes())
            .map_err(|_| anyhow!("Push signature failed"))?;
        Ok(format!(
            "vapid t={signed}.{}, k={}",
            URL_SAFE_NO_PAD.encode(signature),
            URL_SAFE_NO_PAD.encode(self.public())
        ))
    }
}

pub(super) async fn server_key(state: &AppState) -> ApiResult<ServerKey> {
    let failed = |_| ApiError(StatusCode::INTERNAL_SERVER_ERROR, "decryption_failed");
    let mut stored: Option<String> =
        sqlx::query_scalar("SELECT encrypted_key FROM web_push_settings WHERE id")
            .fetch_optional(&state.db)
            .await?;
    if stored.is_none() {
        let document =
            EcdsaKeyPair::generate_pkcs8(&ECDSA_P256_SHA256_FIXED_SIGNING, &SystemRandom::new())
                .map_err(|_| ApiError(StatusCode::INTERNAL_SERVER_ERROR, "encryption_failed"))?;
        let sealed = security::encrypt(&hex::encode(document), &state.config.master_key)
            .map_err(|_| ApiError(StatusCode::INTERNAL_SERVER_ERROR, "encryption_failed"))?;
        sqlx::query(
            "INSERT INTO web_push_settings(encrypted_key) VALUES($1) ON CONFLICT DO NOTHING",
        )
        .bind(sealed)
        .execute(&state.db)
        .await?;
        stored = sqlx::query_scalar("SELECT encrypted_key FROM web_push_settings WHERE id")
            .fetch_optional(&state.db)
            .await?;
    }
    let opened =
        security::decrypt(&stored.unwrap_or_default(), &state.config.master_key).map_err(failed)?;
    ServerKey::parse(&hex::decode(opened).map_err(|error| failed(error.into()))?).map_err(failed)
}

struct Length(usize);

impl hkdf::KeyType for Length {
    fn len(&self) -> usize {
        self.0
    }
}

fn expand(key: &hkdf::Prk, info: &[&[u8]], output: &mut [u8]) -> Result<()> {
    key.expand(info, Length(output.len()))
        .and_then(|material| material.fill(output))
        .map_err(|_| anyhow!("Push key derivation failed"))
}

struct Exchange<'a> {
    shared: &'a [u8],
    sender: &'a [u8],
    receiver: &'a [u8],
    auth_secret: &'a [u8],
    salt: [u8; SALT_LENGTH],
}

impl Exchange<'_> {
    fn seal(&self, text: &[u8]) -> Result<Vec<u8>> {
        let mut input = [0; 32];
        expand(
            &hkdf::Salt::new(hkdf::HKDF_SHA256, self.auth_secret).extract(self.shared),
            &[b"WebPush: info\0", self.receiver, self.sender],
            &mut input,
        )?;
        let secret = hkdf::Salt::new(hkdf::HKDF_SHA256, &self.salt).extract(&input);
        let mut key = [0; 16];
        expand(&secret, &[b"Content-Encoding: aes128gcm\0"], &mut key)?;
        let mut nonce = [0; aead::NONCE_LEN];
        expand(&secret, &[b"Content-Encoding: nonce\0"], &mut nonce)?;
        let mut record = text.to_vec();
        record.push(LAST_RECORD);
        aead::UnboundKey::new(&aead::AES_128_GCM, &key)
            .map(aead::LessSafeKey::new)
            .and_then(|key| {
                key.seal_in_place_append_tag(
                    aead::Nonce::assume_unique_for_key(nonce),
                    aead::Aad::empty(),
                    &mut record,
                )
            })
            .map_err(|_| anyhow!("Push encryption failed"))?;
        ensure!(
            record.len() <= RECORD_SIZE as usize,
            "Push message too long"
        );
        let mut message = self.salt.to_vec();
        message.extend_from_slice(&RECORD_SIZE.to_be_bytes());
        message.push(u8::try_from(self.sender.len())?);
        message.extend_from_slice(self.sender);
        message.append(&mut record);
        Ok(message)
    }
}

fn encrypt(text: &[u8], receiver: &[u8], auth_secret: &[u8]) -> Result<Vec<u8>> {
    let random = SystemRandom::new();
    let mut salt = [0; SALT_LENGTH];
    random
        .fill(&mut salt)
        .map_err(|_| anyhow!("Push encryption failed"))?;
    let private = agreement::EphemeralPrivateKey::generate(&agreement::ECDH_P256, &random)
        .map_err(|_| anyhow!("Push encryption failed"))?;
    let sender = private
        .compute_public_key()
        .map_err(|_| anyhow!("Push encryption failed"))?;
    agreement::agree_ephemeral(
        private,
        &agreement::UnparsedPublicKey::new(&agreement::ECDH_P256, receiver),
        |shared| {
            Exchange {
                shared,
                sender: sender.as_ref(),
                receiver,
                auth_secret,
                salt,
            }
            .seal(text)
        },
    )
    .map_err(|_| anyhow!("Invalid push receiver key"))?
}

pub(super) async fn send(
    state: &AppState,
    subscription: &Subscription,
    notification: &Notification,
) -> Result<Delivery> {
    let key = server_key(state)
        .await
        .map_err(|ApiError(_, code)| anyhow!(code))?;
    let endpoint = url::Url::parse(&subscription.address)?;
    let origin = endpoint.origin().ascii_serialization();
    let message = encrypt(
        crate::api::to_camel(json!(notification))
            .to_string()
            .as_bytes(),
        subscription
            .public_key
            .as_deref()
            .context("Push receiver key missing")?,
        subscription
            .auth_secret
            .as_deref()
            .context("Push receiver secret missing")?,
    )?;
    let (client, _) = integrations::client(&origin, false).await?;
    let response = client
        .post(endpoint)
        .header(
            "authorization",
            key.authorization(&origin, &state.config.origin())?,
        )
        .header("content-encoding", "aes128gcm")
        .header("content-type", "application/octet-stream")
        .header("ttl", LIFETIME_SECONDS)
        .body(message)
        .send()
        .await?;
    match response.status() {
        status if status.is_success() => Ok(Delivery::Sent),
        StatusCode::NOT_FOUND | StatusCode::GONE => Ok(Delivery::Gone),
        status => Err(anyhow!("Push service answered {status}")),
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use ring::signature::{ECDSA_P256_SHA256_FIXED, UnparsedPublicKey};

    fn decoded(value: &str) -> Vec<u8> {
        URL_SAFE_NO_PAD.decode(value).unwrap()
    }

    #[test]
    fn messages_match_the_published_example() {
        let exchange = Exchange {
            shared: &decoded("kyrL1jIIOHEzg3sM2ZWRHDRB62YACZhhSlknJ672kSs"),
            sender: &decoded(
                "BP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A8",
            ),
            receiver: &decoded(
                "BCVxsr7N_eNgVRqvHtD0zTZsEc6-VV-JvLexhqUzORcxaOzi6-AYWXvTBHm4bjyPjs7Vd8pZGH6SRpkNtoIAiw4",
            ),
            auth_secret: &decoded("BTBZMqHH6r4Tts7J_aSIgg"),
            salt: decoded("DGv6ra1nlYgDCS1FRnbzlw").try_into().unwrap(),
        };
        assert_eq!(
            URL_SAFE_NO_PAD.encode(
                exchange
                    .seal(b"When I grow up, I want to be a watermelon")
                    .unwrap()
            ),
            "DGv6ra1nlYgDCS1FRnbzlwAAEABBBP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A_yl95bQpu6cVPTpK4Mqgkf1CXztLVBSt2Ks3oZwbuwXPXLWyouBWLVWGNWQexSgSxsj_Qulcy4a-fN"
        );
    }

    #[test]
    fn messages_use_a_fresh_key_and_reject_broken_receivers() {
        let receiver =
            agreement::EphemeralPrivateKey::generate(&agreement::ECDH_P256, &SystemRandom::new())
                .unwrap()
                .compute_public_key()
                .unwrap();
        let seal = || encrypt(b"news", receiver.as_ref(), &[7; AUTH_SECRET_LENGTH]).unwrap();
        assert_ne!(seal()[21..86], seal()[21..86]);
        assert!(encrypt(b"news", &[4; PUBLIC_KEY_LENGTH], &[7; AUTH_SECRET_LENGTH]).is_err());
    }

    #[test]
    fn authorizations_are_signed_for_one_push_service() {
        let document =
            EcdsaKeyPair::generate_pkcs8(&ECDSA_P256_SHA256_FIXED_SIGNING, &SystemRandom::new())
                .unwrap();
        let key = ServerKey::parse(document.as_ref()).unwrap();
        let header = key
            .authorization("https://push.example.org", "https://media.example.org")
            .unwrap();
        let (token, public) = header
            .strip_prefix("vapid t=")
            .unwrap()
            .split_once(", k=")
            .unwrap();
        assert_eq!(decoded(public), key.public());
        let (signed, signature) = token.rsplit_once('.').unwrap();
        UnparsedPublicKey::new(&ECDSA_P256_SHA256_FIXED, key.public())
            .verify(signed.as_bytes(), &decoded(signature))
            .unwrap();
        let claims: serde_json::Value =
            serde_json::from_slice(&decoded(signed.split_once('.').unwrap().1)).unwrap();
        assert_eq!(claims["aud"], "https://push.example.org");
        assert_eq!(claims["sub"], "https://media.example.org");
    }
}
