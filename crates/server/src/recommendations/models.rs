use crate::{
    ai::WebSource, metadata::discover::DiscoverItem, movies::models::Movie,
    television::models::TelevisionSeries,
};
use serde::{Deserialize, Serialize};
use utoipa::ToSchema;
use uuid::Uuid;

#[derive(Clone, Copy, Debug, PartialEq, Eq, Deserialize, Serialize, ToSchema)]
#[serde(rename_all = "snake_case")]
pub enum RecommendationKind {
    Any,
    Movie,
    Series,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Hash, Deserialize, Serialize, ToSchema)]
#[serde(rename_all = "snake_case")]
pub enum RecommendedKind {
    Movie,
    Series,
}

#[derive(Debug, Deserialize, Serialize, ToSchema)]
#[serde(deny_unknown_fields)]
pub struct RecommendationTurn {
    pub question: String,
    #[serde(default)]
    pub titles: Vec<String>,
}

#[derive(Debug, Deserialize, ToSchema)]
#[serde(deny_unknown_fields)]
pub struct RecommendationRequest {
    pub question: String,
    pub language: String,
    pub kind: RecommendationKind,
    #[serde(default)]
    pub previous: Vec<RecommendationTurn>,
}

#[derive(Serialize, Deserialize, ToSchema)]
#[serde(rename_all = "snake_case")]
pub enum RecommendationState {
    Running,
    Done,
    Failed,
}

#[derive(Serialize, Deserialize, ToSchema)]
pub struct RecommendedTitle {
    pub title: String,
    pub year: Option<i32>,
    pub kind: RecommendedKind,
    pub reason: String,
    pub movie: Option<Movie>,
    pub series: Option<TelevisionSeries>,
    pub discover: Option<DiscoverItem>,
}

#[derive(Serialize, Deserialize, ToSchema)]
pub struct RecommendationAnswer {
    pub intro: String,
    pub picks: Vec<RecommendedTitle>,
    pub sources: Vec<WebSource>,
    pub integration_id: Option<Uuid>,
}

#[derive(Serialize, Deserialize, ToSchema)]
pub struct Recommendation {
    pub id: Uuid,
    pub state: RecommendationState,
    pub answer: Option<RecommendationAnswer>,
    pub error: Option<String>,
}
