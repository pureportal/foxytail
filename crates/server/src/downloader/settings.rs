use crate::{
    AppState, auth,
    error::{ApiError, ApiResult},
    security,
};
use axum::{
    Json,
    extract::State,
    http::{HeaderMap, StatusCode},
};
use chrono::{DateTime, Utc};
use foxytail_downloader::wireguard::WireGuard;
use serde::{Deserialize, Serialize};

const SMALLEST_KEEP_FREE: u64 = 1_000_000_000;
const LARGEST_KEEP_FREE: u64 = 100_000_000_000_000;

#[derive(Clone, Copy, Debug, PartialEq, Eq, Deserialize, Serialize, utoipa::ToSchema)]
#[serde(rename_all = "snake_case")]
pub enum Vpn {
    None,
    Nordvpn,
    Wireguard,
}

impl Vpn {
    fn value(self) -> &'static str {
        match self {
            Self::None => "none",
            Self::Nordvpn => "nordvpn",
            Self::Wireguard => "wireguard",
        }
    }

    fn parse(value: &str) -> Self {
        match value {
            "nordvpn" => Self::Nordvpn,
            "wireguard" => Self::Wireguard,
            _ => Self::None,
        }
    }
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Deserialize, Serialize, utoipa::ToSchema)]
#[serde(rename_all = "snake_case")]
pub enum DownloaderState {
    Unconfigured,
    Connecting,
    Ready,
    Failed,
}

#[derive(Serialize, utoipa::ToSchema)]
#[schema(rename_all = "camelCase")]
pub struct DownloaderSettings {
    host: String,
    port: u16,
    username: String,
    has_password: bool,
    connections: u16,
    tls: bool,
    vpn: Vpn,
    vpn_country: Option<String>,
    has_vpn_secret: bool,
    keep_free: u64,
    state: DownloaderState,
    #[schema(schema_with = crate::api::untrusted_optional_text)]
    message: Option<String>,
    public_address: Option<String>,
    checked_at: Option<DateTime<Utc>>,
}

#[derive(Deserialize, utoipa::ToSchema)]
#[schema(rename_all = "camelCase")]
#[serde(deny_unknown_fields)]
pub struct DownloaderUpdate {
    #[schema(max_length = 255)]
    host: String,
    port: u16,
    #[schema(max_length = 255)]
    username: String,
    #[schema(max_length = 1024)]
    password: Option<String>,
    connections: u16,
    tls: bool,
    vpn: Vpn,
    #[schema(max_length = 8192)]
    vpn_secret: Option<String>,
    #[schema(max_length = 64)]
    vpn_country: Option<String>,
}

#[derive(Deserialize, utoipa::ToSchema)]
#[schema(rename_all = "camelCase")]
#[serde(deny_unknown_fields)]
pub struct DownloaderSpaceUpdate {
    keep_free: u64,
}

#[derive(sqlx::FromRow)]
pub(crate) struct Stored {
    pub host: String,
    pub port: i32,
    pub username: String,
    pub encrypted_password: Option<String>,
    pub connections: i32,
    pub tls: bool,
    pub vpn: String,
    pub encrypted_vpn_secret: Option<String>,
    pub vpn_country: Option<String>,
    pub keep_free: i64,
    pub revision: i64,
}

impl Stored {
    pub(crate) fn vpn(&self) -> Vpn {
        Vpn::parse(&self.vpn)
    }

    pub(crate) fn configured(&self) -> bool {
        !self.host.is_empty() && self.encrypted_password.is_some()
    }
}

pub(crate) async fn load(db: &sqlx::PgPool) -> sqlx::Result<Stored> {
    sqlx::query_as("SELECT host,port,username,encrypted_password,connections,tls,vpn,encrypted_vpn_secret,vpn_country,keep_free,revision FROM downloader_settings")
        .fetch_one(db)
        .await
}

pub(crate) async fn report(
    db: &sqlx::PgPool,
    revision: i64,
    state: DownloaderState,
    message: Option<&str>,
    public_address: Option<&str>,
) -> sqlx::Result<()> {
    let state = match state {
        DownloaderState::Unconfigured => "unconfigured",
        DownloaderState::Connecting => "connecting",
        DownloaderState::Ready => "ready",
        DownloaderState::Failed => "failed",
    };
    let message = message.map(|text| text.chars().take(500).collect::<String>());
    sqlx::query("UPDATE downloader_settings SET state=$2,state_message=$3,public_address=$4,checked_at=now() WHERE revision=$1")
        .bind(revision)
        .bind(state)
        .bind(message)
        .bind(public_address)
        .execute(db)
        .await?;
    Ok(())
}

fn invalid(code: &'static str) -> ApiError {
    ApiError(StatusCode::BAD_REQUEST, code)
}

fn plain(value: &str, limit: usize) -> bool {
    value.len() <= limit && !value.chars().any(char::is_control)
}

fn validate(input: &DownloaderUpdate) -> ApiResult<()> {
    let host = input.host.trim();
    if host.is_empty()
        || !plain(host, 253)
        || input.username.trim().is_empty()
        || !plain(&input.username, 1024)
        || input
            .password
            .as_ref()
            .is_some_and(|password| password.is_empty() || !plain(password, 4096))
        || input.port == 0
        || !(1..=32).contains(&input.connections)
    {
        return Err(invalid("invalid_downloader_configuration"));
    }
    if !input.tls
        && !host
            .parse::<std::net::IpAddr>()
            .is_ok_and(|address| address.is_loopback())
    {
        return Err(invalid("downloader_encryption_required"));
    }
    if input
        .vpn_country
        .as_ref()
        .is_some_and(|code| code.len() != 2 || !code.bytes().all(|byte| byte.is_ascii_alphabetic()))
    {
        return Err(invalid("invalid_vpn_configuration"));
    }
    if let Some(secret) = &input.vpn_secret {
        let valid = match input.vpn {
            Vpn::None => false,
            Vpn::Nordvpn => !secret.trim().is_empty() && plain(secret.trim(), 512),
            Vpn::Wireguard => secret.len() <= 8192 && WireGuard::parse(secret).is_ok(),
        };
        if !valid {
            return Err(invalid("invalid_vpn_configuration"));
        }
    }
    Ok(())
}

#[utoipa::path(
    get,
    path = "/settings/downloader",
    operation_id = "get_downloader_settings",
    tag = "settings",
    summary = "Get download client settings",
    description = "Returns the built-in download client's connection, speed and storage settings. Administrators only.",
    responses((status = 200, description = "OK", body = DownloaderSettings)),
    extensions(("x-pureportal" = json!({"mcp": "catalog", "area": "downloads", "synonyms": ["usenet", "nzb client", "download settings"]})))
)]
pub async fn view(
    State(state): State<AppState>,
    headers: HeaderMap,
) -> ApiResult<Json<DownloaderSettings>> {
    let identity = auth::authenticate(&state, &headers).await?;
    identity.require_admin()?;
    let stored = load(&state.db).await?;
    let (status, message, public_address, checked_at): (
        String,
        Option<String>,
        Option<String>,
        Option<DateTime<Utc>>,
    ) = sqlx::query_as(
        "SELECT state,state_message,public_address,checked_at FROM downloader_settings",
    )
    .fetch_one(&state.db)
    .await?;
    Ok(Json(DownloaderSettings {
        host: stored.host.clone(),
        port: stored.port as u16,
        username: stored.username.clone(),
        has_password: stored.encrypted_password.is_some(),
        connections: stored.connections as u16,
        tls: stored.tls,
        vpn: stored.vpn(),
        vpn_country: stored.vpn_country.clone(),
        has_vpn_secret: stored.encrypted_vpn_secret.is_some(),
        keep_free: stored.keep_free as u64,
        state: match status.as_str() {
            "connecting" => DownloaderState::Connecting,
            "ready" => DownloaderState::Ready,
            "failed" => DownloaderState::Failed,
            _ => DownloaderState::Unconfigured,
        },
        message,
        public_address,
        checked_at,
    }))
}

#[utoipa::path(
    put,
    path = "/settings/downloader",
    operation_id = "update_downloader_settings",
    tag = "settings",
    summary = "Change download client settings",
    description = "Sets the built-in download client's servers, connections and speed limits. Administrators with approved settings access only.",
    request_body = DownloaderUpdate,
    responses((status = 200, description = "OK", body = DownloaderSettings)),
    extensions(("x-pureportal" = json!({"mcp": "excluded", "area": "downloads", "reason": "Server settings take the administrator's PIN or password"})))
)]
pub async fn update(
    State(state): State<AppState>,
    headers: HeaderMap,
    Json(input): Json<DownloaderUpdate>,
) -> ApiResult<Json<DownloaderSettings>> {
    let identity = auth::authenticate(&state, &headers).await?;
    identity.require_settings()?;
    validate(&input)?;
    let encrypt = |value: &str| {
        security::encrypt(value, &state.config.master_key)
            .map_err(|_| ApiError(StatusCode::INTERNAL_SERVER_ERROR, "encryption_failed"))
    };
    let mut tx = state.db.begin().await?;
    let (current_password, current_vpn, current_secret): (Option<String>, String, Option<String>) =
        sqlx::query_as("SELECT encrypted_password,vpn,encrypted_vpn_secret FROM downloader_settings FOR UPDATE")
            .fetch_one(&mut *tx)
            .await?;
    let password = match &input.password {
        Some(password) => Some(encrypt(password)?),
        None => current_password,
    };
    if password.is_none() {
        return Err(invalid("downloader_password_required"));
    }
    let secret = match (input.vpn, &input.vpn_secret) {
        (Vpn::None, _) => None,
        (_, Some(secret)) => Some(encrypt(secret.trim())?),
        (vpn, None) if vpn.value() == current_vpn => current_secret,
        (_, None) => return Err(invalid("vpn_secret_required")),
    };
    let country = (input.vpn == Vpn::Nordvpn)
        .then(|| {
            input
                .vpn_country
                .as_ref()
                .map(|code| code.to_ascii_uppercase())
        })
        .flatten();
    sqlx::query("UPDATE downloader_settings SET host=$1,port=$2,username=$3,encrypted_password=$4,connections=$5,tls=$6,vpn=$7,encrypted_vpn_secret=$8,vpn_country=$9,state='connecting',state_message=NULL,public_address=NULL,revision=revision+1,updated_at=now()")
        .bind(input.host.trim())
        .bind(i32::from(input.port))
        .bind(input.username.trim())
        .bind(password)
        .bind(i32::from(input.connections))
        .bind(input.tls)
        .bind(input.vpn.value())
        .bind(secret)
        .bind(country)
        .execute(&mut *tx)
        .await?;
    tx.commit().await?;
    view(State(state), headers).await
}

#[utoipa::path(
    put,
    path = "/settings/download-space",
    operation_id = "update_download_space",
    tag = "settings",
    summary = "Change download storage",
    description = "Sets where the download client stores downloads and how much space it keeps free. Administrators with approved settings access only.",
    request_body = DownloaderSpaceUpdate,
    responses((status = 200, description = "OK", body = DownloaderSettings)),
    extensions(("x-pureportal" = json!({"mcp": "excluded", "area": "downloads", "reason": "Server settings take the administrator's PIN or password"})))
)]
pub async fn update_space(
    State(state): State<AppState>,
    headers: HeaderMap,
    Json(input): Json<DownloaderSpaceUpdate>,
) -> ApiResult<Json<DownloaderSettings>> {
    let identity = auth::authenticate(&state, &headers).await?;
    identity.require_settings()?;
    if !(SMALLEST_KEEP_FREE..=LARGEST_KEEP_FREE).contains(&input.keep_free) {
        return Err(invalid("invalid_download_keep_free"));
    }
    sqlx::query("UPDATE downloader_settings SET keep_free=$1,updated_at=now()")
        .bind(input.keep_free as i64)
        .execute(&state.db)
        .await?;
    view(State(state), headers).await
}

#[utoipa::path(
    post,
    path = "/download-clients/reconnect",
    operation_id = "reconnect_download_client",
    tag = "downloads",
    summary = "Reconnect the download client",
    description = "Drops and reopens the download client's server connections, for example after changing network settings. Administrators only.",
    responses((status = 200, description = "OK", body = DownloaderSettings)),
    extensions(("x-pureportal" = json!({"mcp": "catalog", "area": "downloads", "synonyms": ["restart downloads", "reconnect"]})))
)]
pub async fn reconnect(
    State(state): State<AppState>,
    headers: HeaderMap,
) -> ApiResult<Json<DownloaderSettings>> {
    let identity = auth::authenticate(&state, &headers).await?;
    identity.require_admin()?;
    let changed = sqlx::query("UPDATE downloader_settings SET state='connecting',state_message=NULL,public_address=NULL,revision=revision+1,updated_at=now() WHERE host<>'' AND encrypted_password IS NOT NULL")
        .execute(&state.db)
        .await?
        .rows_affected();
    if changed == 0 {
        return Err(ApiError(StatusCode::CONFLICT, "downloader_unconfigured"));
    }
    view(State(state), headers).await
}

#[cfg(test)]
mod tests {
    use super::*;

    fn input() -> DownloaderUpdate {
        DownloaderUpdate {
            host: "news.example.com".into(),
            port: 563,
            username: "reader".into(),
            password: Some("secret".into()),
            connections: 10,
            tls: true,
            vpn: Vpn::None,
            vpn_secret: None,
            vpn_country: None,
        }
    }

    #[test]
    fn settings_require_an_encrypted_news_server_and_a_valid_vpn() {
        assert!(validate(&input()).is_ok());
        assert!(
            validate(&DownloaderUpdate {
                tls: false,
                ..input()
            })
            .is_err()
        );
        assert!(
            validate(&DownloaderUpdate {
                connections: 0,
                ..input()
            })
            .is_err()
        );
        assert!(
            validate(&DownloaderUpdate {
                host: " ".into(),
                ..input()
            })
            .is_err()
        );
        assert!(
            validate(&DownloaderUpdate {
                vpn: Vpn::Wireguard,
                vpn_secret: Some("not a config".into()),
                ..input()
            })
            .is_err()
        );
        assert!(
            validate(&DownloaderUpdate {
                vpn: Vpn::Nordvpn,
                vpn_secret: Some("token".into()),
                vpn_country: Some("DEU".into()),
                ..input()
            })
            .is_err()
        );
        assert!(
            validate(&DownloaderUpdate {
                vpn: Vpn::Nordvpn,
                vpn_secret: Some("token".into()),
                vpn_country: Some("de".into()),
                ..input()
            })
            .is_ok()
        );
    }
}
