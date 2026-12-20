use anyhow::{Result, ensure};
use serde::{Deserialize, Serialize};
use serde_json::Value;
use uuid::Uuid;

pub struct Numbering {
    pub season: Option<i32>,
    pub episodes: Vec<i32>,
    pub absolute: Vec<i32>,
}

#[derive(
    Clone, Debug, PartialEq, Eq, PartialOrd, Ord, Deserialize, Serialize, utoipa::ToSchema,
)]
#[schema(rename_all = "camelCase")]
#[serde(deny_unknown_fields)]
pub struct EpisodeCoordinates {
    pub season: Option<u32>,
    pub number: Option<u32>,
    pub absolute_number: Option<u32>,
}

pub fn validate_members(members: &[EpisodeCoordinates]) -> Result<()> {
    ensure!(
        !members.is_empty() && members.len() <= 100,
        "Invalid episode count"
    );
    let mut conventional = std::collections::HashSet::new();
    let mut absolute = std::collections::HashSet::new();
    for member in members {
        ensure!(
            member.season.is_some() == member.number.is_some()
                && (member.number.is_some() || member.absolute_number.is_some()),
            "Incomplete episode coordinates"
        );
        ensure!(
            member.season.is_none_or(|number| number <= 10000)
                && [member.number, member.absolute_number]
                    .into_iter()
                    .all(|value| value.is_none_or(|number| (1..=10000).contains(&number))),
            "Invalid episode coordinates"
        );
        if let Some(number) = member.number {
            ensure!(
                conventional.insert((member.season, number)),
                "Duplicate episode coordinates"
            )
        }
        if let Some(number) = member.absolute_number {
            ensure!(absolute.insert(number), "Duplicate absolute coordinates")
        }
    }
    Ok(())
}

impl Numbering {
    pub fn members(&self) -> Vec<EpisodeCoordinates> {
        (0..self.episodes.len().max(self.absolute.len()))
            .map(|position| EpisodeCoordinates {
                season: self
                    .episodes
                    .get(position)
                    .and(self.season)
                    .map(|number| number as u32),
                number: self.episodes.get(position).map(|number| *number as u32),
                absolute_number: self.absolute.get(position).map(|number| *number as u32),
            })
            .collect()
    }
}

pub fn members(metadata: &Value) -> Result<Vec<EpisodeCoordinates>> {
    let base = parse(metadata)?.members();
    let Some(value) = metadata
        .get("episode_members")
        .filter(|value| !value.is_null())
    else {
        return Ok(base);
    };
    let members: Vec<EpisodeCoordinates> = serde_json::from_value(value.clone())?;
    validate_members(&members)?;
    if !base.is_empty() {
        ensure!(
            base.len() == members.len()
                && base
                    .iter()
                    .all(|expected| members.iter().any(|member| expected
                        .season
                        .is_none_or(|season| member.season == Some(season))
                        && expected
                            .number
                            .is_none_or(|number| member.number == Some(number))
                        && expected
                            .absolute_number
                            .is_none_or(|number| member.absolute_number == Some(number)))),
            "Conflicting episode numbering"
        );
    }
    Ok(members)
}

pub fn fields(members: &[EpisodeCoordinates]) -> Result<Value> {
    validate_members(members)?;
    let season = members[0]
        .season
        .filter(|season| members.iter().all(|member| member.season == Some(*season)));
    let conventional = season.map(|_| {
        members
            .iter()
            .filter_map(|member| member.number)
            .collect::<Vec<_>>()
    });
    let absolute = members
        .iter()
        .all(|member| member.absolute_number.is_some())
        .then(|| {
            members
                .iter()
                .filter_map(|member| member.absolute_number)
                .collect::<Vec<_>>()
        });
    Ok(
        serde_json::json!({"episode_members":members,"season":season,"episode_numbers":conventional,"absolute_episode_numbers":absolute}),
    )
}

pub fn has_explicit_numbering(metadata: &Value) -> bool {
    [
        "season",
        "episode_numbers",
        "absolute_episode_numbers",
        "episode_members",
    ]
    .iter()
    .any(|field| metadata.get(*field).is_some_and(|value| !value.is_null()))
}

fn numbers(metadata: &Value, field: &str) -> Result<Vec<i32>> {
    let Some(value) = metadata.get(field).filter(|v| !v.is_null()) else {
        return Ok(Vec::new());
    };
    let values = value
        .as_array()
        .ok_or_else(|| anyhow::anyhow!("Invalid episode numbers"))?;
    ensure!(
        !values.is_empty() && values.len() <= 100,
        "Invalid episode count"
    );
    let mut result = Vec::new();
    for value in values {
        let n = value
            .as_u64()
            .filter(|n| (1..=10000).contains(n))
            .ok_or_else(|| anyhow::anyhow!("Invalid episode number"))? as i32;
        ensure!(!result.contains(&n), "Duplicate episode number");
        result.push(n);
    }
    Ok(result)
}

pub fn parse(metadata: &Value) -> Result<Numbering> {
    let numbering = partial(metadata)?;
    ensure!(
        numbering.episodes.is_empty() || numbering.season.is_some(),
        "Season required"
    );
    Ok(numbering)
}

pub fn partial(metadata: &Value) -> Result<Numbering> {
    ensure!(metadata.is_object(), "Invalid television metadata");
    if let Some(value) = metadata.get("series_title").filter(|v| !v.is_null()) {
        let value = value
            .as_str()
            .ok_or_else(|| anyhow::anyhow!("Invalid series title"))?;
        ensure!(
            !value.trim().is_empty() && value.len() <= 300 && !value.chars().any(char::is_control),
            "Invalid series title"
        );
    }
    if let Some(value) = metadata.get("series_id").filter(|v| !v.is_null()) {
        let id = Uuid::parse_str(
            value
                .as_str()
                .ok_or_else(|| anyhow::anyhow!("Invalid series ID"))?,
        )?;
        ensure!(!id.is_nil(), "Invalid series ID");
    }
    let season = metadata
        .get("season")
        .filter(|v| !v.is_null())
        .map(|v| {
            v.as_u64()
                .filter(|n| *n <= 10000)
                .map(|n| n as i32)
                .ok_or_else(|| anyhow::anyhow!("Invalid season"))
        })
        .transpose()?;
    let episodes = numbers(metadata, "episode_numbers")?;
    let absolute = numbers(metadata, "absolute_episode_numbers")?;
    ensure!(
        episodes.is_empty() || absolute.is_empty() || episodes.len() == absolute.len(),
        "Numbering coverage differs"
    );
    Ok(Numbering {
        season,
        episodes,
        absolute,
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn validates_explicit_multi_episode_mapping() {
        let value =
            parse(&json!({"season":0,"episode_numbers":[1,2],"absolute_episode_numbers":[14,15]}))
                .unwrap();
        assert_eq!(value.season, Some(0));
        assert_eq!(value.absolute, vec![14, 15]);
        assert!(parse(&json!({"absolute_episode_numbers":[4,5]})).is_ok());
        for metadata in [
            json!({"season":-1}),
            json!({"episode_numbers":[1]}),
            json!({"season":1,"episode_numbers":[1,1]}),
            json!({"absolute_episode_numbers":["1"]}),
            json!({"season":1,"episode_numbers":[1,2],"absolute_episode_numbers":[1]}),
        ] {
            assert!(parse(&metadata).is_err());
        }
    }

    #[test]
    fn canonical_members_preserve_cross_season_and_partial_absolute_coordinates() {
        for members in [
            vec![
                EpisodeCoordinates {
                    season: Some(1),
                    number: Some(12),
                    absolute_number: Some(12),
                },
                EpisodeCoordinates {
                    season: Some(2),
                    number: Some(1),
                    absolute_number: Some(13),
                },
            ],
            vec![
                EpisodeCoordinates {
                    season: Some(1),
                    number: Some(1),
                    absolute_number: Some(12),
                },
                EpisodeCoordinates {
                    season: Some(1),
                    number: Some(2),
                    absolute_number: None,
                },
            ],
            vec![EpisodeCoordinates {
                season: None,
                number: None,
                absolute_number: Some(12),
            }],
        ] {
            let fields = fields(&members).unwrap();
            assert_eq!(super::members(&fields).unwrap(), members);
        }
        assert!(super::members(&json!({"season":1,"episode_numbers":[1],"episode_members":[{"season":2,"number":1,"absolute_number":null}]})).is_err());
        assert!(
            validate_members(&[EpisodeCoordinates {
                season: None,
                number: Some(1),
                absolute_number: None
            }])
            .is_err()
        );
        assert!(partial(&json!({"episode_numbers":[1]})).is_ok());
        assert!(parse(&json!({"episode_numbers":[1]})).is_err());
    }
}
