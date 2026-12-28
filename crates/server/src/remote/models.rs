use crate::{
    error::{ApiError, ApiResult},
    television::catalog::EpisodeOrder,
};
use axum::http::StatusCode;
use chrono::TimeDelta;
use serde::{Deserialize, Serialize};
use utoipa::ToSchema;
use uuid::Uuid;

const MUSIC_QUEUE_LIMIT: usize = 10000;
const TRACK_LIMIT: usize = 200;
const TEXT_LIMIT: usize = 300;
const TRACK_ID_LIMIT: usize = 80;
const LONGEST_SKIP_SECONDS: f64 = 3600.;

#[derive(Deserialize, ToSchema)]
#[schema(rename_all = "camelCase")]
#[serde(deny_unknown_fields)]
pub struct ReceiverPresence {
    #[schema(max_length = 80)]
    pub name: String,
}

#[derive(Serialize, Deserialize, ToSchema)]
#[schema(rename_all = "camelCase")]
pub struct RemoteReceiver {
    pub id: Uuid,
    pub name: String,
    pub local: bool,
    pub playback: Option<ReceiverPlayback>,
}

#[derive(Serialize, Deserialize, ToSchema)]
#[schema(rename_all = "camelCase")]
#[serde(deny_unknown_fields)]
pub struct ReceiverReport {
    pub playback: Option<ReceiverPlayback>,
}

#[derive(Serialize, Deserialize, ToSchema)]
#[schema(rename_all = "camelCase")]
#[serde(deny_unknown_fields)]
pub struct ReceiverPlayback {
    pub item_id: Uuid,
    #[schema(max_length = 300)]
    pub title: String,
    #[schema(max_length = 300)]
    pub subtitle: Option<String>,
    pub position: f64,
    pub duration: Option<f64>,
    pub paused: bool,
    #[schema(maximum = 100)]
    pub volume: Option<u8>,
    pub has_next: bool,
    pub has_previous: bool,
    #[schema(max_items = 200)]
    pub audio: Vec<ReceiverTrack>,
    #[schema(max_items = 200)]
    pub subtitles: Vec<ReceiverTrack>,
    #[schema(schema_with = crate::api::closed_variants::<RemoteCommand>)]
    pub source: RemoteCommand,
}

#[derive(Serialize, Deserialize, ToSchema)]
#[schema(rename_all = "camelCase")]
#[serde(deny_unknown_fields)]
pub struct ReceiverTrack {
    #[schema(max_length = 80)]
    pub id: String,
    #[schema(max_length = 300)]
    pub label: String,
    pub selected: bool,
}

fn valid_text(text: &str) -> bool {
    !text.is_empty() && text.chars().count() <= TEXT_LIMIT && !text.chars().any(char::is_control)
}

fn valid_position(position: f64) -> bool {
    position.is_finite() && position >= 0.
}

fn valid_track(id: &str) -> bool {
    !id.is_empty() && id.len() <= TRACK_ID_LIMIT && id.bytes().all(|byte| byte.is_ascii_graphic())
}

impl ReceiverPlayback {
    pub(super) fn validate(&self) -> ApiResult<()> {
        let valid = valid_text(&self.title)
            && self.subtitle.as_deref().is_none_or(valid_text)
            && valid_position(self.position)
            && self.duration.is_none_or(valid_position)
            && self.volume.is_none_or(|volume| volume <= 100)
            && [&self.audio, &self.subtitles].into_iter().all(|tracks| {
                tracks.len() <= TRACK_LIMIT
                    && tracks
                        .iter()
                        .all(|track| valid_track(&track.id) && valid_text(&track.label))
            })
            && self.source.starts_playback();
        if !valid {
            return Err(ApiError(
                StatusCode::BAD_REQUEST,
                "invalid_receiver_playback",
            ));
        }
        self.source.validate()
    }

    pub(super) fn after(mut self, elapsed: TimeDelta) -> Self {
        if !self.paused {
            self.position += elapsed.as_seconds_f64().max(0.);
        }
        if let Some(duration) = self.duration {
            self.position = self.position.min(duration);
        }
        self
    }
}

#[derive(Serialize, Deserialize, ToSchema)]
#[schema(rename_all = "camelCase")]
pub struct RemoteCommands {
    pub commands: Vec<RemoteCommand>,
}

#[derive(Serialize, Deserialize, ToSchema)]
#[schema(rename_all = "camelCase")]
#[serde(deny_unknown_fields)]
pub struct PlaybackCommand {
    #[schema(schema_with = crate::api::closed_variants::<RemoteCommand>)]
    pub command: RemoteCommand,
}

#[derive(Serialize, Deserialize, ToSchema)]
#[serde(tag = "type", rename_all = "snake_case", deny_unknown_fields)]
pub enum RemoteCommand {
    #[schema(rename_all = "camelCase")]
    Movie {
        movie_id: Uuid,
        edition_id: Option<Uuid>,
        file_id: Option<Uuid>,
        #[schema(max_length = 128)]
        expected_fingerprint: Option<String>,
        resume: bool,
        start_position: Option<f64>,
    },
    #[schema(rename_all = "camelCase")]
    Series {
        series_id: Option<Uuid>,
        start_episode_id: Option<Uuid>,
        order: Option<EpisodeOrder>,
        order_id: Option<Uuid>,
        #[serde(default)]
        shuffle: bool,
    },
    #[schema(rename_all = "camelCase")]
    Item {
        item_id: Uuid,
    },
    Music {
        #[schema(max_items = 10000)]
        items: Vec<Uuid>,
        position: u32,
    },
    #[schema(rename_all = "camelCase")]
    Book {
        book_id: Uuid,
    },
    Stop,
    Pause,
    Resume,
    Next,
    Previous,
    Seek {
        position: f64,
    },
    Skip {
        seconds: f64,
    },
    Volume {
        #[schema(maximum = 100)]
        level: u8,
    },
    Audio {
        #[schema(max_length = 80)]
        track: String,
    },
    Subtitles {
        #[schema(max_length = 80)]
        track: Option<String>,
    },
}

impl RemoteCommand {
    fn starts_playback(&self) -> bool {
        matches!(
            self,
            Self::Movie { .. }
                | Self::Series { .. }
                | Self::Item { .. }
                | Self::Music { .. }
                | Self::Book { .. }
        )
    }

    pub(super) fn validate(&self) -> ApiResult<()> {
        match self {
            Self::Movie {
                file_id,
                expected_fingerprint,
                start_position,
                ..
            } => {
                crate::playback::validate_fingerprint(*file_id, expected_fingerprint.as_deref())?;
                if start_position.is_some_and(|position| {
                    !position.is_finite() || position < 0. || file_id.is_none()
                }) {
                    return Err(ApiError(StatusCode::BAD_REQUEST, "invalid_movie_position"));
                }
            }
            Self::Series {
                series_id,
                start_episode_id,
                shuffle,
                ..
            } if series_id.is_none() && (start_episode_id.is_some() || *shuffle) => {
                return Err(ApiError(StatusCode::BAD_REQUEST, "invalid_video_queue"));
            }
            Self::Music { items, position }
                if items.is_empty()
                    || items.len() > MUSIC_QUEUE_LIMIT
                    || *position as usize >= items.len() =>
            {
                return Err(ApiError(StatusCode::BAD_REQUEST, "invalid_music_queue"));
            }
            Self::Seek { position } if !valid_position(*position) => {
                return Err(ApiError(StatusCode::BAD_REQUEST, "invalid_remote_command"));
            }
            Self::Skip { seconds }
                if !seconds.is_finite() || seconds.abs() > LONGEST_SKIP_SECONDS =>
            {
                return Err(ApiError(StatusCode::BAD_REQUEST, "invalid_remote_command"));
            }
            Self::Volume { level } if *level > 100 => {
                return Err(ApiError(StatusCode::BAD_REQUEST, "invalid_remote_command"));
            }
            Self::Audio { track } | Self::Subtitles { track: Some(track) }
                if !valid_track(track) =>
            {
                return Err(ApiError(StatusCode::BAD_REQUEST, "invalid_remote_command"));
            }
            _ => {}
        }
        Ok(())
    }
}

pub(super) fn validate_name(name: &str) -> ApiResult<&str> {
    if name.chars().any(char::is_control) {
        return Err(ApiError(StatusCode::BAD_REQUEST, "invalid_receiver_name"));
    }
    let name = name.trim();
    if name.is_empty() || name.chars().count() > 80 {
        return Err(ApiError(StatusCode::BAD_REQUEST, "invalid_receiver_name"));
    }
    Ok(name)
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    fn command(value: serde_json::Value) -> RemoteCommand {
        serde_json::from_value(value).unwrap()
    }

    #[test]
    fn accepts_playback_commands() {
        let movie = Uuid::new_v4();
        for value in [
            json!({"type":"movie","movie_id":movie,"edition_id":null,"file_id":null,"expected_fingerprint":null,"resume":true,"start_position":null}),
            json!({"type":"series","series_id":movie,"start_episode_id":null,"order":"aired","order_id":null}),
            json!({"type":"series","series_id":null,"start_episode_id":null,"order":null,"order_id":null}),
            json!({"type":"series","series_id":movie,"start_episode_id":null,"order":null,"order_id":null,"shuffle":true}),
            json!({"type":"item","item_id":movie}),
            json!({"type":"music","items":[movie],"position":0}),
            json!({"type":"book","book_id":movie}),
            json!({"type":"stop"}),
            json!({"type":"pause"}),
            json!({"type":"seek","position":90.5}),
            json!({"type":"skip","seconds":-10.0}),
            json!({"type":"volume","level":40}),
            json!({"type":"audio","track":"1"}),
            json!({"type":"subtitles","track":null}),
        ] {
            assert!(command(value).validate().is_ok());
        }
    }

    #[test]
    fn rejects_inconsistent_commands() {
        let id = Uuid::new_v4();
        for value in [
            json!({"type":"movie","movie_id":id,"edition_id":null,"file_id":null,"expected_fingerprint":null,"resume":true,"start_position":30.0}),
            json!({"type":"movie","movie_id":id,"edition_id":null,"file_id":null,"expected_fingerprint":"abc","resume":true,"start_position":null}),
            json!({"type":"series","series_id":null,"start_episode_id":id,"order":null,"order_id":null}),
            json!({"type":"series","series_id":null,"start_episode_id":null,"order":null,"order_id":null,"shuffle":true}),
            json!({"type":"music","items":[],"position":0}),
            json!({"type":"music","items":[id],"position":1}),
            json!({"type":"seek","position":-1.0}),
            json!({"type":"skip","seconds":7200.0}),
            json!({"type":"volume","level":101}),
            json!({"type":"audio","track":""}),
        ] {
            assert!(command(value).validate().is_err());
        }
        assert!(serde_json::from_value::<RemoteCommand>(json!({"type":"eject"})).is_err());
    }

    fn playback(paused: bool) -> ReceiverPlayback {
        serde_json::from_value(json!({
            "item_id": Uuid::new_v4(),
            "title": "Severance",
            "subtitle": "Season 2, episode 5",
            "position": 100.0,
            "duration": 120.0,
            "paused": paused,
            "volume": 40,
            "has_next": true,
            "has_previous": false,
            "audio": [{"id":"1","label":"English","selected":true}],
            "subtitles": [],
            "source": {"type":"series","series_id":Uuid::new_v4(),"start_episode_id":null,"order":null,"order_id":null}
        }))
        .unwrap()
    }

    #[test]
    fn reported_positions_move_on_while_playing() {
        assert_eq!(playback(true).after(TimeDelta::seconds(9)).position, 100.);
        assert_eq!(playback(false).after(TimeDelta::seconds(9)).position, 109.);
        assert_eq!(playback(false).after(TimeDelta::seconds(60)).position, 120.);
    }

    #[test]
    fn reports_name_what_started_the_playback() {
        assert!(playback(false).validate().is_ok());
        let mut stopped = playback(false);
        stopped.source = RemoteCommand::Stop;
        assert!(stopped.validate().is_err());
        let mut untitled = playback(false);
        untitled.title = String::new();
        assert!(untitled.validate().is_err());
    }

    #[test]
    fn validates_receiver_names() {
        assert_eq!(validate_name("  Living room  ").unwrap(), "Living room");
        assert!(validate_name(" ").is_err());
        assert!(validate_name("TV\n").is_err());
        assert!(validate_name(&"x".repeat(81)).is_err());
    }
}
