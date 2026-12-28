use super::Delivery;
use crate::{
    AppState, auth,
    error::{ApiError, ApiResult},
    integrations, security,
};
use anyhow::{Result, anyhow};
use axum::{
    Json,
    extract::State,
    http::{HeaderMap, StatusCode},
};
use base64::{
    Engine,
    engine::general_purpose::{STANDARD, URL_SAFE_NO_PAD},
};
use chrono::Utc;
use ring::{
    rand::SystemRandom,
    signature::{RSA_PKCS1_SHA256, RsaKeyPair},
};
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};
use std::time::{Duration, Instant};

const ANDROID_PACKAGE: &str = "net.foxytail.media";
const TOKEN_SERVICE: &str = "https://oauth2.googleapis.com";
const TOKEN_URL: &str = "https://oauth2.googleapis.com/token";
const MESSAGE_SERVICE: &str = "https://fcm.googleapis.com";
const SCOPE: &str = "https://www.googleapis.com/auth/firebase.messaging";
const TOKEN_LIFETIME: Duration = Duration::from_secs(50 * 60);

#[derive(Clone, Debug, PartialEq, Eq, Deserialize, Serialize, utoipa::ToSchema)]
#[schema(rename_all = "camelCase")]
pub struct GoogleApp {
    pub project_id: String,
    pub application_id: String,
    pub api_key: String,
    pub sender_id: String,
}

#[derive(Serialize, utoipa::ToSchema)]
#[schema(rename_all = "camelCase")]
pub struct GooglePushSetup {
    pub project_id: Option<String>,
}

#[derive(Deserialize, Serialize, utoipa::ToSchema)]
#[schema(rename_all = "camelCase")]
#[serde(deny_unknown_fields)]
pub struct GooglePushSetupInput {
    #[schema(max_length = 20000)]
    pub service_account: String,
    #[schema(max_length = 100000)]
    pub android_app: String,
}

#[derive(Deserialize, Serialize)]
struct ServiceAccount {
    project_id: String,
    client_email: String,
    private_key: String,
}

impl ServiceAccount {
    fn key(&self) -> Result<RsaKeyPair> {
        let encoded: String = self
            .private_key
            .lines()
            .filter(|line| !line.starts_with("-----"))
            .collect();
        RsaKeyPair::from_pkcs8(&STANDARD.decode(encoded.trim())?)
            .map_err(|_| anyhow!("Invalid service account key"))
    }

    fn assertion(&self) -> Result<String> {
        let key = self.key()?;
        let now = Utc::now().timestamp();
        let header = URL_SAFE_NO_PAD.encode(json!({"alg":"RS256","typ":"JWT"}).to_string());
        let claims = URL_SAFE_NO_PAD.encode(
            json!({
                "iss": self.client_email,
                "scope": SCOPE,
                "aud": TOKEN_URL,
                "iat": now,
                "exp": now + 3600
            })
            .to_string(),
        );
        let signed = format!("{header}.{claims}");
        let mut signature = vec![0; key.public().modulus_len()];
        key.sign(
            &RSA_PKCS1_SHA256,
            &SystemRandom::new(),
            signed.as_bytes(),
            &mut signature,
        )
        .map_err(|_| anyhow!("Service account signature failed"))?;
        Ok(format!("{signed}.{}", URL_SAFE_NO_PAD.encode(signature)))
    }

    async fn access_token(&self) -> Result<Option<String>> {
        let assertion = self.assertion()?;
        let (client, mut url) = integrations::client(TOKEN_SERVICE, false).await?;
        url.set_path("/token");
        let response = client
            .post(url)
            .form(&[
                ("grant_type", "urn:ietf:params:oauth:grant-type:jwt-bearer"),
                ("assertion", assertion.as_str()),
            ])
            .send()
            .await?;
        if response.status().is_client_error() {
            return Ok(None);
        }
        let answer = integrations::response_json(response.error_for_status()?).await?;
        Ok(answer["access_token"].as_str().map(str::to_owned))
    }
}

fn service_account(text: &str) -> Option<ServiceAccount> {
    let value: Value = serde_json::from_str(text).ok()?;
    if value["type"] != "service_account" {
        return None;
    }
    let account: ServiceAccount = serde_json::from_value(value).ok()?;
    account.key().ok()?;
    Some(account)
}

fn android_app(text: &str) -> Option<GoogleApp> {
    let value: Value = serde_json::from_str(text).ok()?;
    let client = value["client"].as_array()?.iter().find(|client| {
        client["client_info"]["android_client_info"]["package_name"] == ANDROID_PACKAGE
    })?;
    let field = |value: &Value| {
        value
            .as_str()
            .filter(|text| (1..=200).contains(&text.len()))
            .map(str::to_owned)
    };
    Some(GoogleApp {
        project_id: field(&value["project_info"]["project_id"])?,
        application_id: field(&client["client_info"]["mobilesdk_app_id"])?,
        api_key: field(&client["api_key"][0]["current_key"])?,
        sender_id: field(&value["project_info"]["project_number"])?,
    })
}

pub(super) async fn app(state: &AppState) -> ApiResult<Option<GoogleApp>> {
    let app: Option<sqlx::types::Json<GoogleApp>> =
        sqlx::query_scalar("SELECT app FROM google_push_settings WHERE id")
            .fetch_optional(&state.db)
            .await?;
    Ok(app.map(|app| app.0))
}

#[utoipa::path(
    get,
    path = "/settings/google-push",
    operation_id = "get_google_push_setup",
    tag = "notifications",
    summary = "Get the Google push setup",
    description = "Shows which Google project sends push notifications to phones, if one is set up.",
    responses((status = 200, description = "OK", body = GooglePushSetup)),
    extensions(("x-pureportal" = json!({"mcp": "catalog", "area": "server"})))
)]
pub async fn inspect(
    State(state): State<AppState>,
    headers: HeaderMap,
) -> ApiResult<Json<GooglePushSetup>> {
    auth::authenticate(&state, &headers)
        .await?
        .require_admin()?;
    Ok(Json(GooglePushSetup {
        project_id: app(&state).await?.map(|app| app.project_id),
    }))
}

#[utoipa::path(
    put,
    path = "/settings/google-push",
    operation_id = "update_google_push_setup",
    tag = "notifications",
    summary = "Set up Google push",
    description = "Stores the Google project that sends push notifications to phones: the service account key and the google-services.json of the Android app.",
    request_body = GooglePushSetupInput,
    responses((status = 200, description = "OK", body = GooglePushSetup)),
    extensions(("x-pureportal" = json!({"mcp": "excluded", "area": "server", "reason": "The setup takes Google credentials"})))
)]
pub async fn update(
    State(state): State<AppState>,
    headers: HeaderMap,
    Json(input): Json<GooglePushSetupInput>,
) -> ApiResult<Json<GooglePushSetup>> {
    auth::authenticate(&state, &headers)
        .await?
        .require_settings()?;
    let rejected = |code| ApiError(StatusCode::BAD_REQUEST, code);
    let account =
        service_account(&input.service_account).ok_or(rejected("google_push_account_invalid"))?;
    let app = android_app(&input.android_app).ok_or(rejected("google_push_app_invalid"))?;
    if app.project_id != account.project_id {
        return Err(rejected("google_push_project_mismatch"));
    }
    account
        .access_token()
        .await
        .map_err(|_| ApiError(StatusCode::BAD_GATEWAY, "google_push_unavailable"))?
        .ok_or(rejected("google_push_account_invalid"))?;
    let sealed = security::encrypt(&json!(account).to_string(), &state.config.master_key)
        .map_err(|_| ApiError(StatusCode::INTERNAL_SERVER_ERROR, "encryption_failed"))?;
    let mut tx = state.db.begin().await?;
    sqlx::query("DELETE FROM push_subscriptions WHERE service='google' AND NOT EXISTS(SELECT 1 FROM google_push_settings WHERE app=$1)")
        .bind(json!(app))
        .execute(&mut *tx)
        .await?;
    sqlx::query("INSERT INTO google_push_settings(app,encrypted_account) VALUES($1,$2) ON CONFLICT(id) DO UPDATE SET app=excluded.app,encrypted_account=excluded.encrypted_account,updated_at=now()")
        .bind(json!(app))
        .bind(sealed)
        .execute(&mut *tx)
        .await?;
    tx.commit().await?;
    Ok(Json(GooglePushSetup {
        project_id: Some(app.project_id),
    }))
}

#[utoipa::path(
    delete,
    path = "/settings/google-push",
    operation_id = "delete_google_push_setup",
    tag = "notifications",
    summary = "Remove the Google push setup",
    description = "Removes the Google project. Phones then look for notifications themselves about every 15 minutes.",
    responses((status = 204, description = "No content")),
    extensions(("x-pureportal" = json!({"mcp": "excluded", "area": "server", "reason": "The setup takes Google credentials"})))
)]
pub async fn remove(State(state): State<AppState>, headers: HeaderMap) -> ApiResult<StatusCode> {
    auth::authenticate(&state, &headers)
        .await?
        .require_settings()?;
    let mut tx = state.db.begin().await?;
    sqlx::query("DELETE FROM push_subscriptions WHERE service='google'")
        .execute(&mut *tx)
        .await?;
    sqlx::query("DELETE FROM google_push_settings")
        .execute(&mut *tx)
        .await?;
    tx.commit().await?;
    Ok(StatusCode::NO_CONTENT)
}

struct AccessToken {
    sealed_account: String,
    project_id: String,
    value: String,
    obtained: Instant,
}

#[derive(Default)]
pub(super) struct GoogleSender {
    token: Option<AccessToken>,
}

impl GoogleSender {
    async fn token(&mut self, state: &AppState) -> Result<&AccessToken> {
        let sealed_account: String =
            sqlx::query_scalar("SELECT encrypted_account FROM google_push_settings WHERE id")
                .fetch_one(&state.db)
                .await?;
        let current = self.token.take().filter(|token| {
            token.sealed_account == sealed_account && token.obtained.elapsed() < TOKEN_LIFETIME
        });
        let token = match current {
            Some(token) => token,
            None => {
                let account: ServiceAccount = serde_json::from_str(&security::decrypt(
                    &sealed_account,
                    &state.config.master_key,
                )?)?;
                AccessToken {
                    value: account
                        .access_token()
                        .await?
                        .ok_or_else(|| anyhow!("Google rejected the service account"))?,
                    project_id: account.project_id,
                    sealed_account,
                    obtained: Instant::now(),
                }
            }
        };
        Ok(self.token.insert(token))
    }

    pub(super) async fn send(&mut self, state: &AppState, installation: &str) -> Result<Delivery> {
        let token = self.token(state).await?;
        let (client, mut url) = integrations::client(MESSAGE_SERVICE, false).await?;
        url.set_path(&format!("/v1/projects/{}/messages:send", token.project_id));
        let response = client
            .post(url)
            .bearer_auth(&token.value)
            .json(&json!({"message": {
                "fid": installation,
                "data": {"check": "notifications"},
                "android": {"priority": "HIGH", "ttl": "86400s"}
            }}))
            .send()
            .await?;
        match response.status() {
            status if status.is_success() => Ok(Delivery::Sent),
            StatusCode::NOT_FOUND => Ok(Delivery::Gone),
            status => Err(anyhow!("Google answered {status}")),
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn services(package: &str) -> String {
        json!({
            "project_info": {"project_number": "123456789012", "project_id": "foxytail-home"},
            "client": [
                {"client_info": {"mobilesdk_app_id": "1:1:android:other", "android_client_info": {"package_name": "org.example"}}, "api_key": [{"current_key": "other"}]},
                {"client_info": {"mobilesdk_app_id": "1:123456789012:android:abc", "android_client_info": {"package_name": package}}, "api_key": [{"current_key": "AIzaExample"}]}
            ]
        })
        .to_string()
    }

    #[test]
    fn the_phone_app_is_found_in_the_google_file() {
        assert_eq!(
            android_app(&services(ANDROID_PACKAGE)),
            Some(GoogleApp {
                project_id: "foxytail-home".into(),
                application_id: "1:123456789012:android:abc".into(),
                api_key: "AIzaExample".into(),
                sender_id: "123456789012".into(),
            })
        );
        assert_eq!(android_app(&services("org.elsewhere")), None);
        assert_eq!(android_app("{}"), None);
    }

    #[test]
    fn service_accounts_need_a_usable_key() {
        for value in [
            json!({"type":"service_account","project_id":"a","client_email":"a@b","private_key":"-----BEGIN PRIVATE KEY-----\nQUJD\n-----END PRIVATE KEY-----\n"}),
            json!({"type":"authorized_user","project_id":"a","client_email":"a@b","private_key":""}),
            json!({"type":"service_account"}),
        ] {
            assert!(service_account(&value.to_string()).is_none());
        }
    }
}
