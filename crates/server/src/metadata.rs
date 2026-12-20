pub(crate) mod adapters;
pub(crate) mod artwork;
pub mod details;
pub mod discover;
pub(crate) mod filename;
pub mod local;
pub(crate) mod matching;
pub mod policy;
pub mod provider;
pub mod providers;
pub mod ratings;
pub mod search;
pub mod transport;

use crate::{
    AppState, auth, catalog,
    error::{ApiError, ApiResult},
    security,
};
use axum::{
    Json,
    extract::{Path, Query, State},
    http::{HeaderMap, StatusCode},
};
use pureportal_api::cursor::Page;
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};
use sqlx::{Postgres, Transaction};
use uuid::Uuid;

#[derive(Clone, Serialize, Deserialize, sqlx::FromRow, utoipa::ToSchema)]
#[schema(rename_all = "camelCase")]
pub struct MetadataRecord {
    pub title: String,
    #[schema(value_type = std::collections::BTreeMap<String, Value>)]
    pub metadata: Value,
    #[schema(value_type = std::collections::BTreeMap<String, Value>)]
    pub external_ids: Value,
    pub locked_fields: Vec<String>,
    #[schema(value_type = std::collections::BTreeMap<String, Value>)]
    pub provenance: Value,
}

#[derive(Deserialize, utoipa::ToSchema)]
#[schema(rename_all = "camelCase")]
#[serde(deny_unknown_fields)]
pub struct HistoryChoice {
    pub history_id: i64,
}

#[derive(Serialize, Deserialize, utoipa::ToSchema)]
#[schema(rename_all = "camelCase")]
pub struct MetadataHistory {
    pub id: i64,
    pub previous: MetadataRecord,
    pub changed_at: chrono::DateTime<chrono::Utc>,
}

async fn record(
    tx: &mut Transaction<'_, Postgres>,
    id: Uuid,
) -> Result<MetadataRecord, sqlx::Error> {
    sqlx::query_as("SELECT title,metadata,external_ids,locked_fields,metadata_provenance AS provenance FROM items WHERE id=$1 FOR UPDATE").bind(id).fetch_one(&mut **tx).await
}

fn merge(
    previous: &MetadataRecord,
    sources: &[(String, Value)],
    policy: &policy::Policy,
) -> MetadataRecord {
    let mut next = MetadataRecord {
        title: previous.title.clone(),
        metadata: json!({}),
        external_ids: json!({}),
        locked_fields: previous.locked_fields.clone(),
        provenance: json!({}),
    };
    let mut winners = std::collections::BTreeMap::new();
    let mut ordered = sources.iter().collect::<Vec<_>>();
    ordered.sort_by_key(|(source, _)| {
        policy
            .order
            .iter()
            .position(|s| s.name() == source)
            .unwrap_or(0)
    });
    for (source, payload) in ordered {
        if let Some(fields) = payload["fields"].as_object() {
            for (field, value) in fields {
                if value.is_null() && source == "user" && field != "title" {
                    next.metadata.as_object_mut().unwrap().remove(field);
                    next.provenance[field] = json!({"source":"user"});
                    winners.insert(field.clone(), policy.priority(field, source));
                    continue;
                }
                if value.is_null() || value.as_str().is_some_and(str::is_empty) {
                    continue;
                }
                let priority = policy.priority(field, source);
                if winners
                    .get(field)
                    .is_some_and(|previous| *previous > priority)
                {
                    continue;
                }
                winners.insert(field.clone(), priority);
                if field == "title" {
                    if let Some(title) = value.as_str() {
                        next.title = title.into();
                    }
                } else {
                    next.metadata[field] = value.clone();
                }
                let mut provenance = payload["provenance"]
                    .as_object()
                    .cloned()
                    .unwrap_or_default();
                provenance.insert("source".into(), json!(source));
                next.provenance[field] = json!(provenance);
            }
        }
        if let Some(ids) = payload["external_ids"].as_object() {
            if payload["replace_external_ids"] == true {
                next.external_ids = json!(ids);
                continue;
            }
            for (namespace, id) in ids {
                next.external_ids[namespace] = id.clone();
            }
        }
    }
    for field in &previous.locked_fields {
        if field == "title" {
            next.title = previous.title.clone();
        } else if let Some(value) = previous.metadata.get(field) {
            next.metadata[field] = value.clone();
        } else {
            next.metadata.as_object_mut().unwrap().remove(field);
        }
        if let Some(value) = previous.provenance.get(field) {
            next.provenance[field] = value.clone();
        } else {
            next.provenance[field] = json!({"source":"user"});
        }
    }
    next
}

async fn save(
    tx: &mut Transaction<'_, Postgres>,
    id: Uuid,
    previous: &MetadataRecord,
    next: &MetadataRecord,
) -> anyhow::Result<()> {
    if json!(previous) == json!(next) {
        return Ok(());
    }
    sqlx::query("INSERT INTO metadata_history(item_id,previous) VALUES($1,$2)")
        .bind(id)
        .bind(json!(previous))
        .execute(&mut **tx)
        .await?;
    let (kind,library):(String,Uuid)=sqlx::query_as("UPDATE items SET title=$2,sort_title=lower($2),metadata=$3,external_ids=$4,locked_fields=$5,metadata_provenance=$6,updated_at=now() WHERE id=$1 RETURNING kind,library_id")
        .bind(id).bind(&next.title).bind(&next.metadata).bind(&next.external_ids).bind(&next.locked_fields).bind(&next.provenance).fetch_one(&mut **tx).await?;
    if kind == "music" {
        crate::music::index::sync(tx, id).await?;
    }
    if matches!(kind.as_str(), "series" | "anime") {
        crate::television::index::sync(tx, id).await?;
    }
    if kind == "movie" {
        crate::movies::index::sync(tx, id).await?;
    }
    if crate::books::is_book_kind(&kind) {
        crate::books::index::sync(tx, id).await?;
    }
    if matches!(kind.as_str(), "movie" | "series" | "anime") {
        crate::jobs::enqueue_in(
            tx,
            "title_details",
            json!({"library_id":library}),
            format!("title-details:{library}"),
        )
        .await?;
    }
    crate::jobs::enqueue_in(
        tx,
        "request_coverage",
        json!({"library_id":library}),
        format!("request-coverage:{library}"),
    )
    .await?;
    Ok(())
}

pub async fn apply_sources(
    tx: &mut Transaction<'_, Postgres>,
    id: Uuid,
    sources: Vec<(&str, Option<Value>)>,
) -> anyhow::Result<()> {
    let previous = record(tx, id).await?;
    let mut changed = false;
    for (source, payload) in sources {
        let affected = if let Some(payload) = payload {
            let fingerprint = security::digest(&payload.to_string());
            sqlx::query("INSERT INTO metadata_sources(item_id,source,payload,fingerprint) VALUES($1,$2,$3,$4) ON CONFLICT(item_id,source) DO UPDATE SET payload=$3,fingerprint=$4,updated_at=now() WHERE metadata_sources.fingerprint<>$4")
                .bind(id).bind(source).bind(payload).bind(fingerprint).execute(&mut **tx).await?.rows_affected()
        } else {
            sqlx::query("DELETE FROM metadata_sources WHERE item_id=$1 AND source=$2")
                .bind(id)
                .bind(source)
                .execute(&mut **tx)
                .await?
                .rows_affected()
        };
        changed |= affected > 0;
    }
    if changed {
        let sources: Vec<(String, Value)> = sqlx::query_as(
            "SELECT source,payload FROM metadata_sources WHERE item_id=$1 ORDER BY source",
        )
        .bind(id)
        .fetch_all(&mut **tx)
        .await?;
        let policy = policy::load(tx, id).await?;
        save(tx, id, &previous, &merge(&previous, &sources, &policy)).await?;
    }
    Ok(())
}

pub async fn remerge_library(state: &AppState, library: Uuid) -> anyhow::Result<()> {
    let mut cursor = Uuid::nil();
    loop {
        let items: Vec<Uuid> = sqlx::query_scalar(
            "SELECT id FROM items WHERE library_id=$1 AND id>$2 ORDER BY id LIMIT 100",
        )
        .bind(library)
        .bind(cursor)
        .fetch_all(&state.db)
        .await?;
        if items.is_empty() {
            return Ok(());
        }
        for id in items {
            let mut tx = state.db.begin().await?;
            let previous = record(&mut tx, id).await?;
            let sources: Vec<(String, Value)> = sqlx::query_as(
                "SELECT source,payload FROM metadata_sources WHERE item_id=$1 ORDER BY source",
            )
            .bind(id)
            .fetch_all(&mut *tx)
            .await?;
            let policy = policy::load(&mut tx, id).await?;
            save(&mut tx, id, &previous, &merge(&previous, &sources, &policy)).await?;
            tx.commit().await?;
            cursor = id;
        }
    }
}

pub async fn edit(
    tx: &mut Transaction<'_, Postgres>,
    id: Uuid,
    title: String,
    metadata: Value,
    external_ids: Option<Value>,
    locked_fields: Vec<String>,
) -> anyhow::Result<()> {
    let previous = record(tx, id).await?;
    let replace_external_ids = external_ids.is_some();
    let identity_override = external_ids.clone().unwrap_or(json!({}));
    let external_ids = external_ids.unwrap_or_else(|| previous.external_ids.clone());
    let mut fields = metadata.as_object().cloned().unwrap();
    let user: Option<Value> = sqlx::query_scalar(
        "SELECT payload FROM metadata_sources WHERE item_id=$1 AND source='user'",
    )
    .bind(id)
    .fetch_optional(&mut **tx)
    .await?;
    if let Some(cleared) = user
        .as_ref()
        .and_then(|payload| payload["fields"].as_object())
    {
        for (field, value) in cleared {
            if value.is_null() && !fields.contains_key(field) {
                fields.insert(field.clone(), Value::Null);
            }
        }
    }
    for field in previous.metadata.as_object().unwrap().keys() {
        if !fields.contains_key(field) {
            fields.insert(field.clone(), Value::Null);
        }
    }
    fields.insert("title".into(), json!(title));
    let mut payload = json!({"fields":fields,"external_ids":identity_override,"replace_external_ids":replace_external_ids});
    if let Some(user) = user {
        for field in ["catalog", "provenance"] {
            if let Some(value) = user.get(field) {
                payload[field] = value.clone();
            }
        }
    }
    sqlx::query("INSERT INTO metadata_sources(item_id,source,payload,fingerprint) VALUES($1,'user',$2,$3) ON CONFLICT(item_id,source) DO UPDATE SET payload=$2,fingerprint=$3,updated_at=now()")
        .bind(id).bind(&payload).bind(security::digest(&payload.to_string())).execute(&mut **tx).await?;
    let provenance = fields
        .keys()
        .map(|field| (field.clone(), json!({"source":"user"})))
        .collect::<serde_json::Map<_, _>>();
    let next = MetadataRecord {
        title,
        metadata,
        external_ids,
        locked_fields,
        provenance: Value::Object(provenance),
    };
    save(tx, id, &previous, &next).await
}

#[utoipa::path(
    delete,
    path = "/items/{id}/metadata-overrides/{field}",
    operation_id = "delete_metadata_override",
    tag = "metadata",
    summary = "Reset an edited metadata field",
    description = "Drops a manual edit of a metadata field so the provider's value applies again.",
    params(("id" = Uuid, Path, description = "Item ID"), ("field" = String, Path, max_length = 64, description = "Field name")),
    responses((status = 204, description = "No Content")),
    extensions(("x-pureportal" = json!({"mcp": "catalog", "area": "library"})))
)]
pub async fn reset_override(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path((id, field)): Path<(Uuid, String)>,
) -> ApiResult<StatusCode> {
    let identity = auth::authenticate(&state, &headers).await?;
    identity.require_admin()?;
    catalog::authorize_item(&state, &identity, id).await?;
    if field.is_empty()
        || field.len() > 64
        || !field
            .bytes()
            .all(|b| b.is_ascii_alphanumeric() || b == b'_')
    {
        return Err(ApiError(StatusCode::BAD_REQUEST, "invalid_metadata_field"));
    }
    let mut tx = state.db.begin().await?;
    let previous = record(&mut tx, id).await?;
    let payload: Option<Value> = sqlx::query_scalar(
        "SELECT payload FROM metadata_sources WHERE item_id=$1 AND source='user'",
    )
    .bind(id)
    .fetch_optional(&mut *tx)
    .await?;
    if let Some(mut payload) = payload {
        payload["fields"]
            .as_object_mut()
            .ok_or(ApiError(
                StatusCode::INTERNAL_SERVER_ERROR,
                "invalid_metadata_source",
            ))?
            .remove(&field);
        sqlx::query("UPDATE metadata_sources SET payload=$2,fingerprint=$3,updated_at=now() WHERE item_id=$1 AND source='user'").bind(id).bind(&payload).bind(security::digest(&payload.to_string())).execute(&mut *tx).await?;
    }
    let mut unlocked = previous.clone();
    unlocked.locked_fields.retain(|locked| locked != &field);
    let sources: Vec<(String, Value)> = sqlx::query_as(
        "SELECT source,payload FROM metadata_sources WHERE item_id=$1 ORDER BY source",
    )
    .bind(id)
    .fetch_all(&mut *tx)
    .await?;
    let policy = policy::load(&mut tx, id)
        .await
        .map_err(|_| ApiError(StatusCode::INTERNAL_SERVER_ERROR, "invalid_metadata_policy"))?;
    save(&mut tx, id, &previous, &merge(&unlocked, &sources, &policy))
        .await
        .map_err(|_| ApiError(StatusCode::INTERNAL_SERVER_ERROR, "metadata_update_failed"))?;
    tx.commit().await?;
    Ok(StatusCode::NO_CONTENT)
}

#[utoipa::path(
    get,
    path = "/items/{id}/metadata",
    operation_id = "get_item_metadata",
    tag = "metadata",
    summary = "Get a title's metadata sources",
    description = "Returns every metadata field of a library item with its value, where it came from and whether it was edited.",
    params(("id" = Uuid, Path)),
    responses((status = 200, description = "OK", body = MetadataRecord)),
    extensions(("x-pureportal" = json!({"mcp": "catalog", "area": "library"})))
)]
pub async fn inspect(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(id): Path<Uuid>,
) -> ApiResult<Json<MetadataRecord>> {
    let identity = auth::authenticate(&state, &headers).await?;
    identity.require_admin()?;
    catalog::authorize_item(&state, &identity, id).await?;
    let mut tx = state.db.begin().await?;
    let metadata = record(&mut tx, id).await?;
    tx.commit().await?;
    Ok(Json(metadata))
}

#[utoipa::path(
    get,
    path = "/items/{id}/metadata-history",
    operation_id = "list_metadata_history",
    tag = "metadata",
    summary = "List metadata changes of a title",
    description = "Lists earlier metadata of a library item that can be restored.",
    params(("id" = Uuid, Path, description = "Item ID"), crate::api::Pagination),
    responses((status = 200, description = "OK", body = Page<MetadataHistory>)),
    extensions(("x-pureportal" = json!({"mcp": "catalog", "area": "library"})))
)]
pub async fn history(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(id): Path<Uuid>,
    Query(page): Query<crate::api::Pagination>,
) -> ApiResult<Json<Page<MetadataHistory>>> {
    let identity = auth::authenticate(&state, &headers).await?;
    identity.require_admin()?;
    catalog::authorize_item(&state, &identity, id).await?;
    let rows: Vec<Value> = sqlx::query_scalar("SELECT jsonb_build_object('id',id,'previous',previous,'changed_at',changed_at) FROM metadata_history WHERE item_id=$1 ORDER BY id DESC LIMIT 100")
        .bind(id).fetch_all(&state.db).await?;
    let Json(items) = crate::api::response(json!(rows))?;
    Ok(Json(page.apply(items, |entry: &MetadataHistory| entry.id)?))
}

#[utoipa::path(
    post,
    path = "/items/{id}/restore-metadata",
    operation_id = "restore_metadata",
    tag = "metadata",
    summary = "Restore earlier metadata of a title",
    description = "Puts back metadata of a library item from `list_metadata_history`.",
    params(("id" = Uuid, Path, description = "Item ID")),
    request_body = crate::metadata::HistoryChoice,
    responses((status = 200, description = "OK", body = MetadataRecord)),
    extensions(("x-pureportal" = json!({"mcp": "catalog", "area": "library"})))
)]
pub async fn restore(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(id): Path<Uuid>,
    Json(HistoryChoice { history_id }): Json<HistoryChoice>,
) -> ApiResult<Json<MetadataRecord>> {
    let identity = auth::authenticate(&state, &headers).await?;
    identity.require_admin()?;
    catalog::authorize_item(&state, &identity, id).await?;
    let mut tx = state.db.begin().await?;
    let snapshot: Option<Value> =
        sqlx::query_scalar("SELECT previous FROM metadata_history WHERE item_id=$1 AND id=$2")
            .bind(id)
            .bind(history_id)
            .fetch_optional(&mut *tx)
            .await?;
    let snapshot: MetadataRecord =
        serde_json::from_value(snapshot.ok_or(ApiError(StatusCode::NOT_FOUND, "unavailable"))?)
            .map_err(|_| {
                ApiError(
                    StatusCode::INTERNAL_SERVER_ERROR,
                    "invalid_metadata_history",
                )
            })?;
    edit(
        &mut tx,
        id,
        snapshot.title,
        snapshot.metadata,
        Some(snapshot.external_ids),
        snapshot.locked_fields,
    )
    .await
    .map_err(|_| ApiError(StatusCode::INTERNAL_SERVER_ERROR, "metadata_update_failed"))?;
    let metadata = record(&mut tx, id).await?;
    tx.commit().await?;
    Ok(Json(metadata))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn local_precedence_and_locks_preserve_user_choices() {
        let previous = MetadataRecord {
            title: "Locked title".into(),
            metadata: json!({"artist":"Manual artist"}),
            external_ids: json!({}),
            locked_fields: vec!["title".into(), "artist".into()],
            provenance: json!({}),
        };
        let next = merge(
            &previous,
            &[
                ("file".into(), json!({"fields":{"title":"Filename"}})),
                (
                    "tags".into(),
                    json!({"fields":{"title":"Embedded","album":"Embedded album","artist":"Tag artist"}}),
                ),
                (
                    "nfo".into(),
                    json!({"fields":{"title":"NFO","album":"NFO album"},"external_ids":{"tmdb":{"entity":"movie","id":"42"}}}),
                ),
            ],
            &policy::Policy::default(),
        );
        assert_eq!(next.title, "Locked title");
        assert_eq!(next.metadata["artist"], "Manual artist");
        assert_eq!(next.metadata["album"], "NFO album");
        assert_eq!(next.provenance["album"]["source"], "nfo");
        assert_eq!(next.external_ids["tmdb"]["id"], "42");
        let cleared = merge(
            &previous,
            &[
                (
                    "nfo".into(),
                    json!({"external_ids":{"tmdb":{"entity":"movie","id":"42"}}}),
                ),
                (
                    "user".into(),
                    json!({"external_ids":{},"replace_external_ids":true}),
                ),
            ],
            &policy::Policy::default(),
        );
        assert_eq!(cleared.external_ids, json!({}));
    }
}
