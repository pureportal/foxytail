pub mod api;
pub mod licence_file;
#[cfg(test)]
#[allow(dead_code)]
#[path = "../tests/support/licence.rs"]
pub(crate) mod test_licence;

use crate::{AppState, config::Config, error::ApiError};
use axum::{extract::FromRef, http::StatusCode};
use pureportal_billing::{
    BillingError, EntitlementSnapshot, FileCredentialStore, HubClient, LicenceClient,
    LicenceClientConfig, LicenceState, SERVER_REFRESH_INTERVAL,
    catalog::{BillingApp, Channel},
};
use std::sync::Arc;

pub const HARDWARE_TRANSCODING: &str = "transcoding.hardware";
pub const OFFLINE_DOWNLOADS: &str = "offline.downloads";
pub const STORAGE_BALANCING: &str = "storage.balancing";
pub const QUALITY_UPGRADES: &str = "acquisition.upgrades";
pub const SMART_PLAYLISTS: &str = "music.smart_playlists";

#[cfg(all(feature = "e2e-licence", not(debug_assertions)))]
compile_error!(
    "e2e-licence trusts a public test signing key, so it only builds without optimisations"
);

#[cfg(feature = "e2e-licence")]
fn e2e_licence_key() -> pureportal_billing::PublicLicenceKey {
    pureportal_billing::PublicLicenceKey {
        kty: "OKP".into(),
        crv: "Ed25519".into(),
        kid: "test-foxytail".into(),
        x: "6kpsY-KcUgq-9VB7Ey7F-ZVHdq6-vnuSQh7qaRRG0iw".into(),
    }
}

pub fn app() -> &'static BillingApp {
    pureportal_billing::catalog::app("foxytail").expect("the billing catalogue lists foxytail")
}

pub fn client(config: &Config) -> Result<LicenceClient, BillingError> {
    let name = match config.public_url.as_ref().and_then(|url| url.host_str()) {
        Some(host) => format!("Foxytail {host}"),
        None => "Foxytail".to_owned(),
    };
    let mut licence = LicenceClientConfig::new(
        app(),
        name,
        Channel::Web,
        config.billing.environment,
        Arc::new(FileCredentialStore::in_data_dir(
            &config.licence_directory(),
        )),
    )?;
    licence.hub = HubClient::new(&config.account_url)?;
    #[cfg(feature = "e2e-licence")]
    licence.keys.push(e2e_licence_key());
    LicenceClient::new(licence)
}

impl FromRef<AppState> for Arc<LicenceClient> {
    fn from_ref(state: &AppState) -> Self {
        state.licence.clone()
    }
}

pub fn snapshot(licence: &LicenceClient) -> EntitlementSnapshot {
    match licence.current() {
        Ok(current) => current.snapshot,
        Err(error) => {
            tracing::warn!(error_code = "licence_unreadable", %error, "Licence unreadable");
            EntitlementSnapshot::free(app())
        }
    }
}

pub fn entitled(state: &AppState, entitlement: &str) -> bool {
    snapshot(&state.licence).has(entitlement)
}

pub fn licensed_encoder<'a>(
    configured: Option<&'a str>,
    entitlements: &EntitlementSnapshot,
) -> Option<&'a str> {
    configured.filter(|_| entitlements.has(HARDWARE_TRANSCODING))
}

pub fn encoder(state: &AppState) -> Option<&str> {
    licensed_encoder(state.config.encoder.as_deref(), &snapshot(&state.licence))
}

pub async fn refresh(licence: &LicenceClient) -> Result<LicenceState, BillingError> {
    if licence.stored()?.is_none() {
        return licence.current();
    }
    licence.refresh().await
}

pub async fn run(state: AppState) {
    let mut timer = tokio::time::interval(SERVER_REFRESH_INTERVAL);
    timer.set_missed_tick_behavior(tokio::time::MissedTickBehavior::Delay);
    loop {
        timer.tick().await;
        if let Err(error) = refresh(&state.licence).await {
            tracing::warn!(error_code = "licence_refresh_failed", %error, "Licence refresh failed");
        }
    }
}

impl From<BillingError> for ApiError {
    fn from(error: BillingError) -> Self {
        match error {
            BillingError::EntitlementRequired { .. } => {
                ApiError(StatusCode::FORBIDDEN, "entitlement_required")
            }
            BillingError::PaymentsUnavailable => {
                ApiError(StatusCode::SERVICE_UNAVAILABLE, "payments_unavailable")
            }
            BillingError::Hub { reason, .. } if reason.as_deref() == Some("already_owned") => {
                ApiError(StatusCode::CONFLICT, "already_owned")
            }
            BillingError::Hub { status, .. } => {
                tracing::warn!(
                    error_code = "billing_rejected",
                    status,
                    "Billing hub refused"
                );
                ApiError(StatusCode::BAD_GATEWAY, "billing_rejected")
            }
            BillingError::Licence(_) => ApiError(StatusCode::BAD_REQUEST, "invalid_licence"),
            BillingError::StoreChannel(_) => ApiError(StatusCode::BAD_REQUEST, "invalid_channel"),
            BillingError::Storage(error) => {
                tracing::error!(error_code = "licence_storage_failure", %error, "Licence storage failed");
                ApiError(StatusCode::INTERNAL_SERVER_ERROR, "licence_storage_failure")
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn gated_keys_exist_in_the_catalogue() {
        let keys = app().entitlement_keys();
        for key in [
            HARDWARE_TRANSCODING,
            OFFLINE_DOWNLOADS,
            STORAGE_BALANCING,
            QUALITY_UPGRADES,
            SMART_PLAYLISTS,
        ] {
            assert!(keys.contains(&key), "{key}");
        }
    }
}
