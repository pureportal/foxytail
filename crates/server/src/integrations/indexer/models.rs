use super::{release_name::ReleaseTraits, rules::DecisionRule};
use chrono::{DateTime, Utc};
use serde::{Deserialize, Serialize};
use std::collections::BTreeMap;
use uuid::Uuid;

#[derive(Clone, Debug, Deserialize, Serialize, utoipa::ToSchema)]
pub struct SearchCapability {
    pub function: String,
    pub available: bool,
    pub parameters: Vec<String>,
}

#[derive(Clone, Debug, Deserialize, Serialize, utoipa::ToSchema)]
pub struct Category {
    pub id: u32,
    pub name: String,
    pub parent_id: Option<u32>,
}

#[derive(Clone, Debug, Deserialize, Serialize, utoipa::ToSchema)]
pub struct IndexerCapabilities {
    pub max_limit: u32,
    pub searches: Vec<SearchCapability>,
    pub categories: Vec<Category>,
}

#[derive(Clone, Debug, Deserialize, Serialize, utoipa::ToSchema)]
pub struct IndexedRelease {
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
    pub subtitles: Option<String>,
}

#[derive(Clone, Debug, Default, PartialEq, Eq, Deserialize, Serialize, utoipa::ToSchema)]
#[serde(rename_all = "snake_case")]
pub enum ReleaseFormat {
    #[default]
    Any,
    Flac,
    Mp3,
    Video720p,
    Video1080p,
    Video2160p,
}

#[derive(Clone, Copy, Debug, Default, PartialEq, Eq, Deserialize, Serialize, utoipa::ToSchema)]
#[serde(rename_all = "snake_case")]
pub enum QualityTier {
    #[default]
    Balanced,
    Best,
    Compact,
}

#[derive(Clone, Copy, Debug, Default, PartialEq, Eq, Deserialize, Serialize, utoipa::ToSchema)]
#[serde(rename_all = "snake_case")]
pub enum Preference {
    Block,
    Avoid,
    #[default]
    Neutral,
    Prefer,
    Require,
}

#[derive(Clone, Debug, Default, Deserialize, Serialize, utoipa::ToSchema)]
#[serde(default, deny_unknown_fields)]
pub struct TraitPreferences {
    pub source: BTreeMap<String, Preference>,
    pub codec: BTreeMap<String, Preference>,
    pub hdr: BTreeMap<String, Preference>,
    pub audio: BTreeMap<String, Preference>,
    pub extras: BTreeMap<String, Preference>,
}

#[derive(Clone, Copy, Debug, Default, PartialEq, Eq, Deserialize, Serialize, utoipa::ToSchema)]
#[serde(rename_all = "snake_case")]
pub enum PackPreference {
    #[default]
    Automatic,
    Prefer,
    EpisodesOnly,
    PacksOnly,
}

#[derive(Clone, Debug, Default, Deserialize, Serialize, utoipa::ToSchema)]
#[serde(default, deny_unknown_fields)]
pub struct ReleasePolicy {
    pub format: ReleaseFormat,
    pub tier: QualityTier,
    pub target_resolution: Option<u16>,
    pub match_library_resolution: bool,
    pub accepted_resolutions: Vec<u16>,
    pub min_size: Option<u64>,
    pub max_size: Option<u64>,
    pub min_gb_per_hour: Option<f64>,
    pub max_gb_per_hour: Option<f64>,
    pub language: Option<String>,
    pub preferred_languages: Vec<String>,
    pub required_words: Vec<String>,
    pub excluded_words: Vec<String>,
    pub preferred_groups: Vec<String>,
    pub blocked_groups: Vec<String>,
    pub preferences: TraitPreferences,
    pub packs: PackPreference,
    pub minimum_score: Option<i32>,
    pub wait_hours: u32,
    pub wait_bypass_score: Option<i32>,
    pub confirm_downloads: bool,
    pub rules: Vec<DecisionRule>,
}

#[derive(Clone, Debug, Deserialize, Serialize, utoipa::ToSchema)]
pub struct ScoreLine {
    pub code: String,
    pub points: i32,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub label: Option<String>,
}

#[derive(Clone, Debug, Default, PartialEq, Eq, Deserialize, Serialize, utoipa::ToSchema)]
pub struct ReleaseCoverage {
    pub episodes: u32,
    pub missing: u32,
}

#[derive(Clone, Debug, Deserialize, Serialize, utoipa::ToSchema)]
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
}

#[derive(Clone, Deserialize, Serialize, utoipa::ToSchema)]
pub struct ReleaseCandidate {
    pub id: Uuid,
    pub search_id: Uuid,
    pub indexer_id: Uuid,
    pub release: IndexedRelease,
    pub assessment: ReleaseAssessment,
    pub created_at: DateTime<Utc>,
}

#[derive(Deserialize, Serialize, utoipa::ToSchema)]
pub struct ReleaseSearchResult {
    pub id: Uuid,
    pub total: u64,
    pub candidates: Vec<ReleaseCandidate>,
    pub next_offset: Option<u32>,
}

#[derive(Deserialize, Serialize, utoipa::ToSchema)]
pub struct ReleaseSearchSummary {
    pub id: Uuid,
    pub indexer_id: Uuid,
    pub total: u64,
    pub loaded: u64,
    pub next_offset: Option<u32>,
    pub expires_at: DateTime<Utc>,
}

#[derive(Deserialize, Serialize, utoipa::ToSchema)]
pub struct ReleasePage {
    pub items: Vec<ReleaseCandidate>,
    pub cursor: String,
    pub next_cursor: Option<String>,
    pub search: Option<ReleaseSearchSummary>,
}
