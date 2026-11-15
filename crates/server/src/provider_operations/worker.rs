use super::{
    models::OperationResult,
    refresh,
    resolve::{self, Resolved},
};
use crate::{
    AppState,
    auth::{self, Identity},
    error::{ApiError, ApiResult},
    integrations::{self, Integration},
    metadata::providers::Reference,
    requests::creation,
};
use axum::http::StatusCode;
use serde_json::{Value, json};
use uuid::Uuid;

#[derive(sqlx::FromRow)]
struct Pending {
    profile_id: Uuid,
    session_id: Uuid,
    integration_id: Uuid,
    operation: String,
    payload: Value,
    item_id: Option<Uuid>,
    request_id: Option<Uuid>,
    source_fingerprint: Option<String>,
    configuration_signature: String,
    artwork_kind: Option<crate::artwork::models::ArtworkKind>,
    artwork_id: Option<Uuid>,
}

impl Pending {
    fn artwork(&self) -> Option<crate::artwork::models::Target> {
        self.artwork_kind
            .zip(self.artwork_id)
            .map(|(kind, id)| crate::artwork::models::Target { kind, id })
    }
}

async fn preflight(
    state: &AppState,
    pending: &Pending,
    identity: &Identity,
) -> ApiResult<Integration> {
    let integration = integrations::get(state, pending.integration_id).await?;
    if integration.configuration_signature() != pending.configuration_signature {
        return Err(ApiError(
            StatusCode::CONFLICT,
            "provider_configuration_changed",
        ));
    }
    if matches!(
        pending.operation.as_str(),
        "fetch"
            | "refresh"
            | "test"
            | "capabilities"
            | "release_search"
            | "release_search_next"
            | "release_submit"
            | "artwork"
    ) {
        identity.require_admin()?;
    }
    if let Some(item) = pending.item_id {
        let mut tx = state.db.begin().await?;
        let kind = refresh::authorize(&mut tx, identity, item).await?;
        let reference: Reference = serde_json::from_value(pending.payload.clone())
            .map_err(|_| ApiError(StatusCode::BAD_REQUEST, "invalid_provider_reference"))?;
        if !reference.matches_item(&integration.kind, &kind) {
            return Err(ApiError(
                StatusCode::BAD_REQUEST,
                "provider_entity_mismatch",
            ));
        }
        if refresh::fingerprint(&mut tx, item).await? != pending.source_fingerprint {
            return Err(ApiError(StatusCode::CONFLICT, "metadata_changed"));
        }
        tx.commit().await?;
    }
    if pending.request_id.is_some() {
        let mut tx = state.db.begin().await?;
        check_request(&mut tx, identity, pending).await?;
        tx.commit().await?;
    }
    if let Some(target) = pending.artwork() {
        let reference = serde_json::from_value(pending.payload.clone())
            .map_err(|_| ApiError(StatusCode::BAD_REQUEST, "invalid_provider_reference"))?;
        let mut connection = state.db.acquire().await?;
        crate::artwork::selection::authorize_remote(
            &mut connection,
            identity,
            target,
            &integration.kind,
            &reference,
        )
        .await?;
        if Some(crate::artwork::selection::generation(&mut connection, target).await?)
            != pending.source_fingerprint
        {
            return Err(ApiError(StatusCode::CONFLICT, "artwork_selection_changed"));
        }
    }
    Ok(integration)
}

async fn check_request(
    connection: &mut sqlx::PgConnection,
    identity: &Identity,
    pending: &Pending,
) -> ApiResult<()> {
    if let Some(request) = pending.request_id {
        let snapshot = integrations::indexer::search::snapshot::read(connection, request).await?;
        snapshot.authorize(identity)?;
        if Some(snapshot.fingerprint()) != pending.source_fingerprint {
            return Err(ApiError(StatusCode::CONFLICT, "request_changed"));
        }
    }
    Ok(())
}

async fn cancel_current(state: &AppState, id: Uuid, execution: Uuid) -> anyhow::Result<()> {
    sqlx::query("UPDATE provider_operations SET state='cancelled',result=NULL,error_code=NULL WHERE id=$1 AND execution_id=$2 AND state='running'")
        .bind(id).bind(execution).execute(&state.db).await?;
    Ok(())
}

async fn resolve_watched(
    state: &AppState,
    identity: &Identity,
    id: Uuid,
    execution: Uuid,
    pending: &Pending,
    integration: &Integration,
) -> anyhow::Result<Option<ApiResult<Resolved>>> {
    let operation = resolve::resolve(
        state,
        identity,
        integration,
        &pending.operation,
        pending.payload.clone(),
        pending.request_id,
        pending.artwork().zip(pending.source_fingerprint.as_deref()),
    );
    tokio::pin!(operation);
    let mut check = tokio::time::interval(std::time::Duration::from_secs(1));
    check.set_missed_tick_behavior(tokio::time::MissedTickBehavior::Delay);
    loop {
        tokio::select! {
            result = &mut operation => return Ok(Some(result)),
            _ = check.tick() => {
                let active:bool=sqlx::query_scalar("SELECT EXISTS(SELECT 1 FROM provider_operations o JOIN sessions s ON s.id=o.session_id JOIN profiles p ON p.id=s.profile_id JOIN accounts a ON a.id=s.account_id JOIN integrations x ON x.id=o.integration_id LEFT JOIN items i ON i.id=o.item_id LEFT JOIN libraries l ON l.id=i.library_id LEFT JOIN requests r ON r.id=o.request_id LEFT JOIN artwork_selections art ON art.target_kind=o.artwork_kind AND art.target_id=o.artwork_id LEFT JOIN libraries artlib ON artlib.id=art.library_id WHERE o.id=$1 AND o.execution_id=$2 AND o.state='running' AND o.expires_at>now() AND NOT s.revoked AND s.expires_at>now() AND (NOT s.device OR EXISTS(SELECT 1 FROM device_refresh_credentials refresh_grant WHERE refresh_grant.session_id=s.id AND refresh_grant.used_at IS NULL AND refresh_grant.expires_at>clock_timestamp())) AND s.profile_id=o.profile_id AND x.enabled AND (o.operation NOT IN ('fetch','refresh','test','capabilities','release_search','release_search_next','release_submit','artwork') OR (s.administration AND a.admin AND a.adult)) AND (o.item_id IS NULL OR NOT l.protected OR (a.adult AND s.unlocked_until>now())) AND (o.request_id IS NULL OR (r.status='monitoring' AND (NOT r.protected OR (r.profile_id=o.profile_id AND a.adult AND s.unlocked_until>now())))) AND (o.artwork_id IS NULL OR ((NOT artlib.protected OR (a.adult AND s.unlocked_until>now())) AND artlib.available AND art.generation::text=o.source_fingerprint)))")
                    .bind(id).bind(execution).fetch_one(&state.db).await?;
                if !active {
                    cancel_current(state,id,execution).await?;
                    return Ok(None);
                }
            }
        }
    }
}

pub(crate) async fn run(state: &AppState, id: Uuid, owner: Uuid) -> anyhow::Result<()> {
    let execution = Uuid::new_v4();
    let mut tx = state.db.begin().await?;
    let pending: Option<Pending> = sqlx::query_as("UPDATE provider_operations o SET state='running',error_code=NULL,execution_id=$2 WHERE o.id=$1 AND o.state IN ('queued','running') AND o.expires_at>now() AND EXISTS(SELECT 1 FROM jobs j WHERE j.idempotency_key='provider_operation:'||o.id::text AND j.state='running' AND j.lease_owner=$3 AND j.lease_until>now()) RETURNING profile_id,session_id,integration_id,operation,payload,item_id,request_id,source_fingerprint,configuration_signature,artwork_kind,artwork_id")
        .bind(id).bind(execution).bind(owner).fetch_optional(&mut *tx).await?;
    let Some(pending) = pending else {
        tx.commit().await?;
        return Ok(());
    };
    let identity =
        auth::background_session_identity(&mut tx, pending.session_id, pending.profile_id).await;
    tx.commit().await?;
    let identity = match identity {
        Ok(identity) => identity,
        Err(error) if error.1 == "database_failure" => {
            anyhow::bail!("Provider authorization unavailable")
        }
        Err(_) => {
            cancel_current(state, id, execution).await?;
            return Ok(());
        }
    };
    let resolved = match preflight(state, &pending, &identity).await {
        Ok(integration) => {
            let Some(result) =
                resolve_watched(state, &identity, id, execution, &pending, &integration).await?
            else {
                return Ok(());
            };
            result
        }
        Err(error) => Err(error),
    };
    let mut staged_artwork = None;
    let mut tx = state.db.begin().await?;
    let publish: bool = sqlx::query_scalar("SELECT state='running' AND expires_at>now() AND execution_id=$2 AND EXISTS(SELECT 1 FROM jobs j WHERE j.idempotency_key='provider_operation:'||o.id::text AND j.state='running' AND j.lease_owner=$3 AND j.lease_until>now()) FROM provider_operations o WHERE id=$1 FOR UPDATE")
        .bind(id).bind(execution).bind(owner).fetch_optional(&mut *tx).await?.unwrap_or(false);
    if !publish {
        tx.commit().await?;
        return Ok(());
    }
    let identity = match auth::background_session_identity(
        &mut tx,
        pending.session_id,
        pending.profile_id,
    )
    .await
    {
        Ok(identity) => identity,
        Err(_) => {
            sqlx::query("UPDATE provider_operations SET state='cancelled',result=NULL,error_code=NULL WHERE id=$1")
                .bind(id).execute(&mut *tx).await?;
            tx.commit().await?;
            return Ok(());
        }
    };
    let current: Option<Integration> = sqlx::query_as("SELECT id,kind,base_url,encrypted_secret,options FROM integrations WHERE id=$1 AND enabled FOR SHARE")
        .bind(pending.integration_id).fetch_optional(&mut *tx).await?;
    let resolved = match current.as_ref() {
        None => Err(ApiError(StatusCode::NOT_FOUND, "provider_disabled")),
        Some(current) if current.configuration_signature() != pending.configuration_signature => {
            Err(ApiError(
                StatusCode::CONFLICT,
                "provider_configuration_changed",
            ))
        }
        Some(_)
            if matches!(
                pending.operation.as_str(),
                "fetch"
                    | "refresh"
                    | "test"
                    | "capabilities"
                    | "release_search"
                    | "release_search_next"
                    | "release_submit"
                    | "artwork"
            ) && !identity.admin =>
        {
            Err(ApiError(StatusCode::FORBIDDEN, "administrator_required"))
        }
        Some(_) => resolved,
    };
    let resolved = if pending.request_id.is_some() {
        match check_request(&mut tx, &identity, &pending).await {
            Ok(()) => resolved,
            Err(error) => Err(error),
        }
    } else {
        resolved
    };
    let result = match resolved {
        Ok(Resolved::Artwork(staged)) => {
            let target = pending
                .artwork()
                .ok_or_else(|| anyhow::anyhow!("Artwork target unavailable"))?;
            let integration = current
                .as_ref()
                .ok_or_else(|| anyhow::anyhow!("Artwork integration unavailable"))?;
            let result = staged
                .publish(
                    &mut tx,
                    &identity,
                    integration,
                    target,
                    pending.source_fingerprint.as_deref().unwrap_or(""),
                )
                .await
                .map(|()| OperationResult::ArtworkUpdated {
                    kind: target.kind,
                    id: target.id,
                });
            staged_artwork = Some(staged);
            result
        }
        Ok(Resolved::ReleaseSubmission(prepared)) => {
            integrations::indexer::submission::publish(state, &mut tx, &identity, *prepared)
                .await
                .map(|(request_id, started)| OperationResult::DownloadQueued {
                    request_id,
                    acquisition_id: started.acquisition_id,
                })
        }
        Ok(Resolved::ReleaseSearch(prepared)) => {
            let request_id = prepared.request_id;
            integrations::indexer::search::publish(&mut tx, identity.profile_id, *prepared)
                .await
                .map(|search| OperationResult::ReleaseSearch { request_id, search })
        }
        Ok(Resolved::Search(page)) => Ok(OperationResult::Search { page }),
        Ok(Resolved::Request(request)) => creation::create_in(&mut tx, &identity, &request)
            .await
            .map(|request| OperationResult::Request { request }),
        Ok(Resolved::Diagnostic(diagnostic)) => Ok(OperationResult::Diagnostic { diagnostic }),
        Ok(Resolved::Capabilities(capabilities)) => {
            Ok(OperationResult::Capabilities { capabilities })
        }
        Ok(Resolved::Metadata(patch)) => {
            if let Some(item) = pending.item_id {
                refresh::apply(
                    &mut tx,
                    &identity,
                    item,
                    pending.source_fingerprint.as_deref(),
                    patch,
                )
                .await
                .map(|()| OperationResult::MetadataRefreshed { item_id: item })
            } else {
                Ok(OperationResult::Metadata { patch })
            }
        }
        Err(error) => Err(error),
    };
    match result {
        Ok(result) => {
            sqlx::query("UPDATE provider_operations SET state='ready',result=$2,error_code=NULL WHERE id=$1")
                .bind(id).bind(json!(result)).execute(&mut *tx).await?;
            tx.commit().await?;
        }
        Err(error) => {
            if matches!(error.1, "database_failure" | "metadata_update_failed") {
                anyhow::bail!("Provider operation persistence failed");
            }
            let attempts: i32 =
                sqlx::query_scalar("SELECT attempts FROM jobs WHERE idempotency_key=$1")
                    .bind(format!("provider_operation:{id}"))
                    .fetch_one(&mut *tx)
                    .await?;
            let retry = attempts < 5
                && matches!(
                    error.1,
                    "integration_unavailable"
                        | "indexer_unavailable"
                        | "indexer_rate_limited"
                        | "provider_rate_limited"
                        | "provider_cooling_down"
                        | "provider_unavailable"
                        | "rate_limit_unavailable"
                );
            sqlx::query(
                "UPDATE provider_operations SET state=$2,result=NULL,error_code=$3 WHERE id=$1",
            )
            .bind(id)
            .bind(if retry { "queued" } else { "failed" })
            .bind(error.1)
            .execute(&mut *tx)
            .await?;
            tx.commit().await?;
            if retry {
                anyhow::bail!("Provider operation retry required");
            }
        }
    }
    if let Some(staged) = staged_artwork {
        staged.finish(state).await?;
    }
    Ok(())
}
