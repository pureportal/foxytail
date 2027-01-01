use crate::{
    acquisition_import::autopilot, config::Config, integrations::indexer::identity, security,
};
use pureportal_ai::{
    ApiProvider, Capability, Change, ChangeListener, CliProvider, Credential, Error, ErrorCode,
    LocalizedText, Policy, Provider, Service, ServiceOptions, Settings, SettingsStore, SignInToken,
    Task, async_trait,
};
use sqlx::{PgPool, types::time::OffsetDateTime};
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
            credentials.insert(
                provider,
                Credential {
                    api_key,
                    base_url,
                    region: None,
                },
            );
        }
        let rows: Vec<(String, String, OffsetDateTime)> =
            sqlx::query_as("SELECT provider,encrypted_token,expires_at FROM ai_sign_in_tokens")
                .fetch_all(&self.db)
                .await
                .map_err(unavailable)?;
        let mut tokens = BTreeMap::new();
        for (provider, sealed, expires_at) in rows {
            let provider: CliProvider =
                serde_json::from_value(provider.into()).map_err(unavailable)?;
            let value = security::decrypt(&sealed, &self.master_key).map_err(unavailable)?;
            tokens.insert(provider, SignInToken { value, expires_at });
        }
        Ok(Settings {
            selections: serde_json::from_value(selections).map_err(unavailable)?,
            credentials,
            tokens,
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
        let providers: Vec<&str> = settings
            .tokens
            .keys()
            .map(|provider| provider.id())
            .collect();
        sqlx::query("DELETE FROM ai_sign_in_tokens WHERE NOT provider=ANY($1)")
            .bind(&providers)
            .execute(&mut *transaction)
            .await
            .map_err(unavailable)?;
        for (provider, token) in &settings.tokens {
            let sealed = security::encrypt(&token.value, &self.master_key).map_err(unavailable)?;
            sqlx::query("INSERT INTO ai_sign_in_tokens(provider,encrypted_token,expires_at) VALUES($1,$2,$3) ON CONFLICT(provider) DO UPDATE SET encrypted_token=EXCLUDED.encrypted_token,expires_at=EXCLUDED.expires_at")
                .bind(provider.id())
                .bind(sealed)
                .bind(token.expires_at)
                .execute(&mut *transaction)
                .await
                .map_err(unavailable)?;
        }
        transaction.commit().await.map_err(unavailable)
    }
}

async fn resume_waiting_checks(db: &PgPool) -> Result<(), sqlx::Error> {
    autopilot::resume(db).await?;
    identity::resume(db).await
}

fn resume_when_connected(db: PgPool) -> ChangeListener {
    Arc::new(move |change| {
        let connected = matches!(
            change,
            Change::Selection {
                selection: Some(_),
                ..
            } | Change::Credential { .. }
                | Change::SignIn { .. }
        );
        if !connected {
            return;
        }
        let db = db.clone();
        tokio::spawn(async move {
            if let Err(error) = resume_waiting_checks(&db).await {
                tracing::warn!(error_code = "ai_checks_not_resumed", cause = %error, "Waiting AI checks not resumed");
            }
        });
    })
}

pub(crate) fn service(config: &Config, db: PgPool) -> anyhow::Result<Service> {
    Ok(Service::new(ServiceOptions {
        store: Arc::new(Store {
            db: db.clone(),
            master_key: config.master_key,
        }),
        tasks: vec![Task {
            id: TASK.into(),
            label: LocalizedText {
                en: "Assistant".into(),
                de: "Assistent".into(),
            },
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
        on_change: Some(resume_when_connected(db)),
    }))
}

#[cfg(test)]
mod tests {
    use super::*;
    use axum::{
        body::{Body, to_bytes},
        http::{Request, header},
    };
    use serde_json::{Value, json};
    use sqlx::postgres::PgPoolOptions;
    use tower::ServiceExt;
    use uuid::Uuid;

    async fn call(settings: &Service, request: Request<Body>) -> (u16, Value) {
        let response = settings.router().oneshot(request).await.unwrap();
        let status = response.status().as_u16();
        let body = to_bytes(response.into_body(), usize::MAX).await.unwrap();
        (status, serde_json::from_slice(&body).unwrap_or(Value::Null))
    }

    #[tokio::test]
    #[ignore = "Uses configured PostgreSQL in an isolated schema; starts no servers"]
    async fn openrouter_sign_in_is_offered_only_where_openrouter_returns_to_the_page() {
        dotenvy::dotenv().ok();
        let mut config = Config::load().unwrap();
        let schema = format!("test_{}", Uuid::new_v4().simple());
        let search_path = format!("{schema}, public");
        let db = PgPoolOptions::new()
            .max_connections(2)
            .after_connect(move |connection, _| {
                let search_path = search_path.clone();
                Box::pin(async move {
                    sqlx::query("SELECT set_config('search_path',$1,false)")
                        .bind(search_path)
                        .execute(connection)
                        .await?;
                    Ok(())
                })
            })
            .connect_with(config.database.clone())
            .await
            .unwrap();
        crate::database::migrate(&db, &schema).await.unwrap();
        let cases = [
            (
                "http://localhost:8096",
                "http://localhost:8096",
                false,
                true,
            ),
            (
                "http://localhost:8096",
                "http://192.168.1.20:8096",
                false,
                false,
            ),
            (
                "http://127.0.0.1:8096",
                "http://127.0.0.1:8096",
                false,
                true,
            ),
            ("http://[::1]:8096", "http://[::1]:8096", false, false),
            (
                "https://foxytail.example",
                "https://foxytail.example",
                false,
                true,
            ),
            (
                "https://foxytail.example",
                "http://tauri.localhost",
                true,
                false,
            ),
        ];
        let mut failures = Vec::new();
        for (public_url, page, cross_origin, offered) in cases {
            config.public_url = Some(public_url.parse().unwrap());
            let settings = service(&config, db.clone()).unwrap();
            let referer = format!("{page}/settings/assistant");
            let mut read = Request::get(BASE_PATH).header(header::REFERER, &referer);
            if cross_origin {
                read = read.header(header::ORIGIN, page);
            }
            let (_, overview) = call(&settings, read.body(Body::empty()).unwrap()).await;
            let shown = overview["providers"]
                .as_array()
                .and_then(|views| views.iter().find(|view| view["provider"] == "openrouter"))
                .map(|view| view["keySignIn"].clone());
            let start = Request::post(format!("{BASE_PATH}/providers/openrouter/sign-in"))
                .header(header::ORIGIN, page)
                .header(header::REFERER, &referer)
                .header(header::CONTENT_TYPE, "application/json")
                .body(Body::from(
                    json!({"returnUrl": "/settings/assistant"}).to_string(),
                ))
                .unwrap();
            let (status, started) = call(&settings, start).await;
            let callback = started["url"]
                .as_str()
                .and_then(|url| url::Url::parse(url).ok())
                .and_then(|url| {
                    url.query_pairs()
                        .find(|(name, _)| name == "callback_url")
                        .map(|(_, value)| value.into_owned())
                });
            let expected_status = if offered { 200 } else { 400 };
            let returns_to_page = callback.as_deref().is_some_and(|callback| {
                callback.starts_with(&format!("{public_url}/settings/assistant?state="))
            });
            if shown != Some(Value::Bool(offered))
                || status != expected_status
                || returns_to_page != offered
            {
                failures.push(format!(
                    "{public_url} from {page}: keySignIn {shown:?}, sign-in {status} {started}"
                ));
            }
        }
        sqlx::query(sqlx::AssertSqlSafe(format!("DROP SCHEMA {schema} CASCADE")))
            .execute(&db)
            .await
            .unwrap();
        db.close().await;
        assert!(failures.is_empty(), "{}", failures.join("\n"));
    }
}
