use serde::{Deserialize, Serialize};
use utoipa::ToSchema;
use uuid::Uuid;

#[derive(Serialize, Deserialize, ToSchema)]
#[serde(rename_all = "snake_case")]
pub enum VideoQueueStatus {
    Idle,
    Ready,
    Playing,
    Blocked,
    Complete,
}
#[derive(Serialize, Deserialize, ToSchema)]
#[schema(rename_all = "camelCase")]
pub struct VideoQueueEntry {
    pub episode_id: Uuid,
    pub item_id: Option<Uuid>,
    pub season: Option<i32>,
    pub number: Option<i32>,
    pub absolute_number: Option<i32>,
    pub title: Option<String>,
    pub air_date: Option<chrono::NaiveDate>,
}
#[derive(Serialize, Deserialize, ToSchema)]
#[schema(rename_all = "camelCase")]
pub struct VideoQueue {
    pub id: Option<Uuid>,
    pub revision: i64,
    pub series: Option<super::super::models::TelevisionSeries>,
    pub position: i32,
    pub total: i64,
    pub status: VideoQueueStatus,
    pub reason: Option<String>,
    pub current: Option<VideoQueueEntry>,
    pub next: Option<VideoQueueEntry>,
}
#[derive(Deserialize, ToSchema)]
#[schema(rename_all = "camelCase")]
#[serde(deny_unknown_fields)]
pub struct VideoQueueInput {
    pub revision: i64,
    pub series_id: Uuid,
    pub order: Option<super::super::catalog::EpisodeOrder>,
    pub order_id: Option<Uuid>,
    pub order_revision: Option<i64>,
    pub start_episode_id: Option<Uuid>,
    #[serde(default)]
    pub shuffle: bool,
}
#[derive(Deserialize, ToSchema)]
#[schema(rename_all = "camelCase")]
#[serde(deny_unknown_fields)]
pub struct VideoQueueControl {
    pub queue_id: Uuid,
    pub revision: i64,
    pub lease_id: Uuid,
}
#[derive(Deserialize, ToSchema)]
#[schema(rename_all = "camelCase")]
#[serde(deny_unknown_fields)]
pub struct VideoQueueClaim {
    pub queue_id: Uuid,
    pub revision: i64,
}
#[derive(Serialize, Deserialize, ToSchema)]
#[schema(rename_all = "camelCase")]
pub struct VideoQueuePlayback {
    pub queue: VideoQueue,
    pub lease_id: Uuid,
    pub item_id: Option<Uuid>,
}
#[derive(Deserialize, ToSchema)]
#[schema(rename_all = "camelCase")]
#[serde(deny_unknown_fields)]
pub struct VideoQueueAttachment {
    pub control: VideoQueueControl,
    pub playback_session_id: Uuid,
}
#[derive(Deserialize, ToSchema)]
#[schema(rename_all = "camelCase")]
#[serde(deny_unknown_fields)]
pub struct VideoQueueAdvance {
    pub control: VideoQueueControl,
    pub direction: i32,
    pub completed: bool,
}
