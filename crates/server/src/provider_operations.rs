pub mod models;
mod refresh;
mod resolve;
mod worker;

pub(crate) use worker::run;

use crate::{
    AppState,
    auth::{self, Identity},
    error::{ApiError, ApiResult},
    integrations::Integration,
    jobs,
    metadata::providers::Reference,
};
use axum::{
    Json,
    extract::{Path, State},
    http::{HeaderMap, StatusCode},
};
use models::ProviderOperation;
use serde_json::{Value, json};
use uuid::Uuid;

pub(crate) enum Target {
    Item(Uuid),
    Request(Uuid),
    Artwork(crate::artwork::models::Target),
}

pub(crate) async fn fail_exhausted(connection: &mut sqlx::PgConnection) -> Result<(), sqlx::Error> {
    sqlx::query("UPDATE provider_operations o SET state='failed',result=NULL,error_code='provider_operation_failed' FROM jobs j WHERE o.state IN ('queued','running') AND j.idempotency_key='provider_operation:'||o.id::text AND j.state='failed'")
        .execute(connection).await?;
    Ok(())
}

pub(crate) async fn enqueue(
    state: &AppState,
    identity: &Identity,
    integration: &Integration,
    operation: &str,
    payload: Value,
    target: Option<Target>,
) -> ApiResult<Uuid> {
    purge_expired(&state.db).await?;
    let mut tx = state.db.begin().await?;
    let id = enqueue_in(&mut tx, identity, integration, operation, payload, target).await?;
    tx.commit().await?;
    Ok(id)
}

pub(crate) async fn enqueue_in(
    connection: &mut sqlx::PgConnection,
    identity: &Identity,
    integration: &Integration,
    operation: &str,
    payload: Value,
    target: Option<Target>,
) -> ApiResult<Uuid> {
    let id = Uuid::new_v4();
    let (item, request, artwork) = match target {
        Some(Target::Item(id)) => (Some(id), None, None),
        Some(Target::Request(id)) => (None, Some(id), None),
        Some(Target::Artwork(target)) => (None, None, Some(target)),
        None => (None, None, None),
    };
    let source = if let Some(item) = item {
        let kind = refresh::authorize(connection, identity, item).await?;
        let reference: Reference = serde_json::from_value(payload.clone())
            .map_err(|_| ApiError(StatusCode::BAD_REQUEST, "invalid_provider_reference"))?;
        if !reference.matches_item(&integration.kind, &kind) {
            return Err(ApiError(
                StatusCode::BAD_REQUEST,
                "provider_entity_mismatch",
            ));
        }
        refresh::fingerprint(connection, item).await?
    } else if let Some(request) = request {
        let snapshot =
            crate::integrations::indexer::search::snapshot::read(connection, request).await?;
        snapshot.authorize(identity)?;
        Some(snapshot.fingerprint())
    } else if let Some(target) = artwork {
        let reference = serde_json::from_value(payload.clone())
            .map_err(|_| ApiError(StatusCode::BAD_REQUEST, "invalid_provider_reference"))?;
        crate::artwork::selection::authorize_remote(
            connection,
            identity,
            target,
            &integration.kind,
            &reference,
        )
        .await?;
        Some(crate::artwork::selection::generation(connection, target).await?)
    } else {
        None
    };
    sqlx::query("INSERT INTO provider_operations(id,profile_id,session_id,integration_id,operation,payload,item_id,source_fingerprint,configuration_signature,request_id,artwork_kind,artwork_id) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12)")
        .bind(id).bind(identity.profile_id).bind(identity.session_id).bind(integration.id)
        .bind(operation).bind(payload).bind(item).bind(source).bind(integration.configuration_signature()).bind(request)
        .bind(artwork.map(|target|target.kind.value())).bind(artwork.map(|target|target.id))
        .execute(&mut *connection).await?;
    jobs::enqueue_in(
        connection,
        "provider_operation",
        json!({"operation_id":id,"workload":if operation=="artwork" {"artwork"} else {"provider"}}),
        format!("provider_operation:{id}"),
    )
    .await?;
    Ok(id)
}

pub(crate) async fn purge_expired<'e>(
    executor: impl sqlx::PgExecutor<'e>,
) -> Result<u64, sqlx::Error> {
    Ok(sqlx::query("DELETE FROM provider_operations WHERE id IN (SELECT id FROM provider_operations WHERE expires_at<=now() ORDER BY expires_at,id LIMIT 200 FOR UPDATE SKIP LOCKED)")
        .execute(executor)
        .await?
        .rows_affected())
}

#[derive(sqlx::FromRow)]
struct Owned {
    operation: String,
    item_id: Option<Uuid>,
    request_id: Option<Uuid>,
    artwork_kind: Option<crate::artwork::models::ArtworkKind>,
    artwork_id: Option<Uuid>,
    state: String,
    value: Value,
}

async fn owned(
    connection: &mut sqlx::PgConnection,
    identity: &Identity,
    id: Uuid,
) -> ApiResult<Owned> {
    let row: Owned = sqlx::query_as("SELECT operation,item_id,request_id,artwork_kind,artwork_id,state,jsonb_build_object('id',id,'operation',operation,'state',state,'result',result,'error_code',error_code,'expires_at',expires_at) AS value FROM provider_operations WHERE id=$1 AND profile_id=$2 AND session_id=$3 AND expires_at>now() FOR UPDATE")
        .bind(id).bind(identity.profile_id).bind(identity.session_id)
        .fetch_one(&mut *connection).await?;
    if matches!(
        row.operation.as_str(),
        "fetch"
            | "refresh"
            | "test"
            | "capabilities"
            | "release_search"
            | "release_search_next"
            | "release_submit"
            | "artwork"
    ) && !identity.admin
    {
        return Err(ApiError(StatusCode::NOT_FOUND, "unavailable"));
    }
    if let Some(item) = row.item_id {
        refresh::authorize(connection, identity, item).await?;
    }
    if let (Some(kind), Some(id)) = (row.artwork_kind, row.artwork_id) {
        crate::artwork::selection::visible_operation(
            connection,
            identity,
            crate::artwork::models::Target { kind, id },
        )
        .await?;
    }
    if let Some(request) = row.request_id {
        let visible: bool = sqlx::query_scalar(
            "SELECT EXISTS(SELECT 1 FROM requests WHERE id=$1 AND (NOT protected OR (profile_id=$2 AND $3)))",
        )
        .bind(request)
        .bind(identity.profile_id)
        .bind(identity.unlocked)
        .fetch_one(connection)
        .await?;
        if !visible {
            return Err(ApiError(StatusCode::NOT_FOUND, "unavailable"));
        }
    }
    Ok(row)
}

#[utoipa::path(get, path = "/api/v1/provider-operations/{id}", operation_id = "provider_operation", tag = "integrations", params(("id" = Uuid, Path)), responses((status = 200, body = ProviderOperation), (status = "default", body = crate::api::models::Error)), security(("bearer" = []), ("cookie" = [])))]
pub async fn inspect(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(id): Path<Uuid>,
) -> ApiResult<Json<ProviderOperation>> {
    let identity = auth::authenticate(&state, &headers).await?;
    let mut tx = state.db.begin().await?;
    let row = owned(&mut tx, &identity, id).await?;
    tx.commit().await?;
    crate::api::response(row.value)
}

#[utoipa::path(delete, path = "/api/v1/provider-operations/{id}", operation_id = "provider_operation_cancel", tag = "metadata", params(("id" = Uuid, Path)), responses((status = 204), (status = "default", body = crate::api::models::Error)), security(("bearer" = []), ("cookie" = [], "csrf" = [])))]
pub async fn cancel(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(id): Path<Uuid>,
) -> ApiResult<StatusCode> {
    let identity = auth::authenticate(&state, &headers).await?;
    let mut tx = state.db.begin().await?;
    let row = owned(&mut tx, &identity, id).await?;
    if !matches!(row.state.as_str(), "queued" | "running") {
        return Err(ApiError(StatusCode::CONFLICT, "operation_finished"));
    }
    sqlx::query(
        "UPDATE provider_operations SET state='cancelled',result=NULL,error_code=NULL WHERE id=$1",
    )
    .bind(id)
    .execute(&mut *tx)
    .await?;
    tx.commit().await?;
    Ok(StatusCode::NO_CONTENT)
}
