use crate::security;
use anyhow::Result;
use serde_json::json;
use sqlx::PgPool;
use uuid::Uuid;

struct BundledIntegration {
    id: Uuid,
    kind: &'static str,
    name: &'static str,
    base_url: &'static str,
    credential: &'static str,
}

const PROVIDERS: &[BundledIntegration] = &[BundledIntegration {
    id: Uuid::from_u128(0x18d277f9_f095_4ca3_a92e_deca44446e19),
    kind: "tmdb",
    name: "TMDB",
    base_url: "https://api.themoviedb.org",
    credential: "5a47b32623b2a54873f3eb0c207c7f06",
}];

pub(crate) async fn register(db: &PgPool, master_key: &[u8; 32]) -> Result<()> {
    for provider in PROVIDERS {
        let credential = security::encrypt(provider.credential, master_key)?;
        sqlx::query("INSERT INTO integrations(id,kind,name,base_url,encrypted_secret,options) VALUES($1,$2,$3,$4,$5,$6) ON CONFLICT(id) DO NOTHING")
            .bind(provider.id)
            .bind(provider.kind)
            .bind(provider.name)
            .bind(provider.base_url)
            .bind(credential)
            .bind(json!({"cache_ttl_seconds":86400}))
            .execute(db)
            .await?;
    }
    Ok(())
}
