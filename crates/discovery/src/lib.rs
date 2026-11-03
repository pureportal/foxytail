use anyhow::{Context, Result, ensure};
use serde::Serialize;
use url::Url;
use uuid::Uuid;

pub const SERVICE_TYPE: &str = "_foxytail._tcp.local.";

pub fn https_origin(origin: &str) -> Result<String> {
    ensure!(
        origin == origin.trim()
            && !origin
                .chars()
                .any(|character| character.is_control() || character == '\\'),
        "Invalid discovery URL"
    );
    let url = Url::parse(origin).context("Invalid discovery URL")?;
    ensure!(
        url.scheme() == "https"
            && url.host().is_some()
            && url.username().is_empty()
            && url.password().is_none()
            && url.path() == "/"
            && url.query().is_none()
            && url.fragment().is_none(),
        "Discovery requires an HTTPS origin without credentials, path, query or fragment"
    );
    let origin = url.origin().ascii_serialization();
    ensure!(origin.len() <= 240, "Discovery URL is too long");
    Ok(origin)
}

#[derive(Clone, Debug, Eq, PartialEq, Serialize)]
pub struct Candidate {
    pub server_id: Uuid,
    pub origin: String,
    pub name: String,
}

impl Candidate {
    pub fn new(server_id: Uuid, origin: &str, name: &str) -> Result<Self> {
        let origin = https_origin(origin)?;
        ensure!(
            !name.is_empty()
                && name == name.trim()
                && name.len() <= 240
                && name.encode_utf16().count() <= 80
                && !name.chars().any(|character| character.is_control()
                    || matches!(character, '\u{061c}' | '\u{200e}' | '\u{200f}' | '\u{202a}'..='\u{202e}' | '\u{2066}'..='\u{2069}')),
            "Discovery name must contain 1 to 80 visible characters"
        );
        ensure!(!server_id.is_nil(), "Invalid discovery server identity");
        Ok(Self {
            server_id,
            origin,
            name: name.into(),
        })
    }

    pub fn from_service(service: &mdns_sd::ResolvedService) -> Result<Self> {
        ensure!(
            service.ty_domain == SERVICE_TYPE,
            "Unexpected discovery service type"
        );
        ensure!(
            service.get_property_val_str("api") == Some("1"),
            "Unsupported discovery version"
        );
        let server_id = service
            .get_property_val_str("id")
            .context("Missing discovery identity")?;
        let candidate = Self::new(
            server_id.parse().context("Invalid discovery identity")?,
            service
                .get_property_val_str("url")
                .context("Missing discovery URL")?,
            service
                .get_property_val_str("name")
                .context("Missing discovery name")?,
        )?;
        ensure!(
            server_id == candidate.server_id.to_string(),
            "Noncanonical discovery identity"
        );
        ensure!(
            service.get_property_val_str("url") == Some(candidate.origin.as_str()),
            "Noncanonical discovery URL"
        );
        ensure!(
            Url::parse(&candidate.origin)?.port_or_known_default() == Some(service.port),
            "Discovery port mismatch"
        );
        Ok(candidate)
    }
}
mod network;

pub use mdns_sd::DaemonEvent;
pub use network::{Advertisement, browse};
