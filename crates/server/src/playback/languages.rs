pub mod api;

use crate::{
    AppState,
    error::{ApiError, ApiResult},
    languages,
};
use axum::http::StatusCode;
use serde::{Deserialize, Serialize};
use serde_json::Value;
use sqlx::FromRow;
use uuid::Uuid;

const LANGUAGE_LIMIT: usize = 8;

#[derive(
    Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize, utoipa::ToSchema, sqlx::Type,
)]
#[serde(rename_all = "snake_case")]
#[sqlx(type_name = "text", rename_all = "snake_case")]
pub enum SubtitleMode {
    Off,
    Forced,
    Foreign,
    Always,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, sqlx::Type)]
#[sqlx(type_name = "text", rename_all = "snake_case")]
pub(crate) enum LanguageCategory {
    Movies,
    Series,
    Anime,
}

impl LanguageCategory {
    fn of(item: &Value) -> Self {
        if item["category"] == "anime" {
            Self::Anime
        } else if item["kind"] == "movie" {
            Self::Movies
        } else {
            Self::Series
        }
    }
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize, FromRow, utoipa::ToSchema)]
#[schema(rename_all = "camelCase")]
#[serde(deny_unknown_fields)]
pub struct LanguageDefaults {
    #[schema(schema_with = crate::api::languages)]
    pub audio_languages: Vec<String>,
    pub subtitle_mode: SubtitleMode,
    #[schema(schema_with = crate::api::languages)]
    pub subtitle_languages: Vec<String>,
    pub hearing_impaired: bool,
}

impl LanguageDefaults {
    fn standard(category: LanguageCategory) -> Self {
        match category {
            LanguageCategory::Movies | LanguageCategory::Series => Self {
                audio_languages: Vec::new(),
                subtitle_mode: SubtitleMode::Forced,
                subtitle_languages: Vec::new(),
                hearing_impaired: false,
            },
            LanguageCategory::Anime => Self {
                audio_languages: vec!["ja".into()],
                subtitle_mode: SubtitleMode::Always,
                subtitle_languages: vec!["en".into()],
                hearing_impaired: false,
            },
        }
    }

    fn validate(&self) -> ApiResult<()> {
        let valid = |list: &[String]| {
            list.len() <= LANGUAGE_LIMIT
                && list.iter().enumerate().all(|(index, language)| {
                    languages::language_tag(language).as_deref() == Some(language.as_str())
                        && !list[..index].contains(language)
                })
        };
        if valid(&self.audio_languages) && valid(&self.subtitle_languages) {
            Ok(())
        } else {
            Err(ApiError(
                StatusCode::BAD_REQUEST,
                "invalid_playback_languages",
            ))
        }
    }
}

#[derive(Serialize, Deserialize, utoipa::ToSchema)]
#[schema(rename_all = "camelCase")]
#[serde(deny_unknown_fields)]
pub struct PlaybackLanguages {
    pub movies: LanguageDefaults,
    pub series: LanguageDefaults,
    pub anime: LanguageDefaults,
}

#[derive(Default, Serialize, FromRow, utoipa::ToSchema)]
#[schema(rename_all = "camelCase")]
pub struct TitleLanguages {
    pub audio_language: Option<String>,
    pub subtitle_mode: Option<SubtitleMode>,
    pub subtitle_language: Option<String>,
}

#[derive(Clone, Copy)]
pub(crate) enum Title {
    Movie(Uuid),
    Series(Uuid),
}

impl Title {
    fn column(self) -> &'static str {
        match self {
            Self::Movie(_) => "movie_id",
            Self::Series(_) => "series_id",
        }
    }

    fn id(self) -> Uuid {
        match self {
            Self::Movie(id) | Self::Series(id) => id,
        }
    }

    async fn of_item(state: &AppState, item: Uuid) -> ApiResult<Option<Self>> {
        let (movie, series): (Option<Uuid>, Option<Uuid>) = sqlx::query_as("SELECT (SELECT movie_id FROM movie_items WHERE item_id=$1),(SELECT e.series_id FROM tv_episode_items m JOIN tv_episodes e ON e.id=m.episode_id WHERE m.item_id=$1 ORDER BY e.id LIMIT 1)")
            .bind(item)
            .fetch_one(&state.db)
            .await?;
        Ok(movie.map(Self::Movie).or(series.map(Self::Series)))
    }

    async fn languages(self, state: &AppState, profile: Uuid) -> ApiResult<TitleLanguages> {
        let sql = format!(
            "SELECT audio_language,subtitle_mode,subtitle_language FROM profile_title_languages WHERE profile_id=$1 AND {}=$2",
            self.column()
        );
        Ok(sqlx::query_as(sqlx::AssertSqlSafe(sql.as_str()))
            .bind(profile)
            .bind(self.id())
            .fetch_optional(&state.db)
            .await?
            .unwrap_or_default())
    }
}

pub(crate) async fn defaults(
    state: &AppState,
    profile: Uuid,
    category: LanguageCategory,
) -> ApiResult<LanguageDefaults> {
    Ok(sqlx::query_as("SELECT audio_languages,subtitle_mode,subtitle_languages,hearing_impaired FROM profile_playback_languages WHERE profile_id=$1 AND category=$2")
        .bind(profile)
        .bind(category)
        .fetch_optional(&state.db)
        .await?
        .unwrap_or_else(|| LanguageDefaults::standard(category)))
}

#[derive(Debug, PartialEq, Eq)]
pub(crate) struct Preference {
    pub audio: Vec<String>,
    pub subtitle_mode: SubtitleMode,
    pub subtitles: Vec<String>,
    pub hearing_impaired: bool,
}

impl Preference {
    fn new(defaults: LanguageDefaults, title: TitleLanguages) -> Self {
        let first = |chosen: Option<String>, rest: Vec<String>| {
            chosen
                .into_iter()
                .chain(rest)
                .fold(Vec::new(), |mut list, language| {
                    if !list.contains(&language) {
                        list.push(language);
                    }
                    list
                })
        };
        Self {
            audio: first(title.audio_language, defaults.audio_languages),
            subtitle_mode: title.subtitle_mode.unwrap_or(defaults.subtitle_mode),
            subtitles: first(title.subtitle_language, defaults.subtitle_languages),
            hearing_impaired: defaults.hearing_impaired,
        }
    }
}

pub(crate) async fn preference(
    state: &AppState,
    profile: Uuid,
    item: &Value,
) -> ApiResult<Preference> {
    let id = item["id"]
        .as_str()
        .and_then(|id| Uuid::parse_str(id).ok())
        .ok_or(ApiError(StatusCode::INTERNAL_SERVER_ERROR, "invalid_item"))?;
    let defaults = defaults(state, profile, LanguageCategory::of(item)).await?;
    let title = match Title::of_item(state, id).await? {
        Some(title) => title.languages(state, profile).await?,
        None => TitleLanguages::default(),
    };
    Ok(Preference::new(defaults, title))
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn categories_follow_the_item() {
        assert_eq!(
            LanguageCategory::of(&json!({"kind":"movie","category":"standard"})),
            LanguageCategory::Movies
        );
        assert_eq!(
            LanguageCategory::of(&json!({"kind":"movie","category":"anime"})),
            LanguageCategory::Anime
        );
        assert_eq!(
            LanguageCategory::of(&json!({"kind":"series","category":"standard"})),
            LanguageCategory::Series
        );
    }

    #[test]
    fn title_choices_come_before_the_category_defaults() {
        let defaults = LanguageDefaults {
            audio_languages: vec!["ja".into(), "en".into()],
            subtitle_mode: SubtitleMode::Always,
            subtitle_languages: vec!["en".into()],
            hearing_impaired: true,
        };
        let preference = Preference::new(
            defaults.clone(),
            TitleLanguages {
                audio_language: Some("en".into()),
                subtitle_mode: Some(SubtitleMode::Off),
                subtitle_language: None,
            },
        );
        assert_eq!(preference.audio, ["en", "ja"]);
        assert_eq!(preference.subtitle_mode, SubtitleMode::Off);
        assert_eq!(preference.subtitles, ["en"]);
        assert!(preference.hearing_impaired);
        let untouched = Preference::new(defaults, TitleLanguages::default());
        assert_eq!(untouched.audio, ["ja", "en"]);
        assert_eq!(untouched.subtitle_mode, SubtitleMode::Always);
    }

    #[test]
    fn stored_lists_hold_distinct_normalized_codes() {
        let defaults = |audio: &[&str]| LanguageDefaults {
            audio_languages: audio.iter().map(|value| value.to_string()).collect(),
            subtitle_mode: SubtitleMode::Forced,
            subtitle_languages: Vec::new(),
            hearing_impaired: false,
        };
        assert!(defaults(&["de", "en"]).validate().is_ok());
        assert!(defaults(&["German"]).validate().is_err());
        assert!(defaults(&["de", "de"]).validate().is_err());
        assert!(defaults(&["und"]).validate().is_err());
        assert!(defaults(&["de"; 9]).validate().is_err());
    }
}
