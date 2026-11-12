use super::{
    cleanup,
    models::{ArtworkCredit, Target},
    render, selection, storage,
    writer::Writer,
};
use crate::{
    AppState,
    auth::Identity,
    error::{ApiError, ApiResult},
    integrations::Integration,
    metadata::providers::Reference,
};
use axum::http::StatusCode;
use serde_json::json;

pub(crate) struct Staged {
    writer: Writer,
    blob: storage::Blob,
    backdrop: Option<storage::Blob>,
    credit: ArtworkCredit,
    reference: Reference,
}

pub(crate) async fn prepare(
    state: &AppState,
    identity: &Identity,
    integration: &Integration,
    target: Target,
    generation: &str,
    reference: Reference,
) -> ApiResult<Staged> {
    let library = {
        let mut connection = state.db.acquire().await?;
        selection::authorize_remote(
            &mut connection,
            identity,
            target,
            &integration.kind,
            &reference,
        )
        .await?
    };
    let staged = stage(state, integration, library, reference).await?;
    let validation = async {
        let mut connection = state.db.acquire().await?;
        selection::authorize_remote(
            &mut connection,
            identity,
            target,
            &integration.kind,
            &staged.reference,
        )
        .await?;
        if selection::generation(&mut connection, target).await? != generation {
            return Err(ApiError(StatusCode::CONFLICT, "artwork_selection_changed"));
        }
        Ok::<_, ApiError>(())
    }
    .await;
    if let Err(error) = validation {
        staged.finish(state).await.map_err(|_| {
            ApiError(
                StatusCode::SERVICE_UNAVAILABLE,
                "artwork_storage_unavailable",
            )
        })?;
        return Err(error);
    }
    Ok(staged)
}

pub(super) async fn stage(
    state: &AppState,
    integration: &Integration,
    library: uuid::Uuid,
    reference: Reference,
) -> ApiResult<Staged> {
    let downloaded = crate::metadata::artwork::fetch(state, integration, &reference).await?;
    let image = render::image(state, downloaded.bytes)
        .await
        .map_err(|_| ApiError(StatusCode::BAD_GATEWAY, "invalid_provider_artwork"))?;
    let writer = Writer::acquire(state).await.map_err(|_| {
        ApiError(
            StatusCode::SERVICE_UNAVAILABLE,
            "artwork_storage_unavailable",
        )
    })?;
    let blob = storage::store(state, library, image).await.map_err(|_| {
        ApiError(
            StatusCode::SERVICE_UNAVAILABLE,
            "artwork_storage_unavailable",
        )
    })?;
    let backdrop = if let Some(bytes) = downloaded.backdrop {
        let image = render::backdrop(state, bytes)
            .await
            .map_err(|_| ApiError(StatusCode::BAD_GATEWAY, "invalid_provider_artwork"))?;
        Some(storage::store(state, library, image).await.map_err(|_| {
            ApiError(
                StatusCode::SERVICE_UNAVAILABLE,
                "artwork_storage_unavailable",
            )
        })?)
    } else {
        None
    };
    Ok(Staged {
        writer,
        blob,
        backdrop,
        credit: downloaded.credit,
        reference,
    })
}

impl Staged {
    pub(crate) async fn publish(
        &self,
        connection: &mut sqlx::PgConnection,
        identity: &Identity,
        integration: &Integration,
        target: Target,
        generation: &str,
    ) -> ApiResult<()> {
        let library = selection::authorize_remote(
            connection,
            identity,
            target,
            &integration.kind,
            &self.reference,
        )
        .await?;
        if library != self.blob.library_id {
            return Err(ApiError(StatusCode::CONFLICT, "artwork_selection_changed"));
        }
        integration.verify_configuration(connection).await?;
        let changed=sqlx::query("UPDATE artwork_selections SET mode='provider',integration_id=$3,reference=$4,configuration_signature=$5,scan_job_id=NULL,generation=$7 WHERE target_kind=$1 AND target_id=$2 AND generation::text=$6").bind(target.kind.value()).bind(target.id).bind(integration.id).bind(json!(self.reference)).bind(integration.configuration_signature()).bind(generation).bind(uuid::Uuid::new_v4()).execute(&mut *connection).await?.rows_affected();
        if changed != 1 {
            return Err(ApiError(StatusCode::CONFLICT, "artwork_selection_changed"));
        }
        self.bind(connection, integration, target, library).await
    }

    pub(super) async fn bind(
        &self,
        connection: &mut sqlx::PgConnection,
        integration: &Integration,
        target: Target,
        library: uuid::Uuid,
    ) -> ApiResult<()> {
        let (table, _, column) = target.kind.relation();
        let sql = format!(
            "INSERT INTO artwork_links({column},library_id,fingerprint,source_key,source_revision,credit,backdrop_fingerprint,refreshed_at,refresh_attempted_at) SELECT id,library_id,$3,$4,$5,$6,$7,now(),now() FROM {table} WHERE id=$1 AND library_id=$2 ON CONFLICT(target_kind,target_id) DO UPDATE SET library_id=excluded.library_id,fingerprint=excluded.fingerprint,source_key=excluded.source_key,source_revision=excluded.source_revision,credit=excluded.credit,backdrop_fingerprint=excluded.backdrop_fingerprint,refreshed_at=excluded.refreshed_at,refresh_attempted_at=excluded.refresh_attempted_at"
        );
        let source = format!(
            "provider:{}:{}:{}:{}",
            integration.id, self.reference.entity, self.reference.id, self.reference.locale
        );
        sqlx::query(sqlx::AssertSqlSafe(sql))
            .bind(target.id)
            .bind(library)
            .bind(&self.blob.fingerprint)
            .bind(source)
            .bind(&self.blob.fingerprint)
            .bind(json!(self.credit))
            .bind(self.backdrop.as_ref().map(|blob| &blob.fingerprint))
            .execute(connection)
            .await?;
        Ok(())
    }

    pub(crate) async fn finish(self, state: &AppState) -> anyhow::Result<()> {
        let result = cleanup::collect(state, self.blob.library_id, None).await;
        self.writer.release().await?;
        result
    }
}
