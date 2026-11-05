use super::{binding, outcome};
use crate::{
    AppState, auth,
    error::{ApiError, ApiResult},
    integrations::{self, Integration},
    jobs, requests, security,
};
use axum::http::StatusCode;
use serde_json::json;
use sqlx::Connection;
use uuid::Uuid;

#[derive(sqlx::FromRow)]
struct Pending {
    acquisition_id: Uuid,
    request_id: Uuid,
    integration_id: Uuid,
    library_id: Option<Uuid>,
    release_id: Option<Uuid>,
    indexer_id: Option<Uuid>,
    indexer_signature: Option<String>,
    session_id: Option<Uuid>,
    automatic_id: Option<Uuid>,
    profile_id: Uuid,
    configuration_signature: String,
    request_fingerprint: String,
    fingerprint: String,
    encrypted_nzb: String,
    category: String,
}

async fn authorize(
    tx: &mut sqlx::Transaction<'_, sqlx::Postgres>,
    pending: &Pending,
    integration: &Integration,
    request: &binding::Request,
) -> ApiResult<()> {
    let identity = if let Some(session) = pending.session_id {
        if pending.automatic_id.is_some() {
            return Err(ApiError(
                StatusCode::FORBIDDEN,
                "submission_authorization_expired",
            ));
        }
        let identity = auth::background_session_identity(tx, session, pending.profile_id)
            .await
            .map_err(|error| {
                if error.1 == "database_failure" {
                    error
                } else {
                    ApiError(StatusCode::FORBIDDEN, "submission_authorization_expired")
                }
            })?;
        request
            .authorize(&identity)
            .map_err(|_| ApiError(StatusCode::FORBIDDEN, "submission_authorization_expired"))?;
        Some(identity)
    } else if let (Some(automatic), Some(library)) = (pending.automatic_id, pending.library_id) {
        crate::integrations::indexer::automatic::authority::authorize(
            tx,
            automatic,
            pending.request_id,
            pending.profile_id,
            integration.id,
            library,
            Some(pending.acquisition_id),
        )
        .await?;
        let release = pending.release_id.ok_or(ApiError(
            StatusCode::CONFLICT,
            "automatic_authorization_expired",
        ))?;
        crate::integrations::indexer::automatic::authority::needed(tx, pending.request_id, release)
            .await?;
        None
    } else {
        return Err(ApiError(
            StatusCode::FORBIDDEN,
            "submission_authorization_expired",
        ));
    };
    if request.status != "selected" || request.fingerprint != pending.request_fingerprint {
        return Err(ApiError(StatusCode::CONFLICT, "request_changed"));
    }
    let active:bool=sqlx::query_scalar("SELECT EXISTS(SELECT 1 FROM download_submissions WHERE acquisition_id=$1 AND expires_at>now())")
        .bind(pending.acquisition_id).fetch_one(&mut **tx).await?;
    if !active {
        return Err(ApiError(StatusCode::CONFLICT, "submission_expired"));
    }
    if !crate::integrations::is_downloader(&integration.kind)
        || integration.configuration_signature() != pending.configuration_signature
    {
        return Err(ApiError(
            StatusCode::CONFLICT,
            "provider_configuration_changed",
        ));
    }
    integration.verify_configuration(tx).await?;
    if let Some(release) = pending.release_id {
        let fresh:bool=sqlx::query_scalar("SELECT EXISTS(SELECT 1 FROM release_candidates c JOIN release_searches s ON s.id=c.search_id WHERE c.id=$1 AND s.request_id=$2 AND s.indexer_id=$3 AND s.created_at>now()-interval '24 hours' AND (c.assessment->>'eligible')::boolean)")
            .bind(release).bind(pending.request_id).bind(pending.indexer_id).fetch_one(&mut **tx).await?;
        let current:Option<Integration>=sqlx::query_as("SELECT id,kind,base_url,encrypted_secret,options FROM integrations WHERE id=$1 AND enabled AND kind='newznab' FOR SHARE")
            .bind(pending.indexer_id).fetch_optional(&mut **tx).await?;
        if !fresh
            || current.as_ref().map(Integration::configuration_signature)
                != pending.indexer_signature
        {
            return Err(ApiError(StatusCode::CONFLICT, "release_search_stale"));
        }
    }
    if let Some(library) = pending.library_id {
        if let Some(identity) = &identity {
            crate::acquisition_import::authorize_target(
                tx,
                identity,
                library,
                &request.kind,
                request.protected,
            )
            .await?;
        }
        if integration.options.get("download_path").is_none() {
            return Err(ApiError(StatusCode::BAD_REQUEST, "import_not_configured"));
        }
    }
    Ok(())
}

pub(super) async fn fail_pending(
    connection: &mut sqlx::PgConnection,
    id: Uuid,
    code: &str,
) -> ApiResult<()> {
    let request: Option<Uuid> =
        sqlx::query_scalar("SELECT request_id FROM acquisitions WHERE id=$1")
            .bind(id)
            .fetch_optional(&mut *connection)
            .await?;
    let Some(request) = request else {
        return Ok(());
    };
    let mut tx = connection.begin().await?;
    let request_status: String =
        sqlx::query_scalar("SELECT status FROM requests WHERE id=$1 FOR UPDATE")
            .bind(request)
            .fetch_one(&mut *tx)
            .await?;
    let covered = code == "automatic_coverage_changed";
    let updated=sqlx::query("UPDATE acquisitions SET status=$3,last_seen_at=now(),details=details||jsonb_build_object('submission_error',$2::text) WHERE id=$1 AND status='pending_submission'")
        .bind(id).bind(code).bind(if covered {"cancelled"} else {"needs_attention"}).execute(&mut *tx).await?.rows_affected();
    if updated == 1 {
        sqlx::query("UPDATE automatic_acquisitions SET state=$3,error_code=$2,updated_at=now() WHERE acquisition_id=$1 AND state='staged'").bind(id).bind(code).bind(if covered {"cancelled"} else {"failed"}).execute(&mut *tx).await?;
        sqlx::query("DELETE FROM download_submissions WHERE acquisition_id=$1")
            .bind(id)
            .execute(&mut *tx)
            .await?;
        if request_status == "selected" {
            requests::record_change(
                &mut tx,
                request,
                if covered {
                    "monitoring"
                } else {
                    "needs_attention"
                },
                Some(code),
            )
            .await?;
        }
        if covered {
            requests::coverage::refresh_in(&mut tx, request).await?;
        }
    }
    tx.commit().await?;
    Ok(())
}

pub(crate) async fn fail_exhausted(connection: &mut sqlx::PgConnection) -> anyhow::Result<()> {
    let stale:Vec<(Uuid,bool)>=sqlx::query_as("SELECT s.acquisition_id,s.expires_at<=now() FROM download_submissions s JOIN acquisitions a ON a.id=s.acquisition_id LEFT JOIN jobs j ON j.idempotency_key='download_submit:'||s.acquisition_id::text WHERE a.status='pending_submission' AND (s.expires_at<=now() OR j.state='failed') ORDER BY s.acquisition_id LIMIT 100")
        .fetch_all(&mut *connection).await?;
    for (id, expired) in stale {
        fail_pending(
            connection,
            id,
            if expired {
                "submission_expired"
            } else {
                "download_submission_failed"
            },
        )
        .await
        .map_err(|_| anyhow::anyhow!("Submission failure persistence unavailable"))?;
    }
    Ok(())
}

async fn claim(
    state: &AppState,
    pending: &Pending,
    integration: &Integration,
    owner: Uuid,
) -> ApiResult<bool> {
    let mut tx = state.db.begin().await?;
    let request = binding::read(&mut tx, pending.request_id).await?;
    let status: String =
        sqlx::query_scalar("SELECT status FROM acquisitions WHERE id=$1 FOR UPDATE")
            .bind(pending.acquisition_id)
            .fetch_one(&mut *tx)
            .await?;
    if status != "pending_submission" {
        return Ok(false);
    }
    authorize(&mut tx, pending, integration, &request).await?;
    let lease:bool=sqlx::query_scalar("SELECT EXISTS(SELECT 1 FROM jobs WHERE idempotency_key=$1 AND state='running' AND lease_owner=$2 AND lease_until>clock_timestamp())")
        .bind(format!("download_submit:{}",pending.acquisition_id)).bind(owner).fetch_one(&mut *tx).await?;
    if !lease {
        return Ok(false);
    }
    if let Some(automatic) = pending.automatic_id {
        let updated=sqlx::query("UPDATE automatic_acquisitions SET state='dispatched',updated_at=now() WHERE id=$1 AND acquisition_id=$2 AND state='staged'").bind(automatic).bind(pending.acquisition_id).execute(&mut *tx).await?.rows_affected();
        if updated != 1 {
            return Err(ApiError(
                StatusCode::FORBIDDEN,
                "automatic_authorization_expired",
            ));
        }
    }
    let removed = sqlx::query("DELETE FROM download_submissions WHERE acquisition_id=$1")
        .bind(pending.acquisition_id)
        .execute(&mut *tx)
        .await?
        .rows_affected();
    if removed != 1 {
        return Ok(false);
    }
    sqlx::query("UPDATE acquisitions SET status='submitting',submitted_at=now(),last_seen_at=now() WHERE id=$1")
        .bind(pending.acquisition_id).execute(&mut *tx).await?;
    requests::record_change(
        &mut tx,
        pending.request_id,
        "submitted",
        Some("download_submitting"),
    )
    .await?;
    jobs::enqueue_in(
        &mut tx,
        "reconcile",
        json!({"integration_id":integration.id}),
        format!("reconcile:{}", integration.id),
    )
    .await?;
    tx.commit().await?;
    Ok(true)
}

async fn deliver(state: &AppState, pending: &Pending, owner: Uuid) -> ApiResult<()> {
    let integration = integrations::get(state, pending.integration_id).await?;
    let mut tx = state.db.begin().await?;
    let request = binding::read(&mut tx, pending.request_id).await?;
    authorize(&mut tx, pending, &integration, &request).await?;
    tx.commit().await?;
    let nzb = security::decrypt(&pending.encrypted_nzb, &state.config.master_key)
        .map_err(|_| ApiError(StatusCode::INTERNAL_SERVER_ERROR, "decryption_failed"))?;
    if security::digest(&nzb) != pending.fingerprint {
        return Err(ApiError(
            StatusCode::INTERNAL_SERVER_ERROR,
            "invalid_submission_payload",
        ));
    }
    let (client, mut url) = integrations::client(&integration.base_url, true)
        .await
        .map_err(|_| ApiError(StatusCode::BAD_GATEWAY, "integration_unavailable"))?;
    url.set_path(&format!("{}/api", url.path().trim_end_matches('/')));
    let key = security::decrypt(&integration.encrypted_secret, &state.config.master_key)
        .map_err(|_| ApiError(StatusCode::INTERNAL_SERVER_ERROR, "decryption_failed"))?;
    if !claim(state, pending, &integration, owner).await? {
        return Ok(());
    }
    let category = match pending.category.as_str() {
        "" => integration
            .options
            .get("category")
            .and_then(serde_json::Value::as_str)
            .unwrap_or_default()
            .to_owned(),
        chosen => chosen.to_owned(),
    };
    let part = reqwest::multipart::Part::text(nzb)
        .file_name(format!("foxytail-{}.nzb", pending.acquisition_id));
    let form = reqwest::multipart::Form::new()
        .text("mode", "addfile")
        .text("output", "json")
        .text("nzbname", format!("foxytail-{}", pending.acquisition_id))
        .text("apikey", key)
        .text("cat", category)
        .part("nzbfile", part);
    let result = match client.post(url).multipart(form).send().await {
        Ok(response) if response.status().is_success() => {
            integrations::response_json(response).await.ok()
        }
        _ => None,
    };
    outcome::record(state, pending.acquisition_id, pending.request_id, result).await
}

pub(crate) async fn run(state: &AppState, id: Uuid, owner: Uuid) -> anyhow::Result<()> {
    let pending:Option<Pending>=sqlx::query_as("SELECT s.acquisition_id,a.request_id,a.integration_id,a.library_id,a.release_id,s.indexer_id,s.indexer_signature,s.session_id,s.automatic_id,s.profile_id,s.configuration_signature,s.request_fingerprint,a.fingerprint,s.encrypted_nzb,s.category FROM download_submissions s JOIN acquisitions a ON a.id=s.acquisition_id WHERE s.acquisition_id=$1 AND a.status='pending_submission'")
        .bind(id).fetch_optional(&state.db).await?;
    let Some(pending) = pending else {
        return Ok(());
    };
    match deliver(state, &pending, owner).await {
        Ok(()) => Ok(()),
        Err(error) if matches!(error.1, "database_failure" | "integration_unavailable") => Err(
            anyhow::anyhow!("Download submission dependency unavailable"),
        ),
        Err(error) => fail_pending(&mut *state.db.acquire().await?, id, error.1)
            .await
            .map_err(|_| anyhow::anyhow!("Download submission failure persistence unavailable")),
    }
}
