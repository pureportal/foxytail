use crate::{
    error::{ApiError, ApiResult},
    television::catalog::EpisodeOrder,
};
use axum::http::StatusCode;
use serde::{Deserialize, Serialize};
use utoipa::ToSchema;
use uuid::Uuid;

const MUSIC_QUEUE_LIMIT: usize = 10000;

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
}

impl RemoteCommand {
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
        ] {
            assert!(command(value).validate().is_err());
        }
        assert!(serde_json::from_value::<RemoteCommand>(json!({"type":"eject"})).is_err());
    }

    #[test]
    fn validates_receiver_names() {
        assert_eq!(validate_name("  Living room  ").unwrap(), "Living room");
        assert!(validate_name(" ").is_err());
        assert!(validate_name("TV\n").is_err());
        assert!(validate_name(&"x".repeat(81)).is_err());
    }
}
