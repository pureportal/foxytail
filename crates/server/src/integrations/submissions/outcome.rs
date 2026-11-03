use super::super::slots::valid_download_id;
use crate::{AppState, error::ApiResult, jobs, requests};
use serde_json::{Value, json};
use uuid::Uuid;

pub(super) async fn record(
    state: &AppState,
    acquisition: Uuid,
    request: Uuid,
    result: Option<Value>,
) -> ApiResult<()> {
    let rejected = result.as_ref().is_some_and(|value| {
        value["status"] == false
            && (value["nzo_ids"].is_null()
                || value["nzo_ids"].as_array().is_some_and(Vec::is_empty))
    });
    let nzo = result
        .as_ref()
        .filter(|value| value["status"] == true)
        .and_then(|value| value["nzo_ids"].as_array())
        .filter(|ids| ids.len() == 1)
        .and_then(|ids| ids.first())
        .and_then(Value::as_str)
        .filter(|id| valid_download_id(id));
    let mut tx = state.db.begin().await?;
    sqlx::query("SELECT id FROM requests WHERE id=$1 FOR UPDATE")
        .bind(request)
        .fetch_one(&mut *tx)
        .await?;
    let error = if rejected {
        Some("download_submission_rejected")
    } else if nzo.is_none() {
        Some("submission_pending_reconciliation")
    } else {
        None
    };
    let status = if rejected {
        "needs_attention"
    } else if nzo.is_some() {
        "submitted"
    } else {
        "submission_unknown"
    };
    let integration:Option<Uuid>=sqlx::query_scalar("UPDATE acquisitions SET status=$2,nzo_id=$3,last_seen_at=now(),details=details||jsonb_build_object('submission_error',$4::text) WHERE id=$1 AND status='submitting' RETURNING integration_id")
        .bind(acquisition).bind(status).bind(nzo).bind(error).fetch_optional(&mut *tx).await?;
    if let Some(integration) = integration {
        if rejected {
            requests::record_change(&mut tx, request, "needs_attention", error).await?;
        } else {
            requests::record_change(
                &mut tx,
                request,
                "submitted",
                Some(if nzo.is_some() {
                    "download_submitted"
                } else {
                    "submission_pending_reconciliation"
                }),
            )
            .await?;
            jobs::enqueue_in(
                &mut tx,
                "reconcile",
                json!({"integration_id":integration}),
                format!("reconcile:{integration}"),
            )
            .await?;
        }
    }
    tx.commit().await?;
    Ok(())
}
