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
    pub progress_seconds: Option<f64>,
    pub watched: bool,
}

#[derive(Clone, Debug, Deserialize, Serialize, utoipa::ToSchema)]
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
pub struct YoutubeChannel {
    pub id: String,
    pub title: String,
    pub avatar: Option<String>,
    pub handle: Option<String>,
    pub description: Option<String>,
    pub banner: Option<String>,
    pub subscriber_count: Option<i64>,
    pub video_count: Option<i64>,
}

#[derive(Clone, Debug, Deserialize, Serialize, utoipa::ToSchema)]
pub struct YoutubePlaylist {
    pub id: String,
    pub title: String,
    pub channel_id: Option<String>,
    pub channel_title: Option<String>,
    pub thumbnail: Option<String>,
    pub item_count: Option<i64>,
    pub description: Option<String>,
}

#[derive(Serialize, utoipa::ToSchema)]
pub struct YoutubeVideoPage {
    pub items: Vec<YoutubeVideo>,
    pub next: Option<String>,
}

#[derive(Serialize, utoipa::ToSchema)]
pub struct YoutubePlaylistPage {
    pub playlist: Option<YoutubePlaylist>,
    pub items: Vec<YoutubeVideo>,
    pub next: Option<String>,
}

#[derive(Serialize, utoipa::ToSchema)]
pub struct YoutubePlaylists {
    pub items: Vec<YoutubePlaylist>,
    pub next: Option<String>,
}

#[derive(Serialize, utoipa::ToSchema)]
pub struct YoutubeHome {
    pub continue_watching: Vec<YoutubeVideo>,
    pub popular: Vec<YoutubeVideo>,
}

#[derive(Serialize, utoipa::ToSchema)]
pub struct YoutubeLibrary {
    pub history: Vec<YoutubeVideo>,
    pub liked: Vec<YoutubeVideo>,
    pub playlists: Vec<YoutubePlaylist>,
}

#[derive(Serialize, utoipa::ToSchema)]
pub struct YoutubeSearchResults {
    pub channels: Vec<YoutubeChannel>,
    pub playlists: Vec<YoutubePlaylist>,
    pub videos: Vec<YoutubeVideo>,
    pub next: Option<String>,
}

#[derive(Serialize, utoipa::ToSchema)]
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
pub struct YoutubeVideoDetail {
    pub video: YoutubeVideo,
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
pub struct YoutubeProfile {
    pub channel_id: Option<String>,
    pub name: Option<String>,
    pub avatar: Option<String>,
}

#[derive(Serialize, utoipa::ToSchema)]
pub struct YoutubeSignIn {
    pub code: String,
    pub url: String,
    pub expires_at: DateTime<Utc>,
    pub interval_seconds: i32,
}

#[derive(Serialize, utoipa::ToSchema)]
pub struct YoutubeAccount {
    pub configured: bool,
    pub profile: Option<YoutubeProfile>,
    pub sign_in: Option<YoutubeSignIn>,
}

#[derive(Serialize, utoipa::ToSchema)]
pub struct YoutubeSetup {
    pub configured: bool,
    pub client_id: Option<String>,
}

#[derive(Deserialize, utoipa::ToSchema)]
#[serde(deny_unknown_fields)]
pub struct YoutubeSetupInput {
    pub client_id: String,
    pub client_secret: String,
}

#[derive(Deserialize, utoipa::ToSchema)]
#[serde(deny_unknown_fields)]
pub struct YoutubeSubscriptionInput {
    pub subscribed: bool,
}

#[derive(Serialize, utoipa::ToSchema)]
pub struct YoutubeSubscription {
    pub subscribed: bool,
}

#[derive(Deserialize, utoipa::ToSchema)]
#[serde(deny_unknown_fields)]
pub struct YoutubeRatingInput {
    pub rating: YoutubeRating,
}

#[derive(Deserialize, utoipa::ToSchema)]
#[serde(deny_unknown_fields)]
pub struct YoutubeProgressInput {
    pub position_seconds: f64,
    pub duration_seconds: Option<f64>,
}

#[derive(Clone, Copy, Debug, Deserialize, utoipa::ToSchema)]
#[serde(rename_all = "snake_case")]
pub enum YoutubeUploadKind {
    Videos,
    Shorts,
    Live,
}

#[derive(Deserialize, utoipa::IntoParams)]
#[into_params(parameter_in = Query)]
pub struct YoutubePageQuery {
    pub page: Option<String>,
}

#[derive(Deserialize, utoipa::IntoParams)]
#[into_params(parameter_in = Query)]
pub struct YoutubeUploadsQuery {
    pub kind: Option<YoutubeUploadKind>,
    pub page: Option<String>,
}

#[derive(Deserialize, utoipa::IntoParams)]
#[into_params(parameter_in = Query)]
pub struct YoutubeHomeQuery {
    pub region: Option<String>,
}

#[derive(Deserialize, utoipa::IntoParams)]
#[into_params(parameter_in = Query)]
pub struct YoutubeSearchQuery {
    pub q: String,
    pub page: Option<String>,
}
