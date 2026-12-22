use chrono::{DateTime, Utc};
use serde::{Deserialize, Serialize};

#[derive(Clone, Copy, Debug, PartialEq, Eq, Deserialize, Serialize, utoipa::ToSchema)]
#[serde(rename_all = "snake_case")]
pub enum YoutubeLive {
    None,
    Live,
    Upcoming,
}

#[derive(Clone, Debug, Deserialize, Serialize, utoipa::ToSchema)]
#[schema(rename_all = "camelCase")]
pub struct YoutubeVideo {
    pub id: String,
    pub title: String,
    pub channel_id: String,
    pub channel_title: String,
    pub channel_avatar: Option<String>,
    pub thumbnail: Option<String>,
    pub published_at: Option<DateTime<Utc>>,
    pub duration_seconds: Option<i64>,
    pub view_count: Option<i64>,
    pub live: YoutubeLive,
    pub scheduled_at: Option<DateTime<Utc>>,
    pub progress_seconds: Option<i64>,
    pub watched: bool,
}

#[derive(Clone, Debug, Deserialize, Serialize, utoipa::ToSchema)]
#[schema(rename_all = "camelCase")]
pub struct YoutubeChapter {
    pub start_seconds: i64,
    pub title: String,
}

#[derive(Clone, Debug, Deserialize, Serialize)]
pub struct VideoRecord {
    pub video: YoutubeVideo,
    pub description: String,
    pub like_count: Option<i64>,
    pub comment_count: Option<i64>,
    pub tags: Vec<String>,
    pub chapters: Vec<YoutubeChapter>,
    pub embeddable: bool,
}

#[derive(Clone, Debug, Deserialize, Serialize, utoipa::ToSchema)]
#[schema(rename_all = "camelCase")]
pub struct YoutubeChannel {
    pub id: String,
    pub title: String,
    pub avatar: Option<String>,
    pub handle: Option<String>,
    #[schema(schema_with = crate::api::untrusted_optional_text)]
    pub description: Option<String>,
    pub banner: Option<String>,
    pub subscriber_count: Option<i64>,
    pub video_count: Option<i64>,
}

#[derive(Clone, Debug, Deserialize, Serialize, utoipa::ToSchema)]
#[schema(rename_all = "camelCase")]
pub struct YoutubePlaylist {
    pub id: String,
    pub title: String,
    pub channel_id: Option<String>,
    pub channel_title: Option<String>,
    pub thumbnail: Option<String>,
    pub item_count: Option<i64>,
    #[schema(schema_with = crate::api::untrusted_optional_text)]
    pub description: Option<String>,
}

#[derive(Serialize, utoipa::ToSchema)]
#[schema(rename_all = "camelCase")]
pub struct YoutubeVideoPage {
    pub items: Vec<YoutubeVideo>,
    pub next_cursor: Option<String>,
}

#[derive(Serialize, utoipa::ToSchema)]
#[schema(rename_all = "camelCase")]
pub struct YoutubePlaylistPage {
    pub playlist: Option<YoutubePlaylist>,
    pub items: Vec<YoutubeVideo>,
    pub next_cursor: Option<String>,
}

#[derive(Serialize, utoipa::ToSchema)]
#[schema(rename_all = "camelCase")]
pub struct YoutubePlaylists {
    pub items: Vec<YoutubePlaylist>,
    pub next_cursor: Option<String>,
}

#[derive(Serialize, utoipa::ToSchema)]
#[schema(rename_all = "camelCase")]
pub struct YoutubeHome {
    pub continue_watching: Vec<YoutubeVideo>,
    pub popular: Vec<YoutubeVideo>,
}

#[derive(Serialize, utoipa::ToSchema)]
#[schema(rename_all = "camelCase")]
pub struct YoutubeLibrary {
    pub history: Vec<YoutubeVideo>,
    pub liked: Vec<YoutubeVideo>,
    pub playlists: Vec<YoutubePlaylist>,
}

#[derive(Serialize, utoipa::ToSchema)]
#[schema(rename_all = "camelCase")]
pub struct YoutubeSearchResults {
    pub channels: Vec<YoutubeChannel>,
    pub playlists: Vec<YoutubePlaylist>,
    pub videos: Vec<YoutubeVideo>,
    pub next_cursor: Option<String>,
}

#[derive(Serialize, utoipa::ToSchema)]
#[schema(rename_all = "camelCase")]
pub struct YoutubeChannelPage {
    pub channel: YoutubeChannel,
    pub subscribed: bool,
    pub videos: YoutubeVideoPage,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Deserialize, Serialize, utoipa::ToSchema)]
#[serde(rename_all = "snake_case")]
pub enum YoutubeRating {
    Like,
    Dislike,
    None,
}

#[derive(Serialize, utoipa::ToSchema)]
#[schema(rename_all = "camelCase")]
pub struct YoutubeVideoDetail {
    pub video: YoutubeVideo,
    #[schema(schema_with = crate::api::untrusted_text)]
    pub description: String,
    pub like_count: Option<i64>,
    pub comment_count: Option<i64>,
    pub tags: Vec<String>,
    pub chapters: Vec<YoutubeChapter>,
    pub embeddable: bool,
    pub channel: YoutubeChannel,
    pub subscribed: bool,
    pub rating: YoutubeRating,
    pub more_from_channel: Vec<YoutubeVideo>,
}

#[derive(Serialize, utoipa::ToSchema)]
#[schema(rename_all = "camelCase")]
pub struct YoutubeProfile {
    pub channel_id: Option<String>,
    pub name: Option<String>,
    pub avatar: Option<String>,
}

#[derive(Serialize, utoipa::ToSchema)]
#[schema(rename_all = "camelCase")]
pub struct YoutubeSignIn {
    pub code: String,
    pub url: String,
    pub expires_at: DateTime<Utc>,
    pub interval_seconds: i32,
}

#[derive(Serialize, utoipa::ToSchema)]
#[schema(rename_all = "camelCase")]
pub struct YoutubeAccount {
    pub configured: bool,
    pub profile: Option<YoutubeProfile>,
    pub sign_in: Option<YoutubeSignIn>,
}

#[derive(Serialize, utoipa::ToSchema)]
#[schema(rename_all = "camelCase")]
pub struct YoutubeSetup {
    pub configured: bool,
    pub client_id: Option<String>,
}

#[derive(Deserialize, utoipa::ToSchema)]
#[schema(rename_all = "camelCase")]
#[serde(deny_unknown_fields)]
pub struct YoutubeSetupInput {
    #[schema(max_length = 512)]
    pub client_id: String,
    #[schema(max_length = 4096)]
    pub client_secret: String,
}

#[derive(Deserialize, utoipa::ToSchema)]
#[schema(rename_all = "camelCase")]
#[serde(deny_unknown_fields)]
pub struct YoutubeSubscriptionInput {
    pub subscribed: bool,
}

#[derive(Serialize, utoipa::ToSchema)]
#[schema(rename_all = "camelCase")]
pub struct YoutubeSubscription {
    pub subscribed: bool,
}

#[derive(Deserialize, utoipa::ToSchema, serde::Serialize)]
#[schema(rename_all = "camelCase")]
#[serde(deny_unknown_fields)]
pub struct YoutubeRatingInput {
    pub rating: YoutubeRating,
}

#[derive(Deserialize, utoipa::ToSchema, serde::Serialize)]
#[schema(rename_all = "camelCase")]
#[serde(deny_unknown_fields)]
pub struct YoutubeProgressInput {
    pub position_seconds: u32,
    #[schema(minimum = 1)]
    pub duration_seconds: Option<u32>,
}

#[derive(Clone, Copy, Debug, Deserialize, utoipa::ToSchema)]
#[serde(rename_all = "snake_case")]
pub enum YoutubeUploadKind {
    Videos,
    Shorts,
    Live,
}

#[derive(Deserialize, utoipa::IntoParams)]
#[into_params(rename_all = "camelCase", parameter_in = Query)]
pub struct YoutubePageQuery {
    #[param(max_length = 200)]
    pub cursor: Option<String>,
}

#[derive(Deserialize, utoipa::IntoParams)]
#[into_params(rename_all = "camelCase", parameter_in = Query)]
pub struct YoutubeUploadsQuery {
    #[param(inline)]
    pub kind: Option<YoutubeUploadKind>,
    #[param(max_length = 200)]
    pub cursor: Option<String>,
}

#[derive(Deserialize, utoipa::IntoParams)]
#[into_params(rename_all = "camelCase", parameter_in = Query)]
pub struct YoutubeHomeQuery {
    #[param(max_length = 8)]
    pub region: Option<String>,
}

#[derive(Deserialize, utoipa::IntoParams)]
#[into_params(rename_all = "camelCase", parameter_in = Query)]
pub struct YoutubeSearchQuery {
    #[param(max_length = 200)]
    pub q: String,
    #[param(max_length = 200)]
    pub cursor: Option<String>,
}
