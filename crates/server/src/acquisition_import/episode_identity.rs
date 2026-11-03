use super::{
    claims::FileClaims,
    identity::{ImportChoice, reject},
};
use crate::{
    requests::scope::ExpectedEpisode,
    television::{
        numbering::{self, EpisodeCoordinates},
        sidecars::{self, EpisodeMetadata},
    },
};
use serde_json::Value;

pub(super) struct Coverage {
    pub episodes: Vec<(u32, u32)>,
    pub members: Vec<EpisodeCoordinates>,
}

fn scope(member: &EpisodeCoordinates, absolute: bool) -> Option<(u32, u32)> {
    if absolute {
        Some((0, member.absolute_number?))
    } else {
        Some((member.season?, member.number?))
    }
}

pub(super) fn resolve(
    claims: &FileClaims,
    manifest: &Value,
    choice: Option<&ImportChoice>,
    expected: &[ExpectedEpisode],
    absolute: bool,
    series_matched: bool,
) -> anyhow::Result<Coverage> {
    let metadata: Vec<EpisodeMetadata> = manifest
        .get("episode_metadata")
        .cloned()
        .map(serde_json::from_value)
        .transpose()
        .map_err(|_| reject("import_metadata_invalid"))?
        .unwrap_or_default();
    sidecars::validate_metadata(&metadata).map_err(|_| reject("import_metadata_invalid"))?;
    let known: Option<Vec<EpisodeCoordinates>> = manifest
        .get("episode_members")
        .cloned()
        .map(serde_json::from_value)
        .transpose()
        .map_err(|_| reject("import_metadata_invalid"))?;
    if let Some(known) = &known {
        numbering::validate_members(known).map_err(|_| reject("import_metadata_invalid"))?;
    }
    let claimed = (0..claims.episodes.len().max(claims.absolute_episodes.len()))
        .map(|index| EpisodeCoordinates {
            season: claims.episodes.get(index).and(claims.season),
            number: claims.episodes.get(index).copied(),
            absolute_number: claims.absolute_episodes.get(index).copied(),
        })
        .collect::<Vec<_>>();
    for metadata in &metadata {
        if let Some(coordinates) = scope(&metadata.coordinates(), absolute)
            && let Some(episode) = expected
                .iter()
                .find(|episode| (episode.season, episode.episode) == coordinates)
            && let (Some(expected), Some(actual)) = (
                episode.provider_id.as_deref(),
                metadata.external_ids["tmdb:episode"]["id"].as_str(),
            )
            && expected != actual
        {
            return Err(reject("import_identity_mismatch"));
        }
    }
    let mut members = if let Some(choice) = choice {
        if let Some(members) = &choice.members {
            if choice.season.is_some() || !choice.episodes.is_empty() {
                return Err(reject("import_selection_invalid"));
            }
            members.clone()
        } else {
            choice
                .episodes
                .iter()
                .map(|number| EpisodeCoordinates {
                    season: (!absolute)
                        .then_some(choice.season.or(claims.season))
                        .flatten(),
                    number: (!absolute).then_some(*number),
                    absolute_number: absolute.then_some(*number),
                })
                .collect()
        }
    } else if let Some(known) = known {
        known
    } else {
        claimed
            .iter()
            .filter(|member| {
                if absolute {
                    member.absolute_number.is_some()
                } else {
                    member.number.is_some()
                }
            })
            .cloned()
            .collect()
    };
    if members.is_empty() {
        return Err(reject("import_identity_review"));
    }
    numbering::validate_members(&members).map_err(|_| {
        reject(if choice.is_some() {
            "import_episode_scope"
        } else {
            "import_identity_review"
        })
    })?;
    let mut episodes = Vec::with_capacity(members.len());
    for member in &mut members {
        let coordinates =
            scope(member, absolute).ok_or_else(|| reject("import_identity_review"))?;
        if let Some(claimed) = claimed
            .iter()
            .find(|claimed| scope(claimed, absolute) == Some(coordinates))
        {
            member.season = member.season.or(claimed.season);
            member.number = member.number.or(claimed.number);
            member.absolute_number = member.absolute_number.or(claimed.absolute_number);
        }
        let expected = expected
            .iter()
            .find(|episode| (episode.season, episode.episode) == coordinates)
            .ok_or_else(|| reject("import_episode_scope"))?;
        let metadata = metadata
            .iter()
            .find(|metadata| scope(&metadata.coordinates(), absolute) == Some(coordinates));
        let ids = metadata
            .map(|metadata| &metadata.external_ids)
            .unwrap_or(&claims.external_ids);
        let actual = ids["tmdb:episode"]["id"].as_str();
        if let (Some(expected), Some(actual)) = (expected.provider_id.as_deref(), actual)
            && expected != actual
        {
            return Err(reject("import_identity_mismatch"));
        }
        if let (Some(expected), Some(actual)) = (
            expected.provider_id.as_deref(),
            claims.external_ids["tmdb:episode"]["id"].as_str(),
        ) && expected != actual
        {
            return Err(reject("import_identity_mismatch"));
        }
        let episode_matched = expected
            .provider_id
            .as_deref()
            .zip(actual)
            .is_some_and(|(expected, actual)| expected == actual);
        if !series_matched && !episode_matched && choice.is_none() {
            return Err(reject("import_identity_review"));
        }
        if let Some(metadata) = metadata {
            member.season = member.season.or(metadata.season);
            member.number = member.number.or(metadata.number);
            member.absolute_number = member.absolute_number.or(metadata.absolute_number);
        }
        episodes.push(coordinates);
    }
    numbering::validate_members(&members).map_err(|_| reject("import_episode_duplicate"))?;
    Ok(Coverage { episodes, members })
}
