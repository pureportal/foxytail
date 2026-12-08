use base64::{Engine, engine::general_purpose::URL_SAFE_NO_PAD};
use ed25519_dalek::{Signer, SigningKey};
use pureportal_billing::{
    Clock, CredentialStore, Environment, FileCredentialStore, HubClient, LicenceClient,
    LicenceClientConfig, PublicLicenceKey, StoredLicence,
    catalog::{Channel, Plan, app},
};
use serde_json::{Value, json};
use std::{
    path::Path,
    sync::Arc,
    time::{SystemTime, UNIX_EPOCH},
};

pub const DAY: i64 = 86_400;
const KID: &str = "test-foxytail";
const UNUSED_HUB: &str = "https://hub.invalid";

fn signing_key() -> SigningKey {
    SigningKey::from_bytes(&[7; 32])
}

pub fn public_key() -> PublicLicenceKey {
    PublicLicenceKey {
        kty: "OKP".into(),
        crv: "Ed25519".into(),
        kid: KID.into(),
        x: URL_SAFE_NO_PAD.encode(signing_key().verifying_key().as_bytes()),
    }
}

pub fn plus_entitlements() -> Vec<String> {
    app("foxytail").unwrap().plans[&Plan::Plus]
        .entitlements
        .clone()
}

pub struct Grant<'a> {
    pub plan: &'a str,
    pub issuer: &'a str,
    pub holder: &'a str,
    pub channel: &'a str,
    pub iat: i64,
    pub exp: i64,
    pub paid_through: Option<i64>,
}

pub fn token(grant: &Grant<'_>) -> String {
    let header = URL_SAFE_NO_PAD
        .encode(json!({ "alg": "EdDSA", "typ": "pp-licence+jwt", "kid": KID }).to_string());
    let entitlements = if grant.plan == "plus" {
        plus_entitlements()
    } else {
        Vec::new()
    };
    let claims: Value = json!({
        "iss": grant.issuer, "aud": "foxytail", "sub": grant.holder, "plan": grant.plan,
        "ent": entitlements, "lim": {}, "src": "purchase", "ch": grant.channel,
        "paid_through": grant.paid_through, "iat": grant.iat, "nbf": grant.iat,
        "exp": grant.exp, "jti": format!("lt_{}", grant.iat)
    });
    let payload = URL_SAFE_NO_PAD.encode(claims.to_string());
    let input = format!("{header}.{payload}");
    let signature = URL_SAFE_NO_PAD.encode(signing_key().sign(input.as_bytes()).to_bytes());
    format!("{input}.{signature}")
}

pub fn now() -> i64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .unwrap()
        .as_secs() as i64
}

pub fn client(hub_url: &str, directory: &Path, clock: Clock) -> LicenceClient {
    let mut config = LicenceClientConfig::new(
        app("foxytail").unwrap(),
        "Foxytail test",
        Channel::Web,
        Environment::Test,
        Arc::new(FileCredentialStore::in_data_dir(directory)),
    )
    .unwrap();
    config.hub = HubClient::new(hub_url).unwrap();
    config.keys = vec![public_key()];
    config.clock = clock;
    LicenceClient::new(config).unwrap()
}

pub fn plus(directory: &Path) -> LicenceClient {
    let issued = now();
    FileCredentialStore::in_data_dir(directory)
        .save(&StoredLicence {
            holder_id: "hld_test".into(),
            credential: "hc_test".into(),
            token: Some(token(&Grant {
                plan: "plus",
                issuer: UNUSED_HUB,
                holder: "hld_test",
                channel: "web",
                iat: issued,
                exp: issued + 30 * DAY,
                paid_through: None,
            })),
        })
        .unwrap();
    client(UNUSED_HUB, directory, pureportal_billing::system_clock())
}
