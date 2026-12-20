use crate::{
    AppState, auth,
    error::{ApiError, ApiResult},
    requests,
};
use axum::{
    Json,
    extract::{Path, State},
    http::{HeaderMap, StatusCode},
};
use serde::{Deserialize, Serialize};
use uuid::Uuid;

#[derive(Deserialize, Serialize, sqlx::FromRow, utoipa::ToSchema)]
#[schema(rename_all = "camelCase")]
pub struct SubmissionStatus {
    pub acquisition_id: Uuid,
    pub request_id: Uuid,
    pub title: String,
    pub status: String,
    pub download_id: Option<String>,
    pub error_code: Option<String>,
}

pub(crate) async fn pending(
    state: &AppState,
    identity: &auth::Identity,
) -> ApiResult<Vec<SubmissionStatus>> {
    Ok(sqlx::query_as("SELECT a.id acquisition_id,a.request_id,r.title,a.status,a.download_id,a.details->>'submission_error' error_code FROM acquisitions a JOIN requests r ON r.id=a.request_id WHERE a.download_id IS NULL AND a.status IN ('pending_submission','submitting','needs_attention','missing') AND (a.status<>'needs_attention' OR a.details ? 'submission_error') AND (a.status IN ('pending_submission','submitting') OR (r.status='needs_attention' AND NOT EXISTS(SELECT 1 FROM acquisitions n WHERE n.request_id=a.request_id AND n.submitted_at>a.submitted_at))) AND (NOT r.protected OR ($1 AND r.profile_id=$2)) ORDER BY a.submitted_at DESC,a.id LIMIT 100")
        .bind(identity.unlocked).bind(identity.profile_id).fetch_all(&state.db).await?)
}

#[utoipa::path(
    get,
    path = "/acquisitions/{id}/submission",
    operation_id = "get_release_submission",
    tag = "acquisitions",
    summary = "Get a release submission",
    description = "Shows whether a release sent to the download client was accepted, is pending or failed.",
    params(("id"=Uuid,Path)),
    responses((status = 200, description = "OK", body = SubmissionStatus)),
    extensions(("x-pureportal" = json!({"mcp": "catalog", "area": "downloads"})))
)]
pub async fn inspect(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(id): Path<Uuid>,
) -> ApiResult<Json<SubmissionStatus>> {
    let identity = auth::authenticate(&state, &headers).await?;
    identity.require_admin()?;
    let value=sqlx::query_as("SELECT a.id acquisition_id,a.request_id,r.title,a.status,a.download_id,a.details->>'submission_error' error_code FROM acquisitions a JOIN requests r ON r.id=a.request_id WHERE a.id=$1 AND (NOT r.protected OR ($2 AND r.profile_id=$3))")
        .bind(id).bind(identity.unlocked).bind(identity.profile_id).fetch_one(&state.db).await?;
    Ok(Json(value))
}

#[utoipa::path(
    delete,
    path = "/acquisitions/{id}/submission",
    operation_id = "cancel_release_submission",
    tag = "acquisitions",
    summary = "Cancel a release submission",
    description = "Stops handing a chosen release to the download client while the submission is pending.",
    params(("id"=Uuid,Path)),
    responses((status = 204, description = "No Content")),
    extensions(("x-pureportal" = json!({"mcp": "catalog", "area": "downloads", "synonyms": ["abort", "stop sending"]})))
)]
pub async fn cancel(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(id): Path<Uuid>,
) -> ApiResult<StatusCode> {
    let identity = auth::authenticate(&state, &headers).await?;
    identity.require_admin()?;
    let request: Uuid = sqlx::query_scalar("SELECT request_id FROM acquisitions WHERE id=$1")
        .bind(id)
        .fetch_one(&state.db)
        .await?;
    let mut tx = state.db.begin().await?;
    let request_state = super::binding::read(&mut tx, request).await?;
    let identity =
        auth::session_identity(&mut tx, identity.session_id, identity.profile_id).await?;
    request_state.authorize(&identity)?;
    let status: String =
        sqlx::query_scalar("SELECT status FROM acquisitions WHERE id=$1 FOR UPDATE")
            .bind(id)
            .fetch_one(&mut *tx)
            .await?;
    if status != "pending_submission" {
        return Err(ApiError(StatusCode::CONFLICT, "submission_started"));
    }
    sqlx::query("UPDATE acquisitions SET status='cancelled',last_seen_at=now() WHERE id=$1")
        .bind(id)
        .execute(&mut *tx)
        .await?;
    sqlx::query("DELETE FROM download_submissions WHERE acquisition_id=$1")
        .bind(id)
        .execute(&mut *tx)
        .await?;
    sqlx::query("UPDATE automatic_acquisitions SET state='cancelled',error_code='download_cancelled',updated_at=now() WHERE acquisition_id=$1 AND state='staged'").bind(id).execute(&mut *tx).await?;
    if request_state.status == "selected" {
        requests::record_change(&mut tx, request, "monitoring", Some("download_cancelled")).await?;
    }
    tx.commit().await?;
    Ok(StatusCode::NO_CONTENT)
}
