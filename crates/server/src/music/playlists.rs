use crate::{
    AppState, auth,
    catalog::{ACCESS, ITEM_VALUE},
    error::{ApiError, ApiResult},
};
use axum::{
    Json,
    extract::{Path, Query, State},
    http::{HeaderMap, StatusCode},
};
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};
use sqlx::types::Json as SqlJson;
use std::collections::HashSet;
use utoipa::ToSchema;
use uuid::Uuid;
pub mod browse;
pub mod rules;
use rules::SmartPlaylistRules;

#[derive(Clone, Copy, Debug, Deserialize, Serialize, ToSchema, PartialEq)]
#[serde(rename_all = "snake_case")]
pub enum PlaylistKind {
    Manual,
    Smart,
}

#[derive(Deserialize, ToSchema)]
#[serde(tag = "kind", rename_all = "snake_case", deny_unknown_fields)]
pub enum PlaylistDefinition {
    Manual {
        #[schema(max_items = 10000)]
        items: Vec<Uuid>,
    },
    Smart {
        rules: SmartPlaylistRules,
    },
}

#[derive(Deserialize, ToSchema)]
#[schema(rename_all = "camelCase")]
#[serde(deny_unknown_fields)]
pub struct PlaylistInput {
    #[schema(max_length = 120)]
    name: String,
    definition: PlaylistDefinition,
}

#[derive(Deserialize, ToSchema)]
#[schema(rename_all = "camelCase")]
#[serde(deny_unknown_fields)]
pub struct PlaylistUpdate {
    revision: i64,
    #[schema(max_length = 120)]
    name: String,
    definition: PlaylistDefinition,
}

impl PlaylistInput {
    fn validate(&mut self) -> ApiResult<()> {
        self.name = self.name.trim().to_owned();
        if self.name.is_empty()
            || self.name.chars().count() > 120
            || self.name.chars().any(char::is_control)
        {
            return Err(ApiError(StatusCode::BAD_REQUEST, "invalid_playlist"));
        }
        match &mut self.definition {
            PlaylistDefinition::Manual { items } => {
                if items.len() > 10000 {
                    return Err(ApiError(StatusCode::BAD_REQUEST, "invalid_playlist"));
                }
                if items.iter().collect::<HashSet<_>>().len() != items.len() {
                    return Err(ApiError(
                        StatusCode::BAD_REQUEST,
                        "duplicate_playlist_track",
                    ));
                }
            }
            PlaylistDefinition::Smart { rules } => rules.validate()?,
        }
        Ok(())
    }

    fn rules(&self) -> Option<SqlJson<&SmartPlaylistRules>> {
        match &self.definition {
            PlaylistDefinition::Smart { rules } => Some(SqlJson(rules)),
            PlaylistDefinition::Manual { .. } => None,
        }
    }
}

#[utoipa::path(
    post,
    path = "/playlists",
    operation_id = "create_playlist",
    tag = "playlists",
    summary = "Create a playlist",
    description = "Creates a music playlist, optionally with tracks or smart rules.",
    request_body = PlaylistInput,
    responses((status = 201, description = "Created", body = crate::api::models::Id)),
    extensions(("x-pureportal" = json!({"mcp": "catalog", "area": "library", "synonyms": ["new playlist", "mix"]})))
)]
pub async fn create(
    State(state): State<AppState>,
    headers: HeaderMap,
    entitlements: pureportal_billing::Entitlements,
    Json(mut input): Json<PlaylistInput>,
) -> ApiResult<axum::response::Response> {
    let identity = auth::authenticate(&state, &headers).await?;
    input.validate()?;
    if input.rules().is_some() {
        entitlements.require(crate::billing::SMART_PLAYLISTS)?;
    }
    let id = Uuid::new_v4();
    let mut tx = state.db.begin().await?;
    if let PlaylistDefinition::Manual { items } = &input.definition {
        super::validate_tracks_in(&mut tx, &identity, items).await?;
    }
    sqlx::query("INSERT INTO playlists(id,profile_id,name,smart_rule) VALUES($1,$2,$3,$4)")
        .bind(id)
        .bind(identity.profile_id)
        .bind(&input.name)
        .bind(input.rules())
        .execute(&mut *tx)
        .await?;
    if let PlaylistDefinition::Manual { items } = &input.definition {
        save_items(&mut tx, id, items).await?;
    }
    tx.commit().await?;
    Ok(crate::api::created(
        format!("/api/v1/playlists/{id}"),
        crate::api::models::Id { id },
    ))
}

#[utoipa::path(
    get,
    path = "/playlists/{id}",
    operation_id = "get_playlist",
    tag = "playlists",
    summary = "Get a playlist",
    description = "Returns a playlist with its tracks.",
    params(("id" = Uuid, Path)),
    responses((status = 200, description = "OK", body = crate::api::models::Playlist)),
    extensions(("x-pureportal" = json!({"mcp": "catalog", "area": "library"})))
)]
pub async fn get(
    State(state): State<AppState>,
    headers: HeaderMap,
    entitlements: pureportal_billing::Entitlements,
    Path(id): Path<Uuid>,
) -> ApiResult<Json<crate::api::models::Playlist>> {
    let identity = auth::authenticate(&state, &headers).await?;
    let mut tx = state.db.begin().await?;
    let (name, revision, rules): (String, i64, Option<SqlJson<SmartPlaylistRules>>) = sqlx::query_as("SELECT name,revision,smart_rule FROM playlists WHERE id=$1 AND profile_id=$2 FOR SHARE")
        .bind(id).bind(identity.profile_id).fetch_optional(&mut *tx).await?
        .ok_or(ApiError(StatusCode::NOT_FOUND,"unavailable"))?;
    if rules.is_some() {
        entitlements.require(crate::billing::SMART_PLAYLISTS)?;
    }
    let (items, has_more) = if let Some(rules) = &rules {
        rules::evaluate(&mut tx, &identity, &rules.0).await?
    } else {
        let sql = format!(
            "SELECT {ITEM_VALUE} FROM playlist_items pi JOIN items i ON i.id=pi.item_id JOIN libraries l ON l.id=i.library_id LEFT JOIN progress p ON p.item_id=i.id AND p.profile_id=$2 WHERE {ACCESS} AND pi.playlist_id=$4 AND i.kind='music' AND NOT l.protected ORDER BY pi.position"
        );
        let items = sqlx::query_scalar::<_, Value>(sqlx::AssertSqlSafe(sql))
            .bind(identity.age_limit)
            .bind(identity.profile_id)
            .bind(identity.unlocked)
            .bind(id)
            .fetch_all(&mut *tx)
            .await?;
        (items, false)
    };
    let kind = if rules.is_some() {
        PlaylistKind::Smart
    } else {
        PlaylistKind::Manual
    };
    tx.commit().await?;
    crate::api::response(
        json!({"id":id,"name":name,"revision":revision,"kind":kind,"rules":rules.map(|value|value.0),"items":items,"has_more":has_more}),
    )
}

async fn save_items(
    connection: &mut sqlx::PgConnection,
    id: Uuid,
    items: &[Uuid],
) -> ApiResult<()> {
    sqlx::query("INSERT INTO playlist_items(playlist_id,item_id,position) SELECT $1,item,(ordinal-1)::integer FROM unnest($2::uuid[]) WITH ORDINALITY AS tracks(item,ordinal)")
        .bind(id).bind(items).execute(connection).await?;
    Ok(())
}

#[utoipa::path(
    patch,
    path = "/playlists/{id}",
    operation_id = "update_playlist",
    tag = "playlists",
    summary = "Change a playlist",
    description = "Renames a playlist or changes its tracks or rules. Send the `revision` from `get_playlist`; a changed playlist answers with a conflict.",
    params(("id" = Uuid, Path)),
    request_body = PlaylistUpdate,
    responses((status = 200, description = "OK", body = crate::api::models::Playlist)),
    extensions(("x-pureportal" = json!({"mcp": "catalog", "area": "library", "synonyms": ["add songs", "remove songs", "rename playlist"]})))
)]
pub async fn update(
    State(state): State<AppState>,
    headers: HeaderMap,
    entitlements: pureportal_billing::Entitlements,
    Path(id): Path<Uuid>,
    Json(update): Json<PlaylistUpdate>,
) -> ApiResult<Json<crate::api::models::Playlist>> {
    let identity = auth::authenticate(&state, &headers).await?;
    let mut input = PlaylistInput {
        name: update.name,
        definition: update.definition,
    };
    input.validate()?;
    if input.rules().is_some() {
        entitlements.require(crate::billing::SMART_PLAYLISTS)?;
    }
    let mut tx = state.db.begin().await?;
    let (revision, smart): (i64,bool) = sqlx::query_as("SELECT revision,smart_rule IS NOT NULL FROM playlists WHERE id=$1 AND profile_id=$2 FOR UPDATE")
        .bind(id).bind(identity.profile_id).fetch_optional(&mut *tx).await?
        .ok_or(ApiError(StatusCode::NOT_FOUND,"unavailable"))?;
    if update.revision != revision {
        return Err(ApiError(StatusCode::CONFLICT, "playlist_changed"));
    }
    if smart != input.rules().is_some() {
        return Err(ApiError(StatusCode::BAD_REQUEST, "playlist_kind_changed"));
    }
    if let PlaylistDefinition::Manual { items } = &input.definition {
        super::validate_tracks_in(&mut tx, &identity, items).await?;
    }
    sqlx::query("UPDATE playlists SET name=$1,smart_rule=$2,revision=revision+1 WHERE id=$3")
        .bind(&input.name)
        .bind(input.rules())
        .bind(id)
        .execute(&mut *tx)
        .await?;
    sqlx::query("DELETE FROM playlist_items WHERE playlist_id=$1")
        .bind(id)
        .execute(&mut *tx)
        .await?;
    if let PlaylistDefinition::Manual { items } = &input.definition {
        save_items(&mut tx, id, items).await?;
    }
    tx.commit().await?;
    get(State(state), headers, entitlements, Path(id)).await
}

#[derive(Deserialize, utoipa::IntoParams)]
#[into_params(rename_all = "camelCase", parameter_in=Query)]
pub struct PlaylistRevision {
    revision: i64,
}

#[utoipa::path(
    delete,
    path = "/playlists/{id}",
    operation_id = "delete_playlist",
    tag = "playlists",
    summary = "Delete a playlist",
    description = "Deletes a playlist. The tracks stay in the library.",
    params(("id" = Uuid, Path), PlaylistRevision),
    responses((status = 204, description = "No Content")),
    extensions(("x-pureportal" = json!({"mcp": "catalog", "area": "library", "confirm": true})))
)]
pub async fn delete(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(id): Path<Uuid>,
    Query(input): Query<PlaylistRevision>,
) -> ApiResult<StatusCode> {
    let identity = auth::authenticate(&state, &headers).await?;
    let mut tx = state.db.begin().await?;
    let revision: i64 = sqlx::query_scalar(
        "SELECT revision FROM playlists WHERE id=$1 AND profile_id=$2 FOR UPDATE",
    )
    .bind(id)
    .bind(identity.profile_id)
    .fetch_optional(&mut *tx)
    .await?
    .ok_or(ApiError(StatusCode::NOT_FOUND, "unavailable"))?;
    if input.revision != revision {
        return Err(ApiError(StatusCode::CONFLICT, "playlist_changed"));
    }
    sqlx::query("DELETE FROM playlists WHERE id=$1")
        .bind(id)
        .execute(&mut *tx)
        .await?;
    tx.commit().await?;
    Ok(StatusCode::NO_CONTENT)
}
