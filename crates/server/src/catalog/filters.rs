use crate::error::{ApiError, ApiResult};
use axum::http::StatusCode;
use serde::{Deserialize, Serialize};

pub mod related;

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

pub fn title_condition(title: &str, keywords: &str, query: &str, tag: &str) -> String {
    let tags = format!("jsonb_array_elements_text(coalesce({keywords},'[]')) AS tags(tag)");
    format!(
        "({} OR EXISTS(SELECT 1 FROM {tags} WHERE {})) AND NOT EXISTS(SELECT 1 FROM unnest({tag}::text[]) AS wanted(value) WHERE NOT EXISTS(SELECT 1 FROM {tags} WHERE lower(tags.tag)=lower(wanted.value)))",
        contains(title, query),
        contains("tags.tag", query),
    )
}

pub fn genre_condition(metadata: &str, parameter: &str) -> String {
    format!(
        "(cardinality({parameter}::text[])=0 OR NOT EXISTS(SELECT 1 FROM unnest({parameter}::text[]) AS wanted(value) WHERE NOT EXISTS(SELECT 1 FROM {} AS genres(value) WHERE lower(genres.value)=lower(wanted.value))))",
        genre_values(metadata)
    )
}

pub fn selection<'de, D: serde::Deserializer<'de>>(
    deserializer: D,
) -> Result<Vec<String>, D::Error> {
    let encoded = String::deserialize(deserializer)?;
    let values: Vec<String> = serde_json::from_str(&encoded).map_err(serde::de::Error::custom)?;
    if values.len() > 10 {
        return Err(serde::de::Error::custom("Select at most 10 values"));
    }
    let mut selected = Vec::new();
    for value in values {
        if value.chars().any(char::is_control) {
            return Err(serde::de::Error::custom("Invalid filter value"));
        }
        let value = value.trim();
        if value.is_empty() || value.chars().count() > 200 || value.chars().any(char::is_control) {
            return Err(serde::de::Error::custom("Invalid filter value"));
        }
        if !selected
            .iter()
            .any(|entry: &String| entry.to_lowercase() == value.to_lowercase())
        {
            selected.push(value.to_owned());
        }
    }
    Ok(selected)
}

pub fn genre_values(metadata: &str) -> String {
    format!(
        "jsonb_array_elements_text(CASE WHEN jsonb_typeof({metadata}->'genres')='array' THEN {metadata}->'genres' ELSE '[]' END)"
    )
}

pub const RESOLUTIONS: [i16; 8] = [4320, 2160, 1440, 1080, 720, 576, 480, 360];

pub fn validate_resolution(resolution: Option<i16>) -> ApiResult<()> {
    if resolution.is_some_and(|value| !RESOLUTIONS.contains(&value)) {
        return Err(ApiError(StatusCode::BAD_REQUEST, "invalid_resolution"));
    }
    Ok(())
}

pub fn validate(query: &str, resolution: Option<i16>) -> ApiResult<()> {
    validate_resolution(resolution)?;
    let invalid_text =
        |value: &str| value.chars().count() > 200 || value.chars().any(char::is_control);
    if invalid_text(query) {
        return Err(ApiError(StatusCode::BAD_REQUEST, "invalid_catalog_query"));
    }
    Ok(())
}

#[cfg(test)]
mod tests;
