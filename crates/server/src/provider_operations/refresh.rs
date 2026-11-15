use crate::{
    auth::Identity,
    error::{ApiError, ApiResult},
    metadata::{apply_sources, providers::Patch},
};
use axum::http::StatusCode;
use serde_json::{Value, json};
use sqlx::PgConnection;
use uuid::Uuid;

pub(super) async fn authorize(
    connection: &mut PgConnection,
    identity: &Identity,
    item: Uuid,
) -> ApiResult<String> {
    identity.require_admin()?;
    let row: Option<(String, bool)> = sqlx::query_as(
        "SELECT i.kind,l.protected FROM items i JOIN libraries l ON l.id=i.library_id WHERE i.id=$1 FOR UPDATE OF i FOR SHARE OF l",
    )
    .bind(item)
    .fetch_optional(connection)
    .await?;
    match row {
        Some((kind, protected)) if !protected || identity.unlocked => Ok(kind),
        _ => Err(ApiError(StatusCode::NOT_FOUND, "unavailable")),
    }
}

pub(super) async fn fingerprint(
    connection: &mut PgConnection,
    item: Uuid,
) -> Result<Option<String>, sqlx::Error> {
    sqlx::query_scalar(
        "SELECT fingerprint FROM metadata_sources WHERE item_id=$1 AND source='provider'",
    )
    .bind(item)
    .fetch_optional(connection)
    .await
}

pub(super) async fn apply(
    transaction: &mut sqlx::Transaction<'_, sqlx::Postgres>,
    identity: &Identity,
    item: Uuid,
    expected: Option<&str>,
    patch: Patch,
) -> ApiResult<()> {
    let kind = authorize(transaction, identity, item).await?;
    if !patch.reference.matches_item(&patch.provider, &kind) {
        return Err(ApiError(
            StatusCode::BAD_REQUEST,
            "provider_entity_mismatch",
        ));
    }
    if fingerprint(transaction, item).await?.as_deref() != expected {
        return Err(ApiError(StatusCode::CONFLICT, "metadata_changed"));
    }
    let payload = json!({"fields":patch.fields,"external_ids":patch.external_ids,"provenance":{"provider":patch.provider,"entity":patch.reference.entity,"id":patch.reference.id,"locale":patch.reference.locale,"fetched_at":patch.fetched_at,"confidence":1.0,"attribution":patch.attribution}});
    let mut sources = vec![("provider", Some(payload.clone()))];
    let user: Option<Value> = sqlx::query_scalar(
        "SELECT payload FROM metadata_sources WHERE item_id=$1 AND source='user'",
    )
    .bind(item)
    .fetch_optional(&mut **transaction)
    .await?;
    if let Some(mut user) = user.filter(|value| value["replace_external_ids"] == true) {
        for (namespace, value) in payload["external_ids"].as_object().unwrap() {
            user["external_ids"][namespace] = value.clone();
        }
        sources.push(("user", Some(user)));
    }
    apply_sources(transaction, item, sources)
        .await
        .map_err(|_| ApiError(StatusCode::INTERNAL_SERVER_ERROR, "metadata_update_failed"))
}
