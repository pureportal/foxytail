use crate::error::{ApiError, ApiResult};
use axum::http::StatusCode;
use serde::{Deserialize, Serialize};

#[derive(Clone, Copy, Deserialize, Serialize, utoipa::ToSchema)]
#[serde(rename_all = "snake_case")]
pub enum WatchStatus {
    Unwatched,
    InProgress,
    Watched,
}

impl WatchStatus {
    pub fn value(self) -> &'static str {
        match self {
            Self::Unwatched => "unwatched",
            Self::InProgress => "in_progress",
            Self::Watched => "watched",
        }
    }
}

pub fn status_condition(parameter: &str, started: &str, finished: &str) -> String {
    format!(
        "({parameter}::text IS NULL OR CASE {parameter}::text WHEN 'unwatched' THEN NOT {started} WHEN 'in_progress' THEN {started} AND NOT {finished} ELSE {finished} END)"
    )
}

pub fn contains(column: &str, parameter: &str) -> String {
    format!(
        "({parameter}='' OR {column} ILIKE '%' || replace(replace(replace({parameter},'\\','\\\\'),'%','\\%'),'_','\\_') || '%')"
    )
}

pub fn genre_condition(metadata: &str, parameter: &str) -> String {
    format!("({parameter}::text IS NULL OR coalesce({metadata}->'genres','[]') ? {parameter})")
}

pub fn genre_values(metadata: &str) -> String {
    format!(
        "jsonb_array_elements_text(CASE WHEN jsonb_typeof({metadata}->'genres')='array' THEN {metadata}->'genres' ELSE '[]' END)"
    )
}

pub fn validate(query: &str, genre: Option<&str>) -> ApiResult<()> {
    let invalid_text =
        |value: &str| value.chars().count() > 200 || value.chars().any(char::is_control);
    if invalid_text(query)
        || genre.is_some_and(|genre| genre.trim().is_empty() || invalid_text(genre))
    {
        return Err(ApiError(StatusCode::BAD_REQUEST, "invalid_catalog_query"));
    }
    Ok(())
}
