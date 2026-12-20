pub mod history;
pub mod models;

use crate::{
    AppState,
    auth::{self, Identity},
    error::{ApiError, ApiResult},
};
use axum::{
    Json,
    extract::{Path, Query, State},
    http::{HeaderMap, StatusCode},
};
use models::*;
use serde_json::Value;
use sqlx::{Postgres, Transaction};
use uuid::Uuid;

impl MusicEntityKind {
    fn relation(self) -> (&'static str, &'static str, String) {
        match self {
            Self::Artist => ("music_artists", "a", super::catalog::artist_filter()),
            Self::Release => ("music_releases", "r", super::catalog::release_filter()),
        }
    }

    fn history_column(self) -> &'static str {
        match self {
            Self::Artist => "artist_id",
            Self::Release => "release_id",
        }
    }
}

#[derive(sqlx::FromRow)]
struct Record {
    library_id: Uuid,
    revision: i64,
    source_fields: Value,
    overrides: Value,
}

impl Record {
    fn metadata(&self, kind: MusicEntityKind, id: Uuid) -> MusicEntityMetadata {
        let mut fields = self.source_fields.clone();
        fields
            .as_object_mut()
            .unwrap()
            .extend(self.overrides.as_object().unwrap().clone());
        MusicEntityMetadata {
            id,
            kind,
            revision: self.revision,
            source_fields: self.source_fields.clone(),
            overrides: self.overrides.clone(),
            fields,
        }
    }
}

async fn current(
    tx: &mut Transaction<'_, Postgres>,
    identity: &Identity,
    kind: MusicEntityKind,
    id: Uuid,
) -> ApiResult<(Identity, Record)> {
    let (table, alias, filter) = kind.relation();
    let library: Option<Uuid> = sqlx::query_scalar(sqlx::AssertSqlSafe(format!(
        "SELECT library_id FROM {table} WHERE id=$1"
    )))
    .bind(id)
    .fetch_optional(&mut **tx)
    .await?;
    let library = library.ok_or(ApiError(StatusCode::NOT_FOUND, "unavailable"))?;
    sqlx::query(
        "SELECT pg_advisory_xact_lock(hashtextextended(current_schema() || ':music:' || $1,0))",
    )
    .bind(library.to_string())
    .execute(&mut **tx)
    .await?;
    let identity = auth::session_identity(tx, identity.session_id, identity.profile_id).await?;
    identity.require_admin()?;
    let row = sqlx::query_as(sqlx::AssertSqlSafe(format!(
        "SELECT {alias}.library_id,{alias}.revision,{alias}.source_fields,{alias}.overrides FROM {table} {alias} JOIN libraries l ON l.id={alias}.library_id WHERE {filter} AND {alias}.id=$4 FOR UPDATE OF {alias} FOR SHARE OF l"
    )))
    .bind(identity.age_limit)
    .bind(identity.profile_id)
    .bind(identity.unlocked)
    .bind(id)
    .fetch_optional(&mut **tx)
    .await?
    .ok_or(ApiError(StatusCode::NOT_FOUND, "unavailable"))?;
    Ok((identity, row))
}

fn validate(kind: MusicEntityKind, overrides: &mut Value) -> ApiResult<()> {
    let invalid = || ApiError(StatusCode::BAD_REQUEST, "invalid_music_metadata");
    let fields = overrides.as_object_mut().ok_or_else(invalid)?;
    let allowed = match kind {
        MusicEntityKind::Artist => &["name"][..],
        MusicEntityKind::Release => &["title", "edition", "catalog_number", "label", "year"][..],
    };
    for (field, value) in fields {
        if !allowed.contains(&field.as_str()) {
            return Err(invalid());
        }
        if field == "year" {
            if !value.is_null()
                && !value
                    .as_i64()
                    .is_some_and(|year| (1..=9999).contains(&year))
            {
                return Err(invalid());
            }
        } else if value.is_null() {
            if matches!(field.as_str(), "name" | "title") {
                return Err(invalid());
            }
        } else {
            let text = value.as_str().ok_or_else(invalid)?.trim();
            if text.is_empty() || text.len() > 300 || text.chars().any(char::is_control) {
                return Err(invalid());
            }
            *value = Value::String(text.into());
        }
    }
    Ok(())
}

async fn save(
    tx: &mut Transaction<'_, Postgres>,
    identity: &Identity,
    kind: MusicEntityKind,
    id: Uuid,
    previous: Record,
    revision: i64,
    mut overrides: Value,
) -> ApiResult<MusicEntityMetadata> {
    if revision != previous.revision || revision < 0 {
        return Err(ApiError(StatusCode::CONFLICT, "music_metadata_changed"));
    }
    validate(kind, &mut overrides)?;
    if overrides == previous.overrides {
        return Ok(previous.metadata(kind, id));
    }
    let (table, _, _) = kind.relation();
    let next: Record = sqlx::query_as(sqlx::AssertSqlSafe(format!(
        "UPDATE {table} SET overrides=$2 WHERE id=$1 RETURNING library_id,revision,source_fields,overrides"
    )))
    .bind(id)
    .bind(&overrides)
    .fetch_one(&mut **tx)
    .await?;
    let column = kind.history_column();
    sqlx::query(sqlx::AssertSqlSafe(format!(
        "INSERT INTO music_entity_history(library_id,{column},actor_id,previous,next,source_fields,revision) VALUES($1,$2,$3,$4,$5,$6,$7)"
    )))
    .bind(previous.library_id)
    .bind(id)
    .bind(identity.account_id)
    .bind(previous.overrides)
    .bind(overrides)
    .bind(previous.source_fields)
    .bind(next.revision)
    .execute(&mut **tx)
    .await?;
    Ok(next.metadata(kind, id))
}

#[utoipa::path(
    get,
    path = "/music-entities/{id}/metadata",
    operation_id = "get_music_metadata",
    tag = "music",
    summary = "Get music metadata",
    description = "Returns the editable metadata of an artist, album or track and where each value came from.",
    params(("id" = Uuid, Path, description = "Artist, album or track ID"), crate::music::entities::EntityKindQuery),
    responses((status = 200, description = "OK", body = MusicEntityMetadata)),
    extensions(("x-pureportal" = json!({"mcp": "catalog", "area": "library"})))
)]
pub async fn inspect(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(id): Path<Uuid>,
    Query(EntityKindQuery { kind }): Query<EntityKindQuery>,
) -> ApiResult<Json<MusicEntityMetadata>> {
    let identity = auth::authenticate(&state, &headers).await?;
    identity.require_admin()?;
    let mut tx = state.db.begin().await?;
    let (_, row) = current(&mut tx, &identity, kind, id).await?;
    tx.commit().await?;
    Ok(Json(row.metadata(kind, id)))
}

#[utoipa::path(
    patch,
    path = "/music-entities/{id}/metadata",
    operation_id = "update_music_metadata",
    tag = "music",
    summary = "Edit music metadata",
    description = "Changes metadata of an artist, album or track, such as names, sort names or genres.",
    params(("id" = Uuid, Path, description = "Artist, album or track ID"), crate::music::entities::EntityKindQuery),
    request_body=MusicEntityEdit,
    responses((status = 200, description = "OK", body = MusicEntityMetadata)),
    extensions(("x-pureportal" = json!({"mcp": "catalog", "area": "library"})))
)]
pub async fn edit(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(id): Path<Uuid>,
    Query(EntityKindQuery { kind }): Query<EntityKindQuery>,
    Json(input): Json<MusicEntityEdit>,
) -> ApiResult<Json<MusicEntityMetadata>> {
    let identity = auth::authenticate(&state, &headers).await?;
    identity.require_admin()?;
    let mut tx = state.db.begin().await?;
    let (identity, previous) = current(&mut tx, &identity, kind, id).await?;
    let next = save(
        &mut tx,
        &identity,
        kind,
        id,
        previous,
        input.revision,
        input.overrides,
    )
    .await?;
    tx.commit().await?;
    Ok(Json(next))
}
