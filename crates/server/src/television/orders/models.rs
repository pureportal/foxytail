use crate::error::{ApiError, ApiResult};
use axum::http::StatusCode;
use serde::{Deserialize, Serialize};
use utoipa::ToSchema;
use uuid::Uuid;
#[derive(Deserialize, Serialize, ToSchema)]
#[schema(rename_all = "camelCase")]
#[serde(deny_unknown_fields)]
pub struct OrderEntry {
    pub id: Option<Uuid>,
    pub season: Option<u32>,
    pub number: u32,
    #[schema(max_length = 300)]
    pub title: Option<String>,
    pub special: bool,
    #[schema(max_items = 100)]
    pub episode_ids: Vec<Uuid>,
}
#[derive(Deserialize, Serialize, ToSchema)]
#[schema(rename_all = "camelCase")]
#[serde(deny_unknown_fields)]
pub struct OrderDefinition {
    #[schema(max_length = 300)]
    pub name: String,
    pub revision: i64,
    #[schema(max_items = 10000)]
    pub entries: Vec<OrderEntry>,
}
#[derive(Deserialize, Serialize, ToSchema)]
#[schema(rename_all = "camelCase")]
pub struct TelevisionOrder {
    pub id: Uuid,
    pub series_id: Uuid,
    pub name: String,
    pub revision: i64,
    pub entry_count: i64,
}
#[derive(Deserialize, Serialize, ToSchema)]
#[schema(rename_all = "camelCase")]
#[serde(deny_unknown_fields)]
pub struct OrderSelection {
    pub basis: Option<crate::television::catalog::EpisodeOrder>,
    pub order_id: Option<Uuid>,
}
#[derive(Deserialize, Serialize, ToSchema)]
#[schema(rename_all = "camelCase")]
pub struct EpisodeChoice {
    pub id: Uuid,
    pub season: Option<i32>,
    pub number: Option<i32>,
    pub absolute_number: Option<i32>,
    pub title: Option<String>,
}
#[derive(Deserialize, Serialize, ToSchema)]
#[schema(rename_all = "camelCase")]
pub struct EpisodeChoicePage {
    pub items: Vec<EpisodeChoice>,
    pub next_cursor: Option<Uuid>,
}
#[derive(Deserialize, utoipa::IntoParams)]
#[into_params(rename_all = "camelCase", parameter_in=Query)]
pub struct ChoiceQuery {
    pub cursor: Option<Uuid>,
    pub limit: Option<u32>,
}

pub(in crate::television) fn validate(input: &OrderDefinition) -> ApiResult<()> {
    let text_valid = |value: &str| {
        !value.trim().is_empty() && value.len() <= 300 && !value.chars().any(char::is_control)
    };
    if !text_valid(&input.name)
        || input.entries.is_empty()
        || input.entries.len() > 10000
        || input.revision < 0
    {
        return Err(ApiError(StatusCode::BAD_REQUEST, "invalid_episode_order"));
    }
    let mut ids = std::collections::HashSet::new();
    for entry in &input.entries {
        let mut members = std::collections::HashSet::new();
        if entry.season.is_some_and(|n| n > 10000)
            || !(1..=10000).contains(&entry.number)
            || entry.title.as_ref().is_some_and(|t| !text_valid(t))
            || entry.episode_ids.is_empty()
            || entry.episode_ids.len() > 100
            || entry
                .episode_ids
                .iter()
                .any(|id| id.is_nil() || !members.insert(id))
            || entry.id.is_some_and(|id| id.is_nil() || !ids.insert(id))
        {
            return Err(ApiError(StatusCode::BAD_REQUEST, "invalid_episode_order"));
        }
    }
    Ok(())
}
