use chrono::{DateTime, Utc};
use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::collections::BTreeMap;
use utoipa::ToSchema;
use uuid::Uuid;

#[derive(Clone, Serialize, Deserialize, ToSchema)]
#[schema(rename_all = "camelCase")]
pub struct Chapter {
    pub index: u32,
    pub title: Option<String>,
    pub start: f64,
    pub end: f64,
}

#[derive(Serialize, Deserialize, ToSchema)]
#[schema(rename_all = "camelCase")]
pub struct Id {
    pub id: Uuid,
}
#[derive(Serialize, Deserialize, ToSchema)]
#[schema(rename_all = "camelCase")]
pub struct JobId {
    pub job_id: Uuid,
}
#[derive(Serialize, Deserialize, ToSchema)]
#[schema(rename_all = "camelCase")]
pub struct Expiry {
    pub expires_at: DateTime<Utc>,
}
#[derive(Serialize, Deserialize, ToSchema)]
#[schema(rename_all = "camelCase")]
pub struct Error {
    pub error: String,
}
#[derive(Serialize, Deserialize, ToSchema)]
#[schema(rename_all = "camelCase")]
pub struct Discovery {
    pub server_id: Uuid,
    pub display_name: String,
    pub api_version: String,
    pub version: String,
    pub pairing_supported: bool,
}
#[derive(Serialize, Deserialize, ToSchema)]
#[schema(rename_all = "camelCase")]
pub struct ConnectionOptions {
    pub server_id: Uuid,
    pub public_url: String,
    pub local_http: bool,
}
#[derive(Serialize, Deserialize, ToSchema)]
#[schema(rename_all = "camelCase")]
pub struct ServerCapabilities {
    pub server_id: Uuid,
    pub api_version: String,
    pub delivery: Vec<String>,
    pub video_transcoding: bool,
    pub assistant: bool,
    pub speech: bool,
}
#[derive(Serialize, Deserialize, ToSchema)]
#[schema(rename_all = "camelCase")]
pub struct LibraryFolder {
    pub id: Uuid,
    pub kind: String,
    pub section: crate::catalog::sections::Section,
    pub root: String,
    pub path: String,
    pub available: bool,
    pub free_bytes: Option<u64>,
    pub total_bytes: Option<u64>,
}
#[derive(Serialize, Deserialize, ToSchema)]
#[schema(rename_all = "camelCase")]
pub struct Library {
    pub id: Uuid,
    pub name: String,
    pub kinds: Vec<String>,
    pub folders: Vec<LibraryFolder>,
    pub protected: bool,
    pub balanced: bool,
    pub available: bool,
    pub count: i64,
    pub scanned_at: Option<DateTime<Utc>>,
    #[serde(default)]
    pub parent_id: Option<Uuid>,
}
#[derive(Serialize, Deserialize, ToSchema)]
#[schema(rename_all = "camelCase")]
pub struct Item {
    pub id: Uuid,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub series_id: Option<Uuid>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub episode_id: Option<Uuid>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub movie_id: Option<Uuid>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub release_id: Option<Uuid>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub parent_title: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub group_size: Option<i64>,
    pub title: String,
    pub kind: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub category: Option<crate::catalog::filters::category::TitleCategory>,
    pub library_id: Uuid,
    pub protected: bool,
    #[schema(schema_with = crate::api::untrusted_fields)]
    pub metadata: BTreeMap<String, Value>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub available: Option<bool>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub external_ids: Option<BTreeMap<String, Value>>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub position: Option<f64>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub duration: Option<f64>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub watched: Option<bool>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub revision: Option<i64>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub favorite: Option<bool>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub watchlisted: Option<bool>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub artwork: Option<crate::artwork::models::ArtworkRef>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub resolution: Option<i16>,
}
#[derive(Serialize, Deserialize, ToSchema)]
#[schema(rename_all = "camelCase")]
pub struct CatalogPage {
    pub items: Vec<Item>,
    pub next_cursor: Option<String>,
}
#[derive(Serialize, Deserialize, ToSchema)]
#[schema(rename_all = "camelCase")]
pub struct PlaybackSession {
    pub session_id: Uuid,
    pub file_id: Uuid,
    pub source_fingerprint: String,
    pub media_url: String,
    pub subtitle_url: Option<String>,
    pub preview_url: Option<String>,
    pub expires_at: DateTime<Utc>,
    pub plan: crate::playback::Decision,
}
#[derive(Serialize, Deserialize, ToSchema)]
#[schema(rename_all = "camelCase")]
pub struct Revision {
    pub revision: i64,
}
#[derive(Serialize, Deserialize, ToSchema)]
#[schema(rename_all = "camelCase")]
pub struct RequestState {
    pub id: Uuid,
    pub status: String,
}
#[derive(Serialize, Deserialize, ToSchema)]
#[schema(rename_all = "camelCase")]
pub struct RequestSearchSummary {
    pub found: i64,
    pub usable: i64,
    pub rejected: i64,
    pub reason: Option<String>,
}
#[derive(Serialize, Deserialize, ToSchema)]
#[schema(rename_all = "camelCase")]
pub struct RequestActivity {
    pub monitor_error: Option<String>,
    pub last_search_at: Option<DateTime<Utc>>,
    pub next_search_at: Option<DateTime<Utc>>,
    pub searching: bool,
    pub target_library: Option<String>,
    pub last_search: Option<RequestSearchSummary>,
    pub policy: crate::integrations::indexer::models::ReleasePolicy,
}
#[derive(Serialize, Deserialize, ToSchema)]
#[schema(rename_all = "camelCase")]
pub struct RequestDownload {
    pub status: String,
    pub download_id: Option<String>,
    pub percentage: Option<f64>,
    pub downloaded: Option<u64>,
    pub size: Option<u64>,
    pub speed: Option<f64>,
    pub waiting: Option<DownloadWait>,
    pub ahead: Option<i64>,
    #[schema(schema_with = crate::api::untrusted_optional_text)]
    pub release_title: Option<String>,
    pub release_size: Option<u64>,
    pub score: Option<i32>,
    pub traits: Option<crate::integrations::indexer::release_name::ReleaseTraits>,
    pub library: Option<String>,
    #[serde(default)]
    pub skipped: Vec<SkippedFile>,
}
#[derive(Serialize, Deserialize, ToSchema)]
#[serde(rename_all = "snake_case")]
pub enum DownloadWait {
    DiskSpace,
    Connection,
}
#[derive(Serialize, Deserialize, ToSchema)]
#[schema(rename_all = "camelCase")]
pub struct SkippedFile {
    pub path: String,
    pub reason: String,
}
#[derive(Serialize, Deserialize, ToSchema)]
#[schema(rename_all = "camelCase")]
pub struct EpisodeSummary {
    pub total: i64,
    pub available: i64,
    pub released: i64,
}
#[derive(Serialize, Deserialize, ToSchema)]
#[schema(rename_all = "camelCase")]
pub struct RequestSummary {
    pub active: i64,
    pub attention: i64,
    pub approval: i64,
}
#[derive(Serialize, Deserialize, ToSchema)]
#[schema(rename_all = "camelCase")]
pub struct MediaRequest {
    #[serde(default)]
    pub activity: Option<RequestActivity>,
    #[serde(default)]
    pub assistant: Option<RequestAssistant>,
    #[serde(default)]
    pub languages: Vec<String>,
    #[serde(default)]
    pub library_languages: Vec<String>,
    #[serde(default)]
    pub download: Option<RequestDownload>,
    #[serde(default)]
    pub poster: Option<String>,
    #[serde(default)]
    pub year: Option<u16>,
    #[serde(default)]
    pub episode_summary: Option<EpisodeSummary>,
    pub retry_at: Option<DateTime<Utc>>,
    pub automatic_acquisition: bool,
    pub automatic: bool,
    #[serde(default)]
    pub requested_by: Vec<String>,
    #[serde(default)]
    pub release: Option<RequestRelease>,
    pub submission_pending: bool,
    pub submission_operation_id: Option<Uuid>,
    pub id: Uuid,
    pub title: String,
    pub kind: String,
    pub provider: Option<String>,
    pub external_id: Option<String>,
    pub protected: bool,
    pub status: String,
    #[schema(schema_with = crate::api::untrusted_optional_text)]
    pub reason: Option<String>,
    pub created_at: DateTime<Utc>,
    pub updated_at: DateTime<Utc>,
    pub scope: crate::requests::scope::RequestScope,
    #[serde(default)]
    pub resolution: Option<u16>,
    #[serde(default)]
    pub upgrade: bool,
}
#[derive(Serialize, Deserialize, ToSchema)]
#[schema(rename_all = "camelCase")]
pub struct RequestRelease {
    pub date: Option<chrono::NaiveDate>,
    pub home_date: Option<chrono::NaiveDate>,
}
#[derive(Serialize, Deserialize, ToSchema)]
#[schema(rename_all = "camelCase")]
pub struct RequestAssistant {
    pub task: crate::ai::Task,
    pub result: Option<crate::ai::RunResult>,
    #[schema(schema_with = crate::api::untrusted_text)]
    pub summary: String,
    pub created_at: DateTime<Utc>,
}
#[derive(Serialize, Deserialize, ToSchema)]
#[schema(rename_all = "camelCase")]
pub struct RequestHistory {
    pub id: i64,
    pub request_id: Uuid,
    pub status: String,
    #[schema(schema_with = crate::api::untrusted_optional_text)]
    pub reason: Option<String>,
    pub created_at: DateTime<Utc>,
}
#[derive(Serialize, Deserialize, ToSchema)]
#[schema(rename_all = "camelCase")]
pub struct RequestDetail {
    pub request: MediaRequest,
    pub history: Vec<RequestHistory>,
    pub items: Vec<Item>,
    pub episodes: Vec<crate::requests::scope::EpisodeProgress>,
}
#[derive(Serialize, Deserialize, ToSchema)]
#[schema(rename_all = "camelCase")]
pub struct Device {
    pub id: Uuid,
    pub name: String,
    pub expires_at: DateTime<Utc>,
    pub last_seen: DateTime<Utc>,
    pub revoked: bool,
    pub current: bool,
    pub created_at: Option<DateTime<Utc>>,
    #[schema(schema_with = crate::api::untrusted_optional_text)]
    pub user_agent: Option<String>,
    pub account_id: Uuid,
    pub profile_name: String,
    pub device: bool,
    pub administration: bool,
    pub shared: bool,
    pub viewers: Vec<Uuid>,
    pub settings: Option<crate::pairing::settings::sections::DevicePlatform>,
    pub buffer_limited: bool,
}
#[derive(Serialize, Deserialize, ToSchema)]
#[schema(rename_all = "camelCase")]
pub struct PairingApproval {
    pub approved: bool,
}
#[derive(Serialize, Deserialize, ToSchema)]
#[schema(rename_all = "camelCase")]
pub struct Integration {
    pub id: Uuid,
    pub name: String,
    pub kind: String,
    pub base_url: String,
    pub enabled: bool,
    #[serde(default)]
    pub contact: Option<String>,
    #[serde(default)]
    pub cache_ttl_seconds: Option<u32>,
}
#[derive(Serialize, Deserialize, ToSchema)]
#[schema(rename_all = "camelCase")]
pub struct Account {
    pub id: Uuid,
    pub email: Option<String>,
    pub name: String,
    pub sign_in: bool,
    pub admin: bool,
    pub adult: bool,
    pub child: bool,
    pub pin: bool,
    pub birth_year: Option<i16>,
    pub rating_offset: i16,
    pub allowed_age: Option<i32>,
    pub avatar: Option<String>,
}
#[derive(Serialize, Deserialize, ToSchema)]
#[schema(rename_all = "camelCase")]
pub struct Playlist {
    pub id: Uuid,
    pub name: String,
    pub kind: crate::music::playlists::PlaylistKind,
    pub revision: i64,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub rules: Option<crate::music::playlists::rules::SmartPlaylistRules>,
    pub items: Vec<Item>,
    pub has_more: bool,
}
#[derive(Serialize, Deserialize, ToSchema)]
#[schema(rename_all = "camelCase")]
pub struct PlaylistSummary {
    pub id: Uuid,
    pub name: String,
    pub kind: crate::music::playlists::PlaylistKind,
    pub revision: i64,
}
#[derive(Serialize, Deserialize, ToSchema)]
#[schema(rename_all = "camelCase")]
pub struct PlaylistPage {
    pub items: Vec<PlaylistSummary>,
    pub next_cursor: Option<String>,
}
#[derive(Clone, Serialize, Deserialize, ToSchema)]
#[schema(rename_all = "camelCase")]
pub struct MusicQueue {
    pub revision: i64,
    pub items: Vec<Uuid>,
    pub position: i32,
    pub repeat_mode: String,
    pub shuffle: bool,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub updated_at: Option<DateTime<Utc>>,
}
#[derive(Serialize, Deserialize, ToSchema)]
#[schema(rename_all = "camelCase")]
pub struct WorkerJob {
    pub id: Uuid,
    pub kind: String,
    pub state: String,
    pub attempts: i32,
    pub error_code: Option<String>,
}
#[derive(Serialize, Deserialize, ToSchema)]
#[schema(rename_all = "camelCase")]
pub struct Import {
    pub id: Uuid,
    pub library_id: Uuid,
    pub state: String,
    pub error_code: Option<String>,
}
