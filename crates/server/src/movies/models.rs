use crate::api::models::{Chapter, Item};
use chrono::{DateTime, Utc};
use serde::{Deserialize, Serialize};
use serde_json::Value;
use utoipa::ToSchema;
use uuid::Uuid;

#[derive(Clone, Copy, Serialize, Deserialize, ToSchema, PartialEq, Eq)]
#[serde(rename_all = "snake_case")]
pub enum ExtraType {
    Trailer,
    Featurette,
    DeletedScene,
    Interview,
    BehindTheScenes,
    Scene,
    Sample,
    Short,
    Other,
}
impl ExtraType {
    pub fn value(self) -> &'static str {
        match self {
            Self::Trailer => "trailer",
            Self::Featurette => "featurette",
            Self::DeletedScene => "deleted_scene",
            Self::Interview => "interview",
            Self::BehindTheScenes => "behind_the_scenes",
            Self::Scene => "scene",
            Self::Sample => "sample",
            Self::Short => "short",
            Self::Other => "other",
        }
    }
}
#[derive(Serialize, Deserialize, ToSchema)]
#[schema(rename_all = "camelCase")]
pub struct Movie {
    pub id: Uuid,
    pub library_id: Uuid,
    pub title: String,
    pub year: Option<i32>,
    pub external_ids: Value,
    pub protected: bool,
    pub edition_count: i64,
    pub version_count: i64,
    pub available_count: i64,
    pub watched: bool,
    pub favorite: bool,
    pub watchlisted: bool,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub artwork: Option<crate::artwork::models::ArtworkRef>,
    pub genres: Vec<String>,
    #[serde(default)]
    pub ratings: Vec<crate::metadata::ratings::TitleRating>,
}
#[derive(Serialize, Deserialize, ToSchema)]
#[schema(rename_all = "camelCase")]
pub struct MoviePage {
    pub items: Vec<Movie>,
    pub next_cursor: Option<Uuid>,
}
#[derive(Serialize, Deserialize, ToSchema)]
#[schema(rename_all = "camelCase")]
pub struct MovieFacets {
    pub tags: Vec<String>,
    pub genres: Vec<String>,
    pub categories: Vec<crate::catalog::filters::category::TitleCategory>,
    pub years: Vec<i32>,
    pub unavailable: bool,
    pub resolutions: Vec<i16>,
}
#[derive(Serialize, Deserialize, ToSchema)]
#[schema(rename_all = "camelCase")]
pub struct MovieResume {
    pub item_id: Uuid,
    pub position: f64,
    pub duration: f64,
    pub updated_at: DateTime<Utc>,
}
#[derive(Serialize, Deserialize, ToSchema)]
#[schema(rename_all = "camelCase")]
pub struct MovieEdition {
    pub id: Uuid,
    pub name: Option<String>,
    pub version_count: i64,
    pub available_count: i64,
    pub resolutions: Vec<i16>,
    pub watched: bool,
    pub resume: Option<MovieResume>,
}
#[derive(Serialize, Deserialize, ToSchema)]
#[schema(rename_all = "camelCase")]
pub struct MovieDetail {
    #[serde(default)]
    #[schema(schema_with = crate::api::untrusted_fields)]
    pub metadata: std::collections::BTreeMap<String, serde_json::Value>,
    pub details: Option<crate::metadata::details::TitleDetails>,
    pub movie: Movie,
    pub editions: Vec<MovieEdition>,
    pub selected_edition_id: Option<Uuid>,
    pub extra_count: i64,
}
#[derive(Serialize, Deserialize, ToSchema)]
#[schema(rename_all = "camelCase")]
pub struct MovieVersion {
    pub file_id: Uuid,
    pub fingerprint: String,
    pub edition_id: Option<Uuid>,
    pub extra_type: Option<ExtraType>,
    pub item: Item,
    pub available: bool,
    pub filename: String,
    pub container: String,
    pub video_codec: Option<String>,
    pub width: Option<u32>,
    pub height: Option<u32>,
    pub resolution: Option<i16>,
    pub size: i64,
    pub bitrate: u64,
    pub tracks: Vec<crate::playback::tracks::Track>,
    pub duration: f64,
    pub chapters: Vec<Chapter>,
    pub chapter_error: Option<String>,
}
#[derive(Serialize, Deserialize, ToSchema)]
#[schema(rename_all = "camelCase")]
pub struct MovieVersionPage {
    pub items: Vec<MovieVersion>,
    pub next_cursor: Option<Uuid>,
}
#[derive(Serialize, Deserialize, ToSchema)]
#[schema(rename_all = "camelCase")]
pub struct MovieReview {
    pub item: Item,
    pub reason: String,
}
#[derive(Serialize, Deserialize, ToSchema)]
#[schema(rename_all = "camelCase")]
pub struct MovieReviewPage {
    pub items: Vec<MovieReview>,
    pub next_cursor: Option<Uuid>,
}
