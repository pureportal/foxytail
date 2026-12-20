use crate::{
    ai::WebSource, artwork::models::ArtworkRef, books::models::Book,
    metadata::discover::DiscoverItem, movies::models::Movie, television::models::TelevisionSeries,
};
use serde::{Deserialize, Serialize};
use utoipa::ToSchema;
use uuid::Uuid;

#[derive(Clone, Copy, Debug, PartialEq, Eq, Deserialize, Serialize, ToSchema)]
#[serde(rename_all = "snake_case")]
pub enum RecommendationKind {
    Any,
    Movie,
    AnimeMovie,
    Series,
    AnimeSeries,
    Book,
    Song,
    Playlist,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Hash, Deserialize, Serialize, ToSchema)]
#[serde(rename_all = "snake_case")]
pub enum RecommendedKind {
    Movie,
    Series,
    Book,
    Song,
}

impl RecommendationKind {
    pub fn allows(self, kind: RecommendedKind) -> bool {
        match self {
            Self::Any => true,
            Self::Movie | Self::AnimeMovie => kind == RecommendedKind::Movie,
            Self::Series | Self::AnimeSeries => kind == RecommendedKind::Series,
            Self::Book => kind == RecommendedKind::Book,
            Self::Song | Self::Playlist => kind == RecommendedKind::Song,
        }
    }

    pub fn animated(self) -> bool {
        matches!(self, Self::AnimeMovie | Self::AnimeSeries)
    }
}

#[derive(Debug, Deserialize, Serialize, ToSchema)]
#[schema(rename_all = "camelCase")]
#[serde(deny_unknown_fields)]
pub struct RecommendationTurn {
    #[schema(max_length = 500)]
    pub question: String,
    #[serde(default)]
    #[schema(schema_with = crate::api::labels)]
    pub titles: Vec<String>,
}

#[derive(Debug, Deserialize, ToSchema)]
#[schema(rename_all = "camelCase")]
#[serde(deny_unknown_fields)]
pub struct RecommendationRequest {
    #[schema(max_length = 500)]
    pub question: String,
    #[schema(max_length = 35)]
    pub language: String,
    pub kind: RecommendationKind,
    #[serde(default)]
    #[schema(max_items = 4)]
    pub previous: Vec<RecommendationTurn>,
    #[serde(default)]
    pub spoken: bool,
}

#[derive(Serialize, Deserialize, ToSchema)]
#[serde(rename_all = "snake_case")]
pub enum RecommendationState {
    Running,
    Done,
    Failed,
}

#[derive(Serialize, Deserialize, ToSchema)]
#[schema(rename_all = "camelCase")]
pub struct RecommendedTrack {
    pub id: Uuid,
    pub release_id: Option<Uuid>,
    pub artists: Vec<String>,
    pub artwork: Option<ArtworkRef>,
}

#[derive(Serialize, Deserialize, ToSchema)]
#[schema(rename_all = "camelCase")]
pub struct RecommendedTitle {
    pub title: String,
    pub year: Option<i32>,
    pub kind: RecommendedKind,
    pub creator: Option<String>,
    pub reason: String,
    pub movie: Option<Movie>,
    pub series: Option<TelevisionSeries>,
    pub book: Option<Book>,
    pub track: Option<RecommendedTrack>,
    pub discover: Option<DiscoverItem>,
}

impl RecommendedTitle {
    pub fn owned(&self) -> bool {
        self.movie.is_some() || self.series.is_some() || self.book.is_some() || self.track.is_some()
    }
}

#[derive(Serialize, Deserialize, ToSchema)]
#[schema(rename_all = "camelCase")]
pub struct RecommendationAnswer {
    pub understood: Option<String>,
    pub intro: String,
    pub picks: Vec<RecommendedTitle>,
    pub sources: Vec<WebSource>,
    pub integration_id: Option<Uuid>,
}

#[derive(Serialize, Deserialize, ToSchema)]
#[schema(rename_all = "camelCase")]
pub struct Recommendation {
    pub id: Uuid,
    pub state: RecommendationState,
    pub answer: Option<RecommendationAnswer>,
    pub error: Option<String>,
}
