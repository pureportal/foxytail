use anyhow::{Result, ensure};
use serde::{Deserialize, Serialize};

#[derive(Clone, Debug, Default, PartialEq, Eq, Deserialize, Serialize, utoipa::ToSchema)]
#[serde(tag = "type", rename_all = "snake_case", deny_unknown_fields)]
pub enum RequestScope {
    #[default]
    Title,
    Season {
        season: u32,
    },
    Episode {
        season: u32,
        episode: u32,
    },
    AbsoluteEpisode {
        episode: u32,
    },
}

#[derive(Clone, Debug, Deserialize, Serialize, utoipa::ToSchema)]
#[schema(rename_all = "camelCase")]
pub struct ExpectedEpisode {
    pub season: u32,
    pub episode: u32,
    pub provider_id: Option<String>,
    pub title: Option<String>,
    pub air_date: Option<chrono::NaiveDate>,
}

impl RequestScope {
    pub(crate) fn manual_episodes(&self, mut numbers: Vec<u32>) -> Result<Vec<ExpectedEpisode>> {
        let Self::Season { season } = *self else {
            ensure!(numbers.is_empty(), "Episode list requires a season request");
            return Ok(self.explicit_episode().into_iter().collect());
        };
        ensure!(
            !numbers.is_empty()
                && numbers.len() <= 10000
                && numbers.iter().all(|number| (1..=10000).contains(number)),
            "Invalid requested episodes"
        );
        numbers.sort_unstable();
        ensure!(
            numbers.windows(2).all(|pair| pair[0] != pair[1]),
            "Duplicate requested episode"
        );
        Ok(numbers
            .into_iter()
            .map(|episode| ExpectedEpisode {
                season,
                episode,
                provider_id: None,
                title: None,
                air_date: None,
            })
            .collect())
    }

    pub(crate) fn explicit_episode(&self) -> Option<ExpectedEpisode> {
        let (season, episode) = match *self {
            Self::Episode { season, episode } => (season, episode),
            Self::AbsoluteEpisode { episode } => (0, episode),
            Self::Title | Self::Season { .. } => return None,
        };
        Some(ExpectedEpisode {
            season,
            episode,
            provider_id: None,
            title: None,
            air_date: None,
        })
    }

    pub fn validate(&self, kind: &str) -> Result<()> {
        match self {
            Self::Title => {}
            Self::Season { season } => ensure!(
                matches!(kind, "series" | "anime") && *season <= 1000,
                "Invalid season scope"
            ),
            Self::Episode { season, episode } => ensure!(
                matches!(kind, "series" | "anime")
                    && *season <= 1000
                    && (1..=10000).contains(episode),
                "Invalid episode scope"
            ),
            Self::AbsoluteEpisode { episode } => ensure!(
                kind == "anime" && (1..=10000).contains(episode),
                "Invalid absolute episode scope"
            ),
        }
        Ok(())
    }
}

#[derive(Deserialize, Serialize, utoipa::ToSchema)]
#[schema(rename_all = "camelCase")]
pub struct EpisodeProgress {
    pub season: u32,
    pub episode: u32,
    pub title: Option<String>,
    pub air_date: Option<chrono::NaiveDate>,
    pub available: bool,
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn manual_seasons_bind_only_explicit_unique_bounded_numbers() {
        let scope = RequestScope::Season { season: 0 };
        for numbers in [vec![], vec![0], vec![10001], vec![3, 1, 3]] {
            assert!(scope.manual_episodes(numbers).is_err());
        }
        assert!(scope.manual_episodes(vec![1; 10001]).is_err());
        let episodes = scope.manual_episodes(vec![10000, 3, 1]).unwrap();
        assert_eq!(
            episodes
                .iter()
                .map(|episode| (episode.season, episode.episode))
                .collect::<Vec<_>>(),
            vec![(0, 1), (0, 3), (0, 10000)]
        );
        assert!(
            episodes
                .iter()
                .all(|episode| episode.provider_id.is_none() && episode.air_date.is_none())
        );
    }

    #[test]
    fn manual_lists_cannot_replace_single_episode_or_title_scopes() {
        for scope in [
            RequestScope::Title,
            RequestScope::Episode {
                season: 1,
                episode: 4,
            },
            RequestScope::AbsoluteEpisode { episode: 4 },
        ] {
            assert!(scope.manual_episodes(vec![1, 2]).is_err());
        }
        assert!(
            RequestScope::Title
                .manual_episodes(vec![])
                .unwrap()
                .is_empty()
        );
        assert_eq!(
            RequestScope::AbsoluteEpisode { episode: 4 }
                .manual_episodes(vec![])
                .unwrap()[0]
                .season,
            0
        );
    }
}
