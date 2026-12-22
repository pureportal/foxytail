use crate::{
    metadata::discover::DiscoverRequest, movies::models::Movie,
    television::models::TelevisionSeries,
};
use chrono::{DateTime, Utc};
use serde::{Deserialize, Serialize};
use utoipa::ToSchema;
use uuid::Uuid;

#[derive(Clone, Copy, Serialize, Deserialize, ToSchema, PartialEq, Eq)]
#[serde(rename_all = "snake_case")]
pub enum FranchiseKind {
    Collection,
    Universe,
}

#[derive(Serialize, Deserialize, ToSchema)]
#[schema(rename_all = "camelCase")]
pub struct FranchiseSummary {
    pub id: String,
    pub kind: FranchiseKind,
    pub name: String,
    pub poster: Option<String>,
    pub backdrop: Option<String>,
    pub part_count: u32,
    pub movie_count: u32,
    pub series_count: u32,
    pub owned_count: u32,
    pub watched_count: u32,
    pub started: bool,
}

#[derive(Serialize, Deserialize, ToSchema)]
#[schema(rename_all = "camelCase")]
pub struct FranchisePart {
    pub key: String,
    pub entity: String,
    pub provider_id: String,
    pub title: String,
    pub release_date: Option<String>,
    #[schema(schema_with = crate::api::untrusted_optional_text)]
    pub overview: Option<String>,
    pub poster: Option<String>,
    pub backdrop: Option<String>,
    pub movie: Option<Movie>,
    pub series: Option<TelevisionSeries>,
    pub request: Option<DiscoverRequest>,
}

#[derive(Serialize, Deserialize, ToSchema)]
#[schema(rename_all = "camelCase")]
pub struct WatchOrderGroup {
    pub label: Option<String>,
    pub parts: Vec<String>,
}

#[derive(Serialize, Deserialize, ToSchema)]
#[schema(rename_all = "camelCase")]
pub struct WatchOrder {
    pub key: String,
    pub label: String,
    pub groups: Vec<WatchOrderGroup>,
}

#[derive(Serialize, Deserialize, ToSchema)]
#[schema(rename_all = "camelCase")]
pub struct FranchiseLink {
    pub id: String,
    pub kind: FranchiseKind,
    pub name: String,
}

#[derive(Serialize, Deserialize, ToSchema)]
#[schema(rename_all = "camelCase")]
pub struct FranchiseAutoRequest {
    pub enabled: bool,
    pub requested: u32,
    pub last_run_at: Option<DateTime<Utc>>,
    pub last_error: Option<String>,
}

#[derive(Serialize, Deserialize, ToSchema)]
#[schema(rename_all = "camelCase")]
pub struct FranchiseDetail {
    pub franchise: FranchiseSummary,
    #[schema(schema_with = crate::api::untrusted_optional_text)]
    pub overview: Option<String>,
    pub integration_id: Option<Uuid>,
    pub parts: Vec<FranchisePart>,
    pub orders: Vec<WatchOrder>,
    pub related: Vec<FranchiseLink>,
    pub auto_request: FranchiseAutoRequest,
}

#[derive(Deserialize, utoipa::IntoParams)]
#[into_params(rename_all = "camelCase", parameter_in = Query)]
pub struct FranchiseQuery {
    pub movie_id: Option<Uuid>,
    pub series_id: Option<Uuid>,
    #[serde(default)]
    #[param(max_length = 200)]
    pub query: String,
}
