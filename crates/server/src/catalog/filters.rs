use crate::error::{ApiError, ApiResult};
use axum::http::StatusCode;
use serde::{Deserialize, Serialize};

pub mod category;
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

pub fn title_match(names: &str, query: &str) -> String {
    format!("title_match({names},search_text({query}))")
}

pub fn title_condition(names: &str, keywords: &str, query: &str, tag: &str) -> String {
    let tags = format!("jsonb_array_elements_text(coalesce({keywords},'[]')) AS tags(tag)");
    format!(
        "({query}='' OR {}>0 OR EXISTS(SELECT 1 FROM {tags} WHERE {})) AND NOT EXISTS(SELECT 1 FROM unnest({tag}::text[]) AS wanted(value) WHERE NOT EXISTS(SELECT 1 FROM {tags} WHERE lower(tags.tag)=lower(wanted.value)))",
        title_match(names, query),
        contains("tags.tag", query),
    )
}

pub fn genre_condition(metadata: &str, parameter: &str, refinement: &str) -> String {
    let genres = genre_values(metadata);
    format!(
        "(cardinality({parameter}::text[])=0 OR CASE WHEN coalesce(({refinement}->>'any_genre')::boolean,false) THEN EXISTS(SELECT 1 FROM unnest({parameter}::text[]) AS wanted(value) WHERE EXISTS(SELECT 1 FROM {genres} AS genres(value) WHERE lower(genres.value)=lower(wanted.value))) ELSE NOT EXISTS(SELECT 1 FROM unnest({parameter}::text[]) AS wanted(value) WHERE NOT EXISTS(SELECT 1 FROM {genres} AS genres(value) WHERE lower(genres.value)=lower(wanted.value))) END)"
    )
}

#[derive(Clone, Debug, Default, PartialEq, Deserialize, Serialize, utoipa::ToSchema)]
#[schema(rename_all = "camelCase")]
#[serde(deny_unknown_fields)]
pub struct Refinement {
    #[serde(default)]
    pub any_genre: bool,
    #[serde(default)]
    pub exclude_genres: Vec<String>,
    pub rating_min: Option<f64>,
    pub rating_source: Option<crate::metadata::ratings::RatingScore>,
    pub runtime_min: Option<u32>,
    pub runtime_max: Option<u32>,
    #[serde(default)]
    pub favorites: bool,
    pub added_days: Option<u32>,
}

pub fn refinement<'de, D: serde::Deserializer<'de>>(
    deserializer: D,
) -> Result<Option<Refinement>, D::Error> {
    let encoded = String::deserialize(deserializer)?;
    let refinement: Refinement =
        serde_json::from_str(&encoded).map_err(serde::de::Error::custom)?;
    let text = |value: &String| {
        !value.trim().is_empty()
            && value.chars().count() <= 200
            && !value.chars().any(char::is_control)
    };
    let valid = refinement.exclude_genres.len() <= 10
        && refinement.exclude_genres.iter().all(text)
        && refinement
            .rating_min
            .is_none_or(|rating| (0.0..=10.0).contains(&rating))
        && refinement.runtime_min.is_none_or(|minutes| minutes <= 1000)
        && refinement
            .runtime_max
            .is_none_or(|minutes| (1..=1000).contains(&minutes))
        && refinement
            .runtime_min
            .zip(refinement.runtime_max)
            .is_none_or(|(minimum, maximum)| minimum <= maximum)
        && refinement
            .added_days
            .is_none_or(|days| (1..=3650).contains(&days));
    if !valid {
        return Err(serde::de::Error::custom("Invalid filter refinement"));
    }
    Ok(Some(refinement))
}

pub struct RefinementColumns<'a> {
    pub metadata: &'a str,
    pub rating: &'a str,
    pub runtime: &'a str,
    pub added: &'a str,
    pub favorite: &'a str,
}

pub fn refinement_condition(parameter: &str, columns: RefinementColumns) -> String {
    let RefinementColumns {
        metadata,
        rating,
        runtime,
        added,
        favorite,
    } = columns;
    let genres = genre_values(metadata);
    format!(
        "({parameter}->'exclude_genres' IS NULL OR NOT EXISTS(SELECT 1 FROM jsonb_array_elements_text({parameter}->'exclude_genres') AS excluded(value) WHERE EXISTS(SELECT 1 FROM {genres} AS genres(value) WHERE lower(genres.value)=lower(excluded.value)))) AND ({parameter}->>'rating_min' IS NULL OR coalesce({rating},-1)>=({parameter}->>'rating_min')::float8) AND ({parameter}->>'runtime_min' IS NULL OR coalesce({runtime},-1)>=({parameter}->>'runtime_min')::float8) AND ({parameter}->>'runtime_max' IS NULL OR coalesce({runtime},'Infinity'::float8)<=({parameter}->>'runtime_max')::float8) AND (NOT coalesce(({parameter}->>'favorites')::boolean,false) OR {favorite}) AND ({parameter}->>'added_days' IS NULL OR {added}>=now()-({parameter}->>'added_days')::int*interval '1 day')"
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
