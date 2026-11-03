use crate::television::numbering;
use anyhow::{Result, ensure};
use chrono::{Datelike, NaiveDate};
use serde::{Deserialize, Serialize};
use serde_json::Value;

#[derive(Clone, Deserialize, Serialize)]
#[serde(deny_unknown_fields)]
pub(crate) struct EpisodeMetadata {
    pub season: Option<u32>,
    pub number: Option<u32>,
    pub absolute_number: Option<u32>,
    pub title: Option<String>,
    pub overview: Option<String>,
    pub air_date: Option<NaiveDate>,
    pub year: Option<u16>,
    #[serde(default)]
    pub aliases: Vec<String>,
    #[serde(default)]
    pub genres: Vec<String>,
    pub external_ids: Value,
}

pub(crate) fn validate(episodes: &[EpisodeMetadata]) -> Result<()> {
    ensure!(episodes.len() <= 100, "Too many episode metadata entries");
    if !episodes.is_empty() {
        numbering::validate_members(
            &episodes
                .iter()
                .map(EpisodeMetadata::coordinates)
                .collect::<Vec<_>>(),
        )?;
    }
    for episode in episodes {
        ensure!(
            episode
                .air_date
                .is_none_or(|date| (1..=9999).contains(&date.year())),
            "Invalid episode date"
        );
        ensure!(
            episode.year.is_none_or(|year| (1..=9999).contains(&year)),
            "Invalid episode year"
        );
        for (text, limit) in [
            (episode.title.as_deref(), 300),
            (episode.overview.as_deref(), 16000),
        ] {
            ensure!(
                text.is_none_or(|value| !value.trim().is_empty()
                    && value.len() <= limit
                    && !value.contains('\0')),
                "Invalid episode text"
            );
        }
        for values in [&episode.aliases, &episode.genres] {
            ensure!(
                values.len() <= 100
                    && values.iter().all(|value| !value.trim().is_empty()
                        && value.len() <= 300
                        && !value.contains('\0')),
                "Invalid episode list"
            );
        }
        let ids = episode
            .external_ids
            .as_object()
            .ok_or_else(|| anyhow::anyhow!("Invalid episode identities"))?;
        ensure!(ids.len() <= 32, "Too many episode identities");
        for (namespace, value) in ids {
            let (Some((provider, namespace_entity)), Some(entity), Some(id)) = (
                namespace.rsplit_once(':'),
                value["entity"].as_str(),
                value["id"].as_str(),
            ) else {
                anyhow::bail!("Invalid episode identity")
            };
            ensure!(
                value.as_object().is_some_and(|value| value.len() == 2)
                    && !provider.is_empty()
                    && provider.len() <= 32
                    && provider == provider.to_ascii_lowercase()
                    && provider
                        .bytes()
                        .all(|byte| byte.is_ascii_alphanumeric() || matches!(byte, b'_' | b'-'))
                    && namespace_entity == entity
                    && matches!(entity, "episode" | "tv" | "anime")
                    && !id.is_empty()
                    && id.len() <= 128
                    && !id.chars().any(char::is_control),
                "Invalid episode identity"
            );
        }
    }
    Ok(())
}

pub(super) fn from_nfo(payload: &Value, season: u32, number: u32) -> Result<EpisodeMetadata> {
    let fields = &payload["fields"];
    let declared = numbering::partial(fields)?;
    ensure!(
        declared
            .season
            .is_none_or(|declared| declared == season as i32)
            && (declared.episodes.is_empty() || declared.episodes == vec![number as i32])
            && declared.absolute.len() <= 1,
        "Episode NFO filename and numbering differ"
    );
    let coordinates = numbering::EpisodeCoordinates {
        season: Some(season),
        number: Some(number),
        absolute_number: declared.absolute.first().map(|number| *number as u32),
    };
    let episode = from_fields(payload, coordinates)?;
    ensure!(episode.title.is_some(), "Episode NFO title required");
    Ok(episode)
}

impl EpisodeMetadata {
    pub(crate) fn coordinates(&self) -> numbering::EpisodeCoordinates {
        numbering::EpisodeCoordinates {
            season: self.season,
            number: self.number,
            absolute_number: self.absolute_number,
        }
    }
}

pub(super) fn from_fields(
    payload: &Value,
    coordinates: numbering::EpisodeCoordinates,
) -> Result<EpisodeMetadata> {
    let fields = &payload["fields"];
    let episode = EpisodeMetadata {
        season: coordinates.season,
        number: coordinates.number,
        absolute_number: coordinates.absolute_number,
        title: fields["title"].as_str().map(str::to_owned),
        overview: fields["overview"].as_str().map(str::to_owned),
        air_date: fields
            .get("air_date")
            .cloned()
            .map(serde_json::from_value)
            .transpose()?,
        year: fields["year"].as_u64().map(|number| number as u16),
        aliases: fields
            .get("aliases")
            .cloned()
            .map(serde_json::from_value)
            .transpose()?
            .unwrap_or_default(),
        genres: fields
            .get("genres")
            .cloned()
            .map(serde_json::from_value)
            .transpose()?
            .unwrap_or_default(),
        external_ids: payload["external_ids"].clone(),
    };
    validate(std::slice::from_ref(&episode))?;
    Ok(episode)
}
