use crate::{metadata::providers::Reference, requests::scope::RequestScope};
use serde::{Deserialize, Serialize};
use uuid::Uuid;

#[derive(Clone, Deserialize, Serialize, utoipa::ToSchema)]
#[schema(rename_all = "camelCase")]
pub struct SearchProvider {
    pub id: Uuid,
    pub provider: String,
    pub name: String,
    pub kinds: Vec<String>,
}

#[derive(Clone, Deserialize, Serialize, utoipa::ToSchema)]
#[schema(rename_all = "camelCase")]
#[serde(deny_unknown_fields)]
pub struct ProviderSearchInput {
    pub integration_id: Uuid,
    #[schema(max_length = 200)]
    pub query: String,
    #[schema(max_length = 40)]
    pub kind: String,
    #[schema(max_length = 35)]
    pub locale: String,
    #[serde(default = "first_page")]
    #[schema(minimum = 1, maximum = 1000)]
    pub page: u32,
    #[schema(max_length = 40)]
    pub entity: Option<String>,
}

fn first_page() -> u32 {
    1
}

#[derive(Clone, Debug, Deserialize, Serialize, utoipa::ToSchema)]
#[schema(rename_all = "camelCase")]
pub struct SearchHit {
    pub provider: String,
    pub reference: Reference,
    pub kind: String,
    pub title: String,
    pub original_title: Option<String>,
    pub year: Option<u16>,
    pub artist: Option<String>,
    pub author: Option<String>,
    #[schema(schema_with = crate::api::untrusted_optional_text)]
    pub disambiguation: Option<String>,
}

#[derive(Clone, Deserialize, Serialize, utoipa::ToSchema)]
#[schema(rename_all = "camelCase")]
pub struct SearchPage {
    pub page: u32,
    pub next_page: Option<u32>,
    pub items: Vec<SearchHit>,
}

#[derive(Clone, Deserialize, Serialize, utoipa::ToSchema)]
#[schema(rename_all = "camelCase")]
#[serde(deny_unknown_fields)]
pub struct ProviderRequestInput {
    pub integration_id: Uuid,
    pub reference: Reference,
    #[schema(max_length = 40)]
    pub kind: String,
    #[serde(default)]
    #[schema(schema_with = crate::api::closed_variants::<RequestScope>)]
    pub scope: RequestScope,
    #[serde(default)]
    pub protected: bool,
    #[serde(default)]
    #[schema(schema_with = crate::api::languages)]
    pub languages: Vec<String>,
    #[serde(default)]
    pub resolution: Option<u16>,
}
