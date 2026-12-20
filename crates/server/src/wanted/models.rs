use anyhow::{Result, ensure};
use serde::{Deserialize, Serialize};
use std::collections::HashSet;

pub const RESOLUTIONS: [u16; 4] = [2160, 1080, 720, 480];
const LONGEST_FALLBACK_WAIT_HOURS: u32 = 720;
const MOST_LIST_ENTRIES: usize = 30;

pub fn resolution_class(resolution: u16) -> u16 {
    match resolution {
        2160.. => 2160,
        1080.. => 1080,
        720.. => 720,
        _ => 480,
    }
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Deserialize, Serialize, utoipa::ToSchema)]
#[serde(rename_all = "snake_case")]
pub enum VideoCategory {
    Movies,
    Series,
    Anime,
    Adult,
    Hentai,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Deserialize, Serialize, utoipa::ToSchema)]
#[schema(rename_all = "camelCase")]
#[serde(deny_unknown_fields)]
pub struct VersionChoice {
    pub wanted: u16,
    pub fallback: u16,
    pub fallback_after_hours: u32,
}

impl VersionChoice {
    fn validate(&self) -> Result<()> {
        ensure!(
            RESOLUTIONS.contains(&self.wanted) && RESOLUTIONS.contains(&self.fallback),
            "Unknown resolution"
        );
        ensure!(
            self.fallback <= self.wanted,
            "Fallback above wanted quality"
        );
        ensure!(
            self.fallback_after_hours <= LONGEST_FALLBACK_WAIT_HOURS,
            "Fallback wait too long"
        );
        Ok(())
    }
}

#[derive(Clone, Debug, PartialEq, Eq, Deserialize, Serialize, utoipa::ToSchema)]
#[schema(rename_all = "camelCase")]
#[serde(deny_unknown_fields)]
pub struct WantedVersions {
    pub default: VersionChoice,
    #[serde(default)]
    pub movies: Option<VersionChoice>,
    #[serde(default)]
    pub series: Option<VersionChoice>,
    #[serde(default)]
    pub anime: Option<VersionChoice>,
    #[serde(default)]
    pub adult: Option<VersionChoice>,
    #[serde(default)]
    pub hentai: Option<VersionChoice>,
}

impl Default for WantedVersions {
    fn default() -> Self {
        Self {
            default: VersionChoice {
                wanted: 1080,
                fallback: 720,
                fallback_after_hours: 24,
            },
            movies: None,
            series: None,
            anime: None,
            adult: None,
            hentai: None,
        }
    }
}

impl WantedVersions {
    pub fn choice(&self, category: VideoCategory) -> VersionChoice {
        let specific = match category {
            VideoCategory::Movies => self.movies,
            VideoCategory::Series => self.series,
            VideoCategory::Anime => self.anime,
            VideoCategory::Adult => self.adult,
            VideoCategory::Hentai => self.hentai,
        };
        specific.unwrap_or(self.default)
    }

    fn validate(&self) -> Result<()> {
        for choice in [
            Some(self.default),
            self.movies,
            self.series,
            self.anime,
            self.adult,
            self.hentai,
        ]
        .into_iter()
        .flatten()
        {
            choice.validate()?;
        }
        Ok(())
    }
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Hash, Deserialize, Serialize, utoipa::ToSchema)]
#[serde(rename_all = "snake_case")]
pub enum ReleaseFeature {
    OriginalAudio,
    Hdr,
    SurroundSound,
    Bluray,
    Hevc,
    TrustedGroups,
    Uncensored,
    DualAudio,
    DolbyVision,
    ImmersiveAudio,
    LosslessAudio,
    SeasonPacks,
    SmallerFiles,
    Remux,
    Av1,
}

impl ReleaseFeature {
    pub const ALL: [Self; 15] = [
        Self::OriginalAudio,
        Self::Hdr,
        Self::SurroundSound,
        Self::Bluray,
        Self::Hevc,
        Self::TrustedGroups,
        Self::Uncensored,
        Self::DualAudio,
        Self::DolbyVision,
        Self::ImmersiveAudio,
        Self::LosslessAudio,
        Self::SeasonPacks,
        Self::SmallerFiles,
        Self::Remux,
        Self::Av1,
    ];

    fn wanted_by_default(self) -> bool {
        matches!(
            self,
            Self::OriginalAudio
                | Self::Hdr
                | Self::SurroundSound
                | Self::Bluray
                | Self::Hevc
                | Self::TrustedGroups
                | Self::Uncensored
        )
    }

    pub fn key(self) -> &'static str {
        match self {
            Self::OriginalAudio => "original_audio",
            Self::Hdr => "hdr",
            Self::SurroundSound => "surround_sound",
            Self::Bluray => "bluray",
            Self::Hevc => "hevc",
            Self::TrustedGroups => "trusted_groups",
            Self::Uncensored => "uncensored",
            Self::DualAudio => "dual_audio",
            Self::DolbyVision => "dolby_vision",
            Self::ImmersiveAudio => "immersive_audio",
            Self::LosslessAudio => "lossless_audio",
            Self::SeasonPacks => "season_packs",
            Self::SmallerFiles => "smaller_files",
            Self::Remux => "remux",
            Self::Av1 => "av1",
        }
    }

    pub fn description(self) -> &'static str {
        match self {
            Self::OriginalAudio => "the audio in the title's original language is included",
            Self::Hdr => "HDR picture (HDR10, HDR10+ or Dolby Vision with an HDR10 layer)",
            Self::SurroundSound => "5.1 or 7.1 surround sound",
            Self::Bluray => "encoded from a Blu-ray disc instead of a streaming service",
            Self::Hevc => "HEVC/x265 video, the same picture in smaller files",
            Self::TrustedGroups => "made by a well-known, reliable release group",
            Self::Uncensored => "uncensored version (anime and hentai)",
            Self::DualAudio => "several audio languages in one file",
            Self::DolbyVision => "Dolby Vision HDR",
            Self::ImmersiveAudio => "Dolby Atmos or DTS:X 3D sound",
            Self::LosslessAudio => "lossless audio such as TrueHD, DTS-HD MA, FLAC or LPCM",
            Self::SeasonPacks => "a whole season in one download",
            Self::SmallerFiles => "smaller downloads that still look good",
            Self::Remux => "an untouched copy of the disc, very large files",
            Self::Av1 => "AV1 video, the smallest files but many TVs cannot play it directly",
        }
    }
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Deserialize, Serialize, utoipa::ToSchema)]
#[schema(rename_all = "camelCase")]
#[serde(deny_unknown_fields)]
pub struct FeatureChoice {
    pub feature: ReleaseFeature,
    pub wanted: bool,
}

#[derive(Clone, Debug, PartialEq, Eq, Deserialize, Serialize, utoipa::ToSchema)]
#[schema(rename_all = "camelCase")]
#[serde(deny_unknown_fields)]
pub struct ReleasePreferences {
    #[schema(max_items = 32)]
    pub features: Vec<FeatureChoice>,
    #[serde(default)]
    #[schema(schema_with = crate::api::labels)]
    pub preferred_groups: Vec<String>,
    #[serde(default)]
    #[schema(schema_with = crate::api::labels)]
    pub blocked_groups: Vec<String>,
    #[serde(default)]
    #[schema(schema_with = crate::api::labels)]
    pub excluded_words: Vec<String>,
    #[serde(default)]
    #[schema(schema_with = crate::api::languages)]
    pub preferred_languages: Vec<String>,
}

impl Default for ReleasePreferences {
    fn default() -> Self {
        Self {
            features: ReleaseFeature::ALL
                .into_iter()
                .map(|feature| FeatureChoice {
                    feature,
                    wanted: feature.wanted_by_default(),
                })
                .collect(),
            preferred_groups: Vec::new(),
            blocked_groups: Vec::new(),
            excluded_words: Vec::new(),
            preferred_languages: Vec::new(),
        }
    }
}

impl ReleasePreferences {
    pub fn wanted(&self) -> impl Iterator<Item = ReleaseFeature> + '_ {
        self.features
            .iter()
            .filter(|choice| choice.wanted)
            .map(|choice| choice.feature)
    }

    pub fn summary(&self) -> serde_json::Value {
        serde_json::json!({
            "wanted_features_most_important_first": self
                .wanted()
                .map(|feature| serde_json::json!({"feature": feature.key(), "meaning": feature.description()}))
                .collect::<Vec<_>>(),
            "preferred_groups": self.preferred_groups,
            "blocked_groups": self.blocked_groups,
            "excluded_words": self.excluded_words,
            "preferred_audio_languages": self.preferred_languages,
        })
    }

    #[cfg(test)]
    pub(crate) fn only(wanted: &[ReleaseFeature]) -> Self {
        let rest = ReleaseFeature::ALL
            .into_iter()
            .filter(|feature| !wanted.contains(feature))
            .map(|feature| FeatureChoice {
                feature,
                wanted: false,
            });
        Self {
            features: wanted
                .iter()
                .map(|feature| FeatureChoice {
                    feature: *feature,
                    wanted: true,
                })
                .chain(rest)
                .collect(),
            ..Self::default()
        }
    }

    pub(crate) fn validate(&self) -> Result<()> {
        let unique: HashSet<_> = self.features.iter().map(|choice| choice.feature).collect();
        ensure!(
            unique.len() == ReleaseFeature::ALL.len()
                && self.features.len() == ReleaseFeature::ALL.len(),
            "Every release feature must appear once"
        );
        for values in [
            &self.preferred_groups,
            &self.blocked_groups,
            &self.excluded_words,
            &self.preferred_languages,
        ] {
            ensure!(
                values.len() <= MOST_LIST_ENTRIES
                    && values.iter().all(|value| {
                        !value.trim().is_empty()
                            && value.len() <= 100
                            && !value.chars().any(char::is_control)
                    }),
                "Invalid release preference list"
            );
        }
        Ok(())
    }
}

#[derive(Clone, Debug, Default, PartialEq, Eq, Deserialize, Serialize, utoipa::ToSchema)]
#[schema(rename_all = "camelCase")]
#[serde(deny_unknown_fields)]
pub struct WantedSettings {
    pub versions: WantedVersions,
    pub preferences: ReleasePreferences,
    #[serde(default)]
    pub upgrades: bool,
}

impl WantedSettings {
    pub fn validate(&self) -> Result<()> {
        self.versions.validate()?;
        self.preferences.validate()
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn defaults_are_valid_and_list_every_feature_once() {
        assert!(WantedSettings::default().validate().is_ok());
        assert_eq!(
            ReleasePreferences::default().features.len(),
            ReleaseFeature::ALL.len()
        );
    }

    #[test]
    fn the_migration_seeds_the_same_features_as_the_defaults() {
        let sql = include_str!("../../migrations/0102_wanted_versions.sql");
        let start = sql.find("'features', '").unwrap() + "'features', '".len();
        let end = start + sql[start..].find("'::jsonb").unwrap();
        let seeded: Vec<FeatureChoice> = serde_json::from_str(&sql[start..end]).unwrap();
        assert_eq!(seeded, ReleasePreferences::default().features);
    }

    #[test]
    fn categories_follow_the_default_until_they_choose_their_own() {
        let versions = WantedVersions {
            series: Some(VersionChoice {
                wanted: 720,
                fallback: 480,
                fallback_after_hours: 0,
            }),
            ..WantedVersions::default()
        };
        assert_eq!(versions.choice(VideoCategory::Movies), versions.default);
        assert_eq!(versions.choice(VideoCategory::Series).wanted, 720);
    }

    #[test]
    fn rejects_fallbacks_above_the_wanted_quality_and_missing_features() {
        let mut settings = WantedSettings::default();
        settings.versions.default.fallback = 2160;
        assert!(settings.validate().is_err());
        let mut settings = WantedSettings::default();
        settings.preferences.features.pop();
        assert!(settings.validate().is_err());
        let mut settings = WantedSettings::default();
        let first = settings.preferences.features[0];
        settings.preferences.features[1] = first;
        assert!(settings.validate().is_err());
    }

    #[test]
    fn resolutions_fall_into_the_offered_classes() {
        assert_eq!(resolution_class(4320), 2160);
        assert_eq!(resolution_class(1440), 1080);
        assert_eq!(resolution_class(720), 720);
        assert_eq!(resolution_class(576), 480);
        assert_eq!(resolution_class(360), 480);
    }
}
