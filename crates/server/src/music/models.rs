use crate::api::models::Item;
use serde::{Deserialize, Serialize};
use utoipa::ToSchema;
use uuid::Uuid;

#[derive(Serialize, Deserialize, ToSchema)]
#[schema(rename_all = "camelCase")]
pub struct MusicArtist {
    pub id: Uuid,
    pub library_id: Uuid,
    pub name: String,
    pub external_id: Option<Uuid>,
    pub identity_review: bool,
    pub track_count: i64,
    pub recording_count: i64,
    pub release_count: i64,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub artwork: Option<crate::artwork::models::ArtworkRef>,
}
#[derive(Serialize, Deserialize, ToSchema)]
#[serde(rename_all = "snake_case")]
pub enum MusicRole {
    Artist,
    AlbumArtist,
    Composer,
    Performer,
    Conductor,
    Producer,
}
#[derive(Serialize, Deserialize, ToSchema)]
#[schema(rename_all = "camelCase")]
pub struct MusicCredit {
    pub artist_id: Uuid,
    pub name: String,
    pub role: MusicRole,
    pub position: i32,
    pub joinphrase: String,
}
#[derive(Serialize, Deserialize, ToSchema)]
#[schema(rename_all = "camelCase")]
pub struct MusicRelease {
    pub id: Uuid,
    pub library_id: Uuid,
    pub group_id: Uuid,
    pub title: String,
    pub edition: Option<String>,
    pub catalog_number: Option<String>,
    pub label: Option<String>,
    pub year: Option<i32>,
    pub genres: Vec<String>,
    pub external_id: Option<Uuid>,
    pub artists: Vec<MusicCredit>,
    pub track_count: i64,
    pub disc_count: i64,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub artwork: Option<crate::artwork::models::ArtworkRef>,
}
#[derive(Serialize, Deserialize, ToSchema)]
#[schema(rename_all = "camelCase")]
pub struct MusicGenre {
    pub name: String,
    pub count: i64,
}
#[derive(Serialize, Deserialize, ToSchema)]
#[schema(rename_all = "camelCase")]
pub struct MusicFacets {
    pub genres: Vec<MusicGenre>,
}
#[derive(Serialize, Deserialize, ToSchema)]
#[schema(rename_all = "camelCase")]
pub struct MusicDisc {
    pub id: Uuid,
    pub number: Option<i32>,
    pub track_count: i64,
}
#[derive(Serialize, Deserialize, ToSchema)]
#[schema(rename_all = "camelCase")]
pub struct MusicReleaseDetail {
    pub release: MusicRelease,
    pub discs: Vec<MusicDisc>,
}
#[derive(Serialize, Deserialize, ToSchema)]
#[schema(rename_all = "camelCase")]
pub struct MusicTrack {
    pub item: Item,
    pub recording_id: Uuid,
    pub recording_title: String,
    pub recording_external_id: Option<Uuid>,
    pub identity_review: bool,
    pub release_id: Option<Uuid>,
    pub disc_id: Option<Uuid>,
    pub disc_number: Option<i32>,
    pub number: Option<i32>,
    pub position_label: Option<String>,
    pub credits: Vec<MusicCredit>,
}
#[derive(Serialize, Deserialize, ToSchema)]
#[schema(rename_all = "camelCase")]
pub struct MusicArtistPage {
    pub items: Vec<MusicArtist>,
    pub next_cursor: Option<Uuid>,
}
#[derive(Serialize, Deserialize, ToSchema)]
#[schema(rename_all = "camelCase")]
pub struct MusicReleasePage {
    pub items: Vec<MusicRelease>,
    pub next_cursor: Option<Uuid>,
}
#[derive(Serialize, Deserialize, ToSchema)]
#[schema(rename_all = "camelCase")]
pub struct MusicTrackPage {
    pub items: Vec<MusicTrack>,
    pub next_cursor: Option<Uuid>,
}
#[derive(serde::Serialize, serde::Deserialize, utoipa::ToSchema)]
#[schema(rename_all = "camelCase")]
pub struct LyricLine {
    pub start_ms: Option<u64>,
    pub text: String,
}

#[derive(serde::Serialize, serde::Deserialize, utoipa::ToSchema)]
#[schema(rename_all = "camelCase")]
pub struct Lyrics {
    pub file_id: uuid::Uuid,
    pub source_fingerprint: String,
    pub fingerprint: String,
    pub timed: bool,
    pub lines: Vec<LyricLine>,
}
