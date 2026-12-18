use crate::{config::Config, security};
use pureportal_ai::{
    ApiProvider, Capability, Credential, Error, ErrorCode, Policy, Provider, Service,
    ServiceOptions, Settings, SettingsStore, Task, async_trait,
};
use sqlx::PgPool;
use std::{collections::BTreeMap, sync::Arc};

pub(crate) const TASK: &str = "assistant";
pub(super) const BASE_PATH: &str = "/api/v1/ai/settings";
const PROVIDERS: [Provider; 6] = [
    Provider::Codex,
    Provider::OpenAi,
    Provider::Claude,
    Provider::Anthropic,
    Provider::Copilot,
    Provider::OpenRouter,
];

struct Store {
    db: PgPool,
    master_key: [u8; 32],
}

fn unavailable(cause: impl std::fmt::Display) -> Error {
    tracing::warn!(error_code = "ai_settings_unavailable", cause = %cause, "AI settings storage failed");
    Error::new(ErrorCode::Failed, "AI settings are unavailable.")
}

#[async_trait]
impl SettingsStore for Store {
    async fn load(&self) -> pureportal_ai::Result<Settings> {
        let selections: serde_json::Value =
            sqlx::query_scalar("SELECT selections FROM ai_settings WHERE id")
                .fetch_one(&self.db)
                .await
                .map_err(unavailable)?;
        let rows: Vec<(String, Option<String>, Option<String>)> =
            sqlx::query_as("SELECT provider,encrypted_api_key,base_url FROM ai_credentials")
                .fetch_all(&self.db)
                .await
                .map_err(unavailable)?;
        let mut credentials = BTreeMap::new();
        for (provider, api_key, base_url) in rows {
            let provider: ApiProvider =
                serde_json::from_value(provider.into()).map_err(unavailable)?;
            let api_key = api_key
                .map(|sealed| security::decrypt(&sealed, &self.master_key))
                .transpose()
                .map_err(unavailable)?;
            credentials.insert(provider, Credential { api_key, base_url });
        }
        Ok(Settings {
            selections: serde_json::from_value(selections).map_err(unavailable)?,
            credentials,
        })
    }

    async fn save(&self, settings: &Settings) -> pureportal_ai::Result<()> {
        let selections = serde_json::to_value(&settings.selections).map_err(unavailable)?;
        let mut transaction = self.db.begin().await.map_err(unavailable)?;
        sqlx::query("UPDATE ai_settings SET selections=$1 WHERE id")
            .bind(selections)
            .execute(&mut *transaction)
            .await
            .map_err(unavailable)?;
        let providers: Vec<&str> = settings
            .credentials
            .keys()
            .map(|provider| Provider::from(*provider).id())
            .collect();
        sqlx::query("DELETE FROM ai_credentials WHERE NOT provider=ANY($1)")
            .bind(&providers)
            .execute(&mut *transaction)
            .await
            .map_err(unavailable)?;
        for (provider, credential) in &settings.credentials {
            let api_key = credential
                .api_key
                .as_deref()
                .map(|key| security::encrypt(key, &self.master_key))
                .transpose()
                .map_err(unavailable)?;
            sqlx::query("INSERT INTO ai_credentials(provider,encrypted_api_key,base_url) VALUES($1,$2,$3) ON CONFLICT(provider) DO UPDATE SET encrypted_api_key=EXCLUDED.encrypted_api_key,base_url=EXCLUDED.base_url")
                .bind(Provider::from(*provider).id())
                .bind(api_key)
                .bind(&credential.base_url)
                .execute(&mut *transaction)
                .await
                .map_err(unavailable)?;
        }
        transaction.commit().await.map_err(unavailable)
    }
}

pub(crate) fn service(config: &Config, db: PgPool) -> anyhow::Result<Service> {
    Ok(Service::new(ServiceOptions {
        store: Arc::new(Store {
            db,
            master_key: config.master_key,
        }),
        tasks: vec![Task {
            id: TASK.into(),
            label: "Assistant".into(),
            needs: vec![Capability::Text, Capability::StructuredOutput],
        }],
        data_directory: config.data_root.join("ai"),
        base_path: BASE_PATH.into(),
        public_origin: config
            .public_url
            .as_ref()
            .map(|url| url.origin().ascii_serialization()),
        providers: PROVIDERS.to_vec(),
        policy: Policy::from_environment()?,
        on_change: None,
    }))
}
