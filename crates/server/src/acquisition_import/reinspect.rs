use crate::{
    AppState,
    auth::Identity,
    error::{ApiError, ApiResult},
    integrations::Integration,
    jobs, requests,
};
use axum::http::StatusCode;
use serde_json::{Value, json};
use uuid::Uuid;

pub(crate) async fn schedule(
    state: &AppState,
    integration: &Integration,
    identity: &Identity,
    nzo: &str,
) -> ApiResult<Uuid> {
    let mut tx = state.db.begin().await?;
    let (request,status):(Uuid,String)=sqlx::query_as("SELECT r.id,r.status FROM acquisitions a JOIN requests r ON r.id=a.request_id WHERE a.integration_id=$1 AND a.nzo_id=$2 AND (NOT r.protected OR ($3 AND r.profile_id=$4)) FOR UPDATE OF r")
        .bind(integration.id).bind(nzo).bind(identity.unlocked).bind(identity.profile_id).fetch_one(&mut *tx).await?;
    let (id,library,kind,protected,acquisition_status,mut details):(Uuid,Uuid,String,bool,String,Value)=sqlx::query_as("SELECT a.id,a.library_id,r.kind,r.protected,a.status,a.details FROM acquisitions a JOIN requests r ON r.id=a.request_id WHERE a.integration_id=$1 AND a.nzo_id=$2 FOR UPDATE OF a")
        .bind(integration.id).bind(nzo).fetch_one(&mut *tx).await?;
    super::authorize_target(&mut tx, identity, library, &kind, protected).await?;
    if status != "needs_attention" || acquisition_status != "needs_attention" {
        return Err(ApiError(StatusCode::CONFLICT, "import_not_ready"));
    }
    sqlx::query("SELECT id FROM jobs WHERE payload->>'acquisition_id'=$1::text FOR UPDATE")
        .bind(id)
        .fetch_all(&mut *tx)
        .await?;
    let locked:bool=sqlx::query_scalar("SELECT EXISTS(SELECT 1 FROM import_journal WHERE acquisition_id=$1) OR EXISTS(SELECT 1 FROM jobs WHERE payload->>'acquisition_id'=$1::text AND state='running')")
        .bind(id).fetch_one(&mut *tx).await?;
    if locked {
        return Err(ApiError(StatusCode::CONFLICT, "import_reinspection_locked"));
    }
    let previous = super::review::manifest_hash(&details);
    let revision = details["import_review_revision"]
        .as_u64()
        .unwrap_or(0)
        .checked_add(1)
        .ok_or(ApiError(StatusCode::CONFLICT, "import_reinspection_limit"))?;
    let history = details
        .as_object_mut()
        .ok_or(ApiError(StatusCode::CONFLICT, "import_not_ready"))?;
    let had_manifest = history.remove("import_manifest").is_some();
    history.remove("import_confirmation");
    history.remove("import_selection");
    let reviews = history
        .entry("import_review_history")
        .or_insert_with(|| json!([]))
        .as_array_mut()
        .ok_or(ApiError(StatusCode::CONFLICT, "import_not_ready"))?;
    if reviews.len() >= 100 {
        return Err(ApiError(StatusCode::CONFLICT, "import_reinspection_limit"));
    }
    if had_manifest {
        reviews.push(json!({"manifest_hash":previous,"at":chrono::Utc::now()}));
    }
    history.insert("import_review_revision".into(), json!(revision));
    history.insert("import_reinspection".into(), json!(true));
    sqlx::query("UPDATE jobs SET state='done',lease_owner=NULL,lease_until=NULL WHERE kind='acquisition_import' AND payload->>'acquisition_id'=$1::text AND state IN ('queued','failed')").bind(id).execute(&mut *tx).await?;
    sqlx::query("UPDATE acquisitions SET details=$2,status='validating' WHERE id=$1")
        .bind(id)
        .bind(details)
        .execute(&mut *tx)
        .await?;
    requests::record_change(
        &mut tx,
        request,
        "validating",
        Some("import_reinspection_queued"),
    )
    .await?;
    jobs::enqueue_in(
        &mut tx,
        "acquisition_inspect",
        json!({"acquisition_id":id,"library_id":library}),
        format!("acquisition_inspect:{id}"),
    )
    .await?;
    tx.commit().await?;
    Ok(id)
}
