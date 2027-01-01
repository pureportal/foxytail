use super::{Judgement, Quality, Verdict};
use crate::{
    AppState, acquisition_import::identity::ImportChoice, requests::coverage,
    television::numbering::EpisodeCoordinates,
};
use anyhow::{Result, anyhow};
use chrono::NaiveDate;
use serde::Deserialize;
use serde_json::{Value, json};
use std::collections::HashSet;
use uuid::Uuid;

pub(super) const IDENTITY: &str = "You check downloads for a self-hosted series and anime library before they are added to it. Decide two things. First, whether the downloaded files contain the requested series, and which requested episodes each file holds. The library section tells you what kind of series was requested (for example an anime rather than a live-action series with the same name). File names often use translated, romanized, abbreviated or differently written titles, and may count episodes through all seasons, start again with every part, or call them OVAs or specials. Match files to episodes by number, episode title, air date, runtime and the order of the files. When the names alone leave doubt, look up the series, its other titles and its episode list on the web. In files, list every file that holds a requested episode together with the episode_index of each episode in it. Use every episode at most once and take the better file when two hold the same episode. Leave out samples, trailers, extras, episodes that were not requested and files whose episodes are all in the library already. Answer \"different\" only when the files clearly belong to another series, are fake or unrelated content, or hold none of the requested episodes that are missing from the library. Decide for what the evidence points to and answer \"unsure\" only when it points neither way, because the owner then has to check the files.";

#[derive(Debug, Deserialize)]
#[serde(deny_unknown_fields)]
pub(super) struct Answer {
    verdict: Judgement,
    quality: Quality,
    files: Vec<MatchedFile>,
    reason: String,
}

#[derive(Debug, Deserialize)]
#[serde(deny_unknown_fields)]
struct MatchedFile {
    file_index: usize,
    episode_indexes: Vec<usize>,
}

struct RequestedEpisode {
    season: u32,
    number: u32,
    title: Option<String>,
    air_date: Option<NaiveDate>,
    in_library: bool,
}

pub(super) struct Episodes {
    requested: Vec<RequestedEpisode>,
    absolute: bool,
}

pub(super) fn schema() -> Value {
    json!({
        "type": "array",
        "items": {
            "type": "object",
            "additionalProperties": false,
            "required": ["file_index", "episode_indexes"],
            "properties": {
                "file_index": {"type": "integer"},
                "episode_indexes": {"type": "array", "items": {"type": "integer"}},
            },
        },
    })
}

impl Episodes {
    pub(super) async fn load(state: &AppState, request: Uuid, absolute: bool) -> Result<Self> {
        let mut connection = state.db.acquire().await?;
        let in_library: HashSet<(u32, u32)> = coverage::episode_states(&mut connection, request)
            .await
            .map_err(|error| anyhow!(error.1))?
            .into_iter()
            .filter(|episode| episode.available)
            .map(|episode| (episode.season, episode.episode))
            .collect();
        let rows: Vec<(i32, i32, Option<String>, Option<NaiveDate>)> = sqlx::query_as(
            "SELECT season,episode,title,air_date FROM request_episodes WHERE request_id=$1 ORDER BY season,episode",
        )
        .bind(request)
        .fetch_all(&mut *connection)
        .await?;
        let requested = rows
            .into_iter()
            .map(|(season, number, title, air_date)| {
                let (season, number) = (season as u32, number as u32);
                RequestedEpisode {
                    season,
                    number,
                    title,
                    air_date,
                    in_library: in_library.contains(&(season, number)),
                }
            })
            .collect();
        Ok(Self {
            requested,
            absolute,
        })
    }

    pub(super) fn is_empty(&self) -> bool {
        self.requested.is_empty()
    }

    pub(super) fn evidence(&self) -> Value {
        self.requested
            .iter()
            .enumerate()
            .map(|(index, episode)| {
                json!({
                    "episode_index": index,
                    "season": (!self.absolute).then_some(episode.season),
                    "number": episode.number,
                    "title": episode.title,
                    "air_date": episode.air_date,
                    "in_library": episode.in_library,
                })
            })
            .collect()
    }

    pub(super) fn verdict(&self, answer: Answer, file_count: usize) -> Verdict {
        Verdict {
            judgement: answer.verdict,
            quality: answer.quality,
            files: self.choices(&answer.files, file_count).unwrap_or_default(),
            reason: answer.reason,
        }
    }

    fn choices(&self, files: &[MatchedFile], file_count: usize) -> Option<Vec<ImportChoice>> {
        let mut used = HashSet::new();
        files
            .iter()
            .filter(|file| !file.episode_indexes.is_empty())
            .map(|file| {
                let members = file
                    .episode_indexes
                    .iter()
                    .map(|index| {
                        let episode = self.requested.get(*index)?;
                        used.insert(*index).then(|| self.coordinates(episode))
                    })
                    .collect::<Option<Vec<_>>>()?;
                (file.file_index < file_count).then(|| ImportChoice {
                    file_index: file.file_index as u32,
                    season: None,
                    episodes: Vec::new(),
                    members: Some(members),
                })
            })
            .collect()
    }

    fn coordinates(&self, episode: &RequestedEpisode) -> EpisodeCoordinates {
        EpisodeCoordinates {
            season: (!self.absolute).then_some(episode.season),
            number: (!self.absolute).then_some(episode.number),
            absolute_number: self.absolute.then_some(episode.number),
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn episodes(absolute: bool) -> Episodes {
        let requested = [1, 2, 3]
            .map(|number| RequestedEpisode {
                season: u32::from(!absolute) * 2,
                number,
                title: None,
                air_date: None,
                in_library: false,
            })
            .into();
        Episodes {
            requested,
            absolute,
        }
    }

    fn answer(files: Value) -> Answer {
        serde_json::from_value(
            json!({"verdict": "same", "quality": "fine", "files": files, "reason": "r"}),
        )
        .unwrap()
    }

    #[test]
    fn files_are_matched_to_the_requested_episodes() {
        let files = json!([
            {"file_index": 1, "episode_indexes": [0, 1]},
            {"file_index": 0, "episode_indexes": []},
        ]);
        let coordinates = |season, number, absolute_number| EpisodeCoordinates {
            season,
            number,
            absolute_number,
        };
        let seasons = episodes(false).verdict(answer(files.clone()), 2).files;
        assert_eq!(seasons.len(), 1);
        assert_eq!(seasons[0].file_index, 1);
        assert_eq!(
            seasons[0].members,
            Some(vec![
                coordinates(Some(2), Some(1), None),
                coordinates(Some(2), Some(2), None),
            ])
        );
        let absolute = episodes(true).verdict(answer(files), 2).files;
        assert_eq!(
            absolute[0].members,
            Some(vec![
                coordinates(None, None, Some(1)),
                coordinates(None, None, Some(2)),
            ])
        );
    }

    #[test]
    fn an_answer_with_unknown_or_repeated_entries_chooses_nothing() {
        for files in [
            json!([{"file_index": 2, "episode_indexes": [0]}]),
            json!([{"file_index": 0, "episode_indexes": [3]}]),
            json!([{"file_index": 0, "episode_indexes": [0]}, {"file_index": 1, "episode_indexes": [0]}]),
        ] {
            assert!(episodes(false).verdict(answer(files), 2).files.is_empty());
        }
    }
}
