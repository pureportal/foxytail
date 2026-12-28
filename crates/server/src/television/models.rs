use crate::api::models::Item;
use serde::{Deserialize, Serialize};
use serde_json::Value;
use utoipa::ToSchema;
use uuid::Uuid;

#[derive(Serialize, Deserialize, ToSchema)]
#[schema(rename_all = "camelCase")]
pub struct TelevisionSeries {
    pub id: Uuid,
    pub library_id: Uuid,
    pub title: String,
    pub kind: String,
    pub protected: bool,
    pub external_ids: Value,
    pub episode_count: i64,
    pub available_count: i64,
    pub watched_count: i64,
    pub favorite: bool,
    pub watchlisted: bool,
    pub followed: bool,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub artwork: Option<crate::artwork::models::ArtworkRef>,
    pub genres: Vec<String>,
    #[serde(default)]
    pub ratings: Vec<crate::metadata::ratings::TitleRating>,
}
#[derive(Serialize, Deserialize, ToSchema)]
#[schema(rename_all = "camelCase")]
pub struct TelevisionSeriesPage {
    pub items: Vec<TelevisionSeries>,
    pub next_cursor: Option<Uuid>,
}
#[derive(Serialize, Deserialize, ToSchema)]
#[schema(rename_all = "camelCase")]
pub struct TelevisionFacets {
    pub tags: Vec<String>,
    pub genres: Vec<String>,
    pub categories: Vec<crate::catalog::filters::category::TitleCategory>,
    pub unavailable: bool,
    pub resolutions: Vec<i16>,
}
#[derive(Serialize, Deserialize, ToSchema)]
#[schema(rename_all = "camelCase")]
pub struct TelevisionSeason {
    pub id: Uuid,
    pub number: i32,
    pub episode_count: i64,
    pub watched: bool,
}
#[derive(Serialize, Deserialize, ToSchema)]
#[schema(rename_all = "camelCase")]
pub struct TelevisionSeriesDetail {
    #[serde(default)]
    #[schema(schema_with = crate::api::untrusted_fields)]
    pub metadata: std::collections::BTreeMap<String, serde_json::Value>,
    pub details: Option<crate::metadata::details::TitleDetails>,
    pub series: TelevisionSeries,
    pub seasons: Vec<TelevisionSeason>,
    pub selected_order: super::orders::OrderSelection,
}
#[derive(Serialize, Deserialize, ToSchema)]
#[schema(rename_all = "camelCase")]
pub struct TelevisionEpisode {
    pub id: Uuid,
    pub occurrence_id: Uuid,
    pub order_entry_id: Option<Uuid>,
    pub display_season: Option<i32>,
    pub display_number: i32,
    pub display_title: Option<String>,
    pub series_id: Uuid,
    pub season: Option<i32>,
    pub number: Option<i32>,
    pub absolute_number: Option<i32>,
    pub watched: bool,
    pub available: bool,
    pub title: Option<String>,
    pub air_date: Option<chrono::NaiveDate>,
    pub release_pending: bool,
    pub metadata_provenance: Value,
    pub versions: Vec<Item>,
}
#[derive(Serialize, Deserialize, ToSchema)]
#[schema(rename_all = "camelCase")]
pub struct TelevisionEpisodePage {
    pub items: Vec<TelevisionEpisode>,
    pub next_cursor: Option<Uuid>,
    pub order_revision: Option<i64>,
}
#[derive(Serialize, Deserialize, ToSchema)]
#[schema(rename_all = "camelCase")]
pub struct TelevisionNext {
    pub episode: Option<TelevisionEpisode>,
    pub item_id: Option<Uuid>,
}
#[derive(Deserialize, ToSchema, serde::Serialize)]
#[schema(rename_all = "camelCase")]
pub struct TelevisionWatched {
    pub watched: bool,
}
#[derive(Deserialize, ToSchema, serde::Serialize)]
#[schema(rename_all = "camelCase")]
#[serde(deny_unknown_fields)]
pub struct SeasonWatched {
    pub season: u32,
    pub watched: bool,
}
