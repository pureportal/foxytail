use super::release_name::{ReleaseCodec, ReleaseHdr, ReleaseTraits};
use crate::wanted::models::ReleasePreferences;
use chrono::{DateTime, Utc};
use serde::{Deserialize, Serialize};
use uuid::Uuid;

#[derive(Clone, Debug, Deserialize, Serialize, utoipa::ToSchema)]
#[schema(rename_all = "camelCase")]
pub struct SearchCapability {
    pub function: String,
    pub available: bool,
    pub parameters: Vec<String>,
}

#[derive(Clone, Debug, Deserialize, Serialize, utoipa::ToSchema)]
#[schema(rename_all = "camelCase")]
pub struct Category {
    pub id: u32,
    pub name: String,
    pub parent_id: Option<u32>,
}

#[derive(Clone, Debug, Deserialize, Serialize, utoipa::ToSchema)]
#[schema(rename_all = "camelCase")]
pub struct IndexerCapabilities {
    pub max_limit: u32,
    pub searches: Vec<SearchCapability>,
    pub categories: Vec<Category>,
}

#[derive(Clone, Debug, Deserialize, Serialize, utoipa::ToSchema)]
#[schema(rename_all = "camelCase")]
pub struct IndexedRelease {
    #[schema(schema_with = crate::api::untrusted_text)]
    pub title: String,
    pub size: u64,
    pub published_at: Option<DateTime<Utc>>,
    pub categories: Vec<u32>,
    pub passworded: bool,
    pub inner_archive: bool,
    pub language: Option<String>,
    pub release_group: Option<String>,
    pub imdb_id: Option<String>,
    #[serde(default)]
    pub tmdb_id: Option<String>,
    pub season: Option<u32>,
    pub episode: Option<u32>,
    #[serde(default)]
    #[schema(schema_with = crate::api::untrusted_optional_text)]
    pub subtitles: Option<String>,
}

#[derive(Clone, Debug, Default, PartialEq, Eq, Deserialize, Serialize, utoipa::ToSchema)]
#[serde(rename_all = "snake_case")]
pub enum ReleaseFormat {
    #[default]
    Any,
    Flac,
    Mp3,
}

#[derive(Clone, Debug, Default, Deserialize, Serialize, utoipa::ToSchema)]
#[schema(rename_all = "camelCase")]
#[serde(default)]
pub struct ReleasePolicy {
    pub format: ReleaseFormat,
    pub resolution: Option<u16>,
    pub fallback_resolution: Option<u16>,
    pub fallback_after_hours: u32,
    pub language: Option<String>,
    pub preferences: ReleasePreferences,
    pub upgrade: Option<UpgradeBaseline>,
}

#[derive(Clone, Debug, PartialEq, Eq, Deserialize, Serialize, utoipa::ToSchema)]
#[schema(rename_all = "camelCase")]
pub struct UpgradeBaseline {
    pub resolution: u16,
    pub score: i32,
    pub languages: Vec<String>,
    pub codec: ReleaseCodec,
    pub hdr: ReleaseHdr,
    pub bitrate_kbps: Option<u32>,
    pub breakdown: Vec<ScoreLine>,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Deserialize, Serialize, utoipa::ToSchema)]
#[serde(rename_all = "snake_case")]
pub enum UpgradeGain {
    Resolution,
    Quality,
    Efficiency,
}

#[derive(Clone, Debug, PartialEq, Eq, Deserialize, Serialize, utoipa::ToSchema)]
#[schema(rename_all = "camelCase")]
pub struct UpgradeComparison {
    pub gain: Option<UpgradeGain>,
    pub points: i32,
    pub bitrate_percent: Option<u32>,
    pub changes: Vec<ScoreLine>,
}

#[derive(Clone, Debug, PartialEq, Eq, Deserialize, Serialize, utoipa::ToSchema)]
#[schema(rename_all = "camelCase")]
pub struct ScoreLine {
    pub code: String,
    pub points: i32,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub label: Option<String>,
}

#[derive(Clone, Debug, Default, PartialEq, Eq, Deserialize, Serialize, utoipa::ToSchema)]
#[schema(rename_all = "camelCase")]
pub struct ReleaseCoverage {
    pub episodes: u32,
    pub missing: u32,
}

#[derive(Clone, Debug, Deserialize, Serialize, utoipa::ToSchema)]
#[schema(rename_all = "camelCase")]
pub struct ReleaseAssessment {
    pub eligible: bool,
    pub review_required: bool,
    pub score: i32,
    pub reasons: Vec<String>,
    pub format: ReleaseFormat,
    #[serde(default)]
    pub traits: ReleaseTraits,
    #[serde(default)]
    pub breakdown: Vec<ScoreLine>,
    #[serde(default)]
    pub coverage: Option<ReleaseCoverage>,
    #[serde(default)]
    pub upgrade: Option<UpgradeComparison>,
}

#[derive(Clone, Deserialize, Serialize, utoipa::ToSchema)]
#[schema(rename_all = "camelCase")]
pub struct ReleaseCandidate {
    pub id: Uuid,
    pub search_id: Uuid,
    pub indexer_id: Uuid,
    pub release: IndexedRelease,
    pub assessment: ReleaseAssessment,
    pub created_at: DateTime<Utc>,
}

#[derive(Deserialize, Serialize, utoipa::ToSchema)]
#[schema(rename_all = "camelCase")]
pub struct ReleaseSearchResult {
    pub id: Uuid,
    pub total: u64,
    pub candidates: Vec<ReleaseCandidate>,
    pub next_offset: Option<u32>,
}

#[derive(Deserialize, Serialize, utoipa::ToSchema)]
#[schema(rename_all = "camelCase")]
pub struct ReleaseSearchSummary {
    pub id: Uuid,
    pub indexer_id: Uuid,
    pub total: u64,
    pub loaded: u64,
    pub next_offset: Option<u32>,
    pub expires_at: DateTime<Utc>,
}

#[derive(Deserialize, Serialize, utoipa::ToSchema)]
#[schema(rename_all = "camelCase")]
pub struct ReleasePage {
    pub items: Vec<ReleaseCandidate>,
    pub cursor: String,
    pub next_cursor: Option<String>,
    pub search: Option<ReleaseSearchSummary>,
}
