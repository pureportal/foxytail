use crate::{metadata::providers::Reference, requests::scope::RequestScope};
use serde::{Deserialize, Serialize};
use uuid::Uuid;

#[derive(Clone, Deserialize, Serialize, utoipa::ToSchema)]
pub struct SearchProvider {
    pub id: Uuid,
    pub provider: String,
    pub name: String,
    pub kinds: Vec<String>,
}

#[derive(Clone, Deserialize, Serialize, utoipa::ToSchema)]
#[serde(deny_unknown_fields)]
pub struct ProviderSearchInput {
    pub integration_id: Uuid,
    pub query: String,
    pub kind: String,
    pub locale: String,
    #[serde(default = "first_page")]
    pub page: u32,
    pub entity: Option<String>,
}

fn first_page() -> u32 {
    1
}

#[derive(Clone, Debug, Deserialize, Serialize, utoipa::ToSchema)]
pub struct SearchHit {
    pub provider: String,
    pub reference: Reference,
    pub kind: String,
    pub title: String,
    pub original_title: Option<String>,
    pub year: Option<u16>,
    pub artist: Option<String>,
    pub author: Option<String>,
    pub disambiguation: Option<String>,
}

#[derive(Clone, Deserialize, Serialize, utoipa::ToSchema)]
pub struct SearchPage {
    pub page: u32,
    pub next_page: Option<u32>,
    pub items: Vec<SearchHit>,
}

#[derive(Clone, Deserialize, Serialize, utoipa::ToSchema)]
#[serde(deny_unknown_fields)]
pub struct ProviderRequestInput {
    pub integration_id: Uuid,
    pub reference: Reference,
    pub kind: String,
    #[serde(default)]
    pub scope: RequestScope,
    #[serde(default)]
    pub protected: bool,
    #[serde(default)]
    pub languages: Vec<String>,
    #[serde(default)]
    pub resolution: Option<u16>,
}
