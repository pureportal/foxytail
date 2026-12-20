use crate::{
    auth::Identity,
    catalog::{AGE_ALLOWED, ITEM_VALUE},
    error::{ApiError, ApiResult},
    music::models::MusicRole,
};
use axum::http::StatusCode;
use serde::{Deserialize, Serialize};
use serde_json::Value;
use sqlx::{Arguments, PgConnection, Postgres, QueryBuilder, postgres::PgArguments};
use utoipa::ToSchema;
use uuid::Uuid;

#[derive(Deserialize, Serialize, ToSchema)]
#[serde(rename_all = "snake_case")]
pub enum PlaylistMatch {
    All,
    Any,
}

#[derive(Deserialize, Serialize, ToSchema)]
#[schema(rename_all = "camelCase")]
#[serde(deny_unknown_fields)]
pub struct SmartPlaylistRules {
    pub mode: PlaylistMatch,
    #[schema(max_items = 16)]
    pub conditions: Vec<PlaylistCondition>,
}

#[derive(Deserialize, Serialize, ToSchema)]
#[serde(tag = "field", rename_all = "snake_case", deny_unknown_fields)]
pub enum PlaylistCondition {
    Library {
        id: Uuid,
    },
    Title {
        #[schema(max_length = 200)]
        contains: String,
    },
    Artist {
        #[schema(max_length = 200)]
        contains: String,
        role: Option<MusicRole>,
    },
    Album {
        #[schema(max_length = 200)]
        contains: String,
    },
    Year {
        from: Option<i32>,
        to: Option<i32>,
    },
    Favorite,
}

impl SmartPlaylistRules {
    pub fn validate(&mut self) -> ApiResult<()> {
        if !(1..=16).contains(&self.conditions.len()) {
            return Err(ApiError(StatusCode::BAD_REQUEST, "invalid_playlist_rules"));
        }
        for condition in &mut self.conditions {
            let valid = match condition {
                PlaylistCondition::Title { contains }
                | PlaylistCondition::Artist { contains, .. }
                | PlaylistCondition::Album { contains } => {
                    *contains = contains.trim().to_owned();
                    !contains.is_empty()
                        && contains.chars().count() <= 200
                        && !contains.chars().any(char::is_control)
                }
                PlaylistCondition::Year { from, to } => {
                    (from.is_some() || to.is_some())
                        && from
                            .iter()
                            .chain(to.iter())
                            .all(|year| (1..=9999).contains(year))
                        && !matches!((*from, *to), (Some(start), Some(end)) if start > end)
                }
                PlaylistCondition::Library { id } => !id.is_nil(),
                PlaylistCondition::Favorite => true,
            };
            if !valid {
                return Err(ApiError(StatusCode::BAD_REQUEST, "invalid_playlist_rules"));
            }
        }
        Ok(())
    }
}

fn contains(query: &mut QueryBuilder<Postgres>, column: &'static str, value: &str) {
    let escaped = value
        .replace('\\', "\\\\")
        .replace('%', "\\%")
        .replace('_', "\\_");
    query
        .push(column)
        .push(" ILIKE ")
        .push_bind(format!("%{escaped}%"));
    query.push(" ESCAPE E'\\\\'");
}

fn condition(query: &mut QueryBuilder<Postgres>, condition: &PlaylistCondition) {
    match condition {
        PlaylistCondition::Library { id } => {
            query.push("i.library_id=").push_bind(*id);
        }
        PlaylistCondition::Title { contains: value } => contains(query, "i.title", value),
        PlaylistCondition::Artist {
            contains: value,
            role,
        } => {
            query.push("EXISTS(SELECT 1 FROM music_credits c JOIN music_artists a ON a.id=c.artist_id AND a.library_id=c.library_id WHERE c.item_id=i.id AND (");
            contains(query, "c.credited_name", value);
            query.push(" OR ");
            contains(query, "a.name", value);
            query.push(")");
            if let Some(role) = role {
                let value = match role {
                    MusicRole::Artist => "artist",
                    MusicRole::AlbumArtist => "album_artist",
                    MusicRole::Composer => "composer",
                    MusicRole::Performer => "performer",
                    MusicRole::Conductor => "conductor",
                    MusicRole::Producer => "producer",
                };
                query.push(" AND c.role=").push_bind(value);
            }
            query.push(")");
        }
        PlaylistCondition::Album { contains: value } => {
            query.push("EXISTS(SELECT 1 FROM music_tracks t JOIN music_releases r ON r.id=t.release_id AND r.library_id=t.library_id WHERE t.item_id=i.id AND ");
            contains(query, "r.title", value);
            query.push(")");
        }
        PlaylistCondition::Year { from, to } => {
            query.push("EXISTS(SELECT 1 FROM music_tracks t JOIN music_releases r ON r.id=t.release_id AND r.library_id=t.library_id WHERE t.item_id=i.id");
            if let Some(year) = from {
                query.push(" AND r.year>=").push_bind(*year);
            }
            if let Some(year) = to {
                query.push(" AND r.year<=").push_bind(*year);
            }
            query.push(")");
        }
        PlaylistCondition::Favorite => {
            query
                .push("EXISTS(SELECT 1 FROM favorites f WHERE f.item_id=i.id AND f.profile_id=$2)");
        }
    }
}

pub async fn evaluate(
    connection: &mut PgConnection,
    identity: &Identity,
    rules: &SmartPlaylistRules,
) -> ApiResult<(Vec<Value>, bool)> {
    let mut arguments = PgArguments::default();
    arguments
        .add(identity.age_limit)
        .and_then(|_| arguments.add(identity.profile_id))
        .map_err(|_| ApiError(StatusCode::INTERNAL_SERVER_ERROR, "invalid_query"))?;
    let mut query = QueryBuilder::<Postgres>::with_arguments(
        format!(
            "SELECT {ITEM_VALUE} FROM items i JOIN libraries l ON l.id=i.library_id LEFT JOIN progress p ON p.item_id=i.id AND p.profile_id=$2 WHERE l.available AND NOT l.protected AND i.kind='music' AND {AGE_ALLOWED} AND EXISTS(SELECT 1 FROM media_files f WHERE f.item_id=i.id AND f.available) AND ("
        ),
        arguments,
    );
    for (index, predicate) in rules.conditions.iter().enumerate() {
        if index > 0 {
            query.push(match rules.mode {
                PlaylistMatch::All => " AND ",
                PlaylistMatch::Any => " OR ",
            });
        }
        query.push("(");
        condition(&mut query, predicate);
        query.push(")");
    }
    query.push(") ORDER BY lower(i.title),i.id LIMIT 10001");
    let mut items = query
        .build_query_scalar::<Value>()
        .fetch_all(connection)
        .await?;
    let has_more = items.len() > 10000;
    items.truncate(10000);
    Ok((items, has_more))
}
