use super::authority;
use crate::{
    AppState,
    error::{ApiError, ApiResult},
    integrations::{
        self,
        indexer::{search::snapshot, selection, submission},
        submissions,
    },
    requests,
};
use axum::http::StatusCode;
use sqlx::Connection;
use uuid::Uuid;

#[derive(sqlx::FromRow)]
struct Pending {
    id: Uuid,
    request_id: Uuid,
    generation: Uuid,
    profile_id: Uuid,
    indexer_id: Uuid,
    release_id: Uuid,
    downloader_id: Uuid,
    downloader_signature: String,
    library_id: Uuid,
    category: String,
}

async fn fail(
    connection: &mut sqlx::PgConnection,
    id: Uuid,
    code: &str,
    cancelled: bool,
) -> ApiResult<()> {
    let request: Uuid =
        sqlx::query_scalar("SELECT request_id FROM automatic_acquisitions WHERE id=$1")
            .bind(id)
            .fetch_one(&mut *connection)
            .await?;
    let mut tx = connection.begin().await?;
    let status: String = sqlx::query_scalar("SELECT status FROM requests WHERE id=$1 FOR UPDATE")
        .bind(request)
        .fetch_one(&mut *tx)
        .await?;
    let generation:Option<Uuid>=sqlx::query_scalar("UPDATE automatic_acquisitions SET state=$2,error_code=$3,updated_at=now() WHERE id=$1 AND state='queued' RETURNING generation")
        .bind(id).bind(if cancelled {"cancelled"} else {"failed"}).bind(code).fetch_optional(&mut *tx).await?;
    if let Some(generation) = generation {
        sqlx::query("UPDATE request_search_monitors SET last_error=$3 WHERE request_id=$1 AND generation=$2").bind(request).bind(generation).bind(code).execute(&mut *tx).await?;
        if !cancelled && status == "monitoring" {
            requests::record_change(&mut tx, request, "needs_attention", Some(code)).await?;
        }
        if code == "automatic_coverage_changed" {
            requests::coverage::refresh_in(&mut tx, request).await?;
        }
    }
    tx.commit().await?;
    Ok(())
}

async fn deliver(state: &AppState, pending: &Pending, owner: Uuid) -> ApiResult<()> {
    let mut tx = state.db.begin().await?;
    snapshot::read(&mut tx, pending.request_id).await?;
    authority::needed(&mut tx, pending.request_id, pending.release_id).await?;
    authority::authorize(
        &mut tx,
        pending.id,
        pending.request_id,
        pending.profile_id,
        pending.downloader_id,
        pending.library_id,
        None,
    )
    .await?;
    let selected = selection::authorize(&mut tx, pending.request_id, pending.release_id).await?;
    if selected.indexer.id != pending.indexer_id {
        return Err(ApiError(StatusCode::CONFLICT, "release_search_stale"));
    }
    let downloader = integrations::get(state, pending.downloader_id).await?;
    if downloader.configuration_signature() != pending.downloader_signature {
        return Err(ApiError(
            StatusCode::CONFLICT,
            "provider_configuration_changed",
        ));
    }
    downloader.verify_configuration(&mut tx).await?;
    tx.commit().await?;
    let nzb = submission::fetch(state, &selected.indexer, &selected.guid).await?;
    let mut tx = state.db.begin().await?;
    snapshot::read(&mut tx, pending.request_id).await?;
    authority::needed(&mut tx, pending.request_id, pending.release_id).await?;
    let live:bool=sqlx::query_scalar("SELECT EXISTS(SELECT 1 FROM jobs WHERE idempotency_key=$1 AND state='running' AND lease_owner=$2 AND lease_until>clock_timestamp())")
        .bind(format!("automatic_acquire:{}",pending.id)).bind(owner).fetch_one(&mut *tx).await?;
    if !live {
        return Ok(());
    }
    let current: bool = sqlx::query_scalar(
        "SELECT state='queued' FROM automatic_acquisitions WHERE id=$1 FOR UPDATE",
    )
    .bind(pending.id)
    .fetch_one(&mut *tx)
    .await?;
    if !current {
        return Ok(());
    }
    let folder: Option<Uuid> = sqlx::query_scalar("SELECT automatic_folder_id FROM request_search_monitors WHERE request_id=$1 AND automatic_library_id=$2")
        .bind(pending.request_id)
        .bind(pending.library_id)
        .fetch_optional(&mut *tx)
        .await?
        .flatten();
    let started = submissions::stage_automatic(
        state,
        &mut tx,
        pending.id,
        pending.profile_id,
        &downloader,
        submissions::Submission {
            request_id: pending.request_id,
            nzb,
            category: pending.category.clone(),
            library_id: Some(pending.library_id),
            folder_id: folder,
            release_id: Some(pending.release_id),
        },
    )
    .await?;
    sqlx::query(
        "UPDATE request_search_monitors SET last_error=NULL WHERE request_id=$1 AND generation=$2",
    )
    .bind(pending.request_id)
    .bind(pending.generation)
    .execute(&mut *tx)
    .await?;
    let linked: bool =
        sqlx::query_scalar("SELECT acquisition_id=$2 FROM automatic_acquisitions WHERE id=$1")
            .bind(pending.id)
            .bind(started.acquisition_id)
            .fetch_one(&mut *tx)
            .await?;
    if !linked {
        return Err(ApiError(
            StatusCode::CONFLICT,
            "automatic_authorization_expired",
        ));
    }
    tx.commit().await?;
    Ok(())
}

pub(crate) async fn run(state: &AppState, id: Uuid, owner: Uuid) -> anyhow::Result<()> {
    let pending:Option<Pending>=sqlx::query_as("SELECT id,request_id,generation,profile_id,indexer_id,release_id,downloader_id,downloader_signature,library_id,category FROM automatic_acquisitions WHERE id=$1 AND state='queued'").bind(id).fetch_optional(&state.db).await?;
    let Some(pending) = pending else {
        return Ok(());
    };
    match deliver(state, &pending, owner).await {
        Ok(()) => Ok(()),
        Err(error)
            if matches!(
                error.1,
                "database_failure"
                    | "indexer_unavailable"
                    | "indexer_rate_limited"
                    | "provider_rate_limited"
                    | "provider_paused"
            ) =>
        {
            Err(anyhow::anyhow!(
                "Automatic acquisition dependency unavailable"
            ))
        }
        Err(error) => fail(
            &mut *state.db.acquire().await?,
            id,
            error.1,
            matches!(
                error.1,
                "request_not_ready"
                    | "automatic_authorization_expired"
                    | "automatic_coverage_changed"
                    | "unavailable"
            ),
        )
        .await
        .map_err(|_| anyhow::anyhow!("Automatic acquisition outcome unavailable")),
    }
}

pub(crate) async fn fail_exhausted(connection: &mut sqlx::PgConnection) -> anyhow::Result<()> {
    let failed:Vec<Uuid>=sqlx::query_scalar("SELECT a.id FROM automatic_acquisitions a JOIN jobs j ON j.idempotency_key='automatic_acquire:'||a.id::text WHERE a.state='queued' AND j.state='failed' ORDER BY a.created_at LIMIT 100").fetch_all(&mut *connection).await?;
    for id in failed {
        fail(connection, id, "automatic_acquisition_failed", false)
            .await
            .map_err(|_| {
                anyhow::anyhow!("Automatic acquisition failure persistence unavailable")
            })?;
    }
    Ok(())
}
