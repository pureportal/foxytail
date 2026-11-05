use super::{ReportingPolicy, collection, server_url};
use crate::{
    AppState,
    error::{ApiError, ApiResult},
    integrations, security,
};
use axum::http::StatusCode;
use serde_json::{Value, json};
use std::time::Duration;
use url::Url;

pub async fn run(state: AppState) {
    let mut timer = tokio::time::interval(Duration::from_secs(15));
    timer.set_missed_tick_behavior(tokio::time::MissedTickBehavior::Skip);
    loop {
        timer.tick().await;
        if report_due(&state).await.is_err() {
            tracing::warn!(
                error_code = "mimorii_report_failed",
                "Mimorii reporting failed"
            );
        }
    }
}

pub(super) async fn report_due(state: &AppState) -> ApiResult<()> {
    let mut tx = state.db.begin().await?;
    let locked: bool = sqlx::query_scalar(
        "SELECT pg_try_advisory_xact_lock(hashtext('mimorii:' || current_schema()))",
    )
    .fetch_one(&mut *tx)
    .await?;
    if !locked {
        return Ok(());
    }
    let saved: Option<(String,String,bool,bool,Vec<String>)> = sqlx::query_as("SELECT base_url,encrypted_token,enabled,report_problems,metrics FROM mimorii_connection WHERE id AND next_report_at<=clock_timestamp() FOR UPDATE").fetch_optional(&mut *tx).await?;
    let Some((base, encrypted, enabled, report_problems, metrics)) = saved else {
        return Ok(());
    };
    let policy = ReportingPolicy {
        enabled,
        report_problems,
        metrics,
    };
    let result = async {
        policy.validate()?;
        let base = server_url(&base)?;
        let token = security::decrypt(&encrypted, &state.config.master_key)
            .map_err(|_| ApiError(StatusCode::INTERNAL_SERVER_ERROR, "mimorii_invalid_code"))?;
        set_remote_enabled(&base, &token, enabled).await?;
        if enabled {
            let (metadata, problems) = collection::collect(state, &policy).await;
            let mut body = json!({"metadata":metadata});
            if !problems.is_empty() {
                body["message"] = Value::String(problems.join("; ").chars().take(500).collect());
            }
            post(
                &base,
                &token,
                if problems.is_empty() { "" } else { "/fail" },
                body,
            )
            .await?;
        }
        Ok(())
    }
    .await;
    let error = result.as_ref().err().map(|error: &ApiError| error.1);
    sqlx::query("UPDATE mimorii_connection SET last_attempt_at=clock_timestamp(),last_sent_at=CASE WHEN $1::text IS NULL AND enabled THEN clock_timestamp() ELSE last_sent_at END,last_error=$1,next_report_at=CASE WHEN $1::text IS NULL AND NOT enabled THEN 'infinity'::timestamptz ELSE clock_timestamp()+interval '60 seconds' END WHERE id")
        .bind(error).execute(&mut *tx).await?;
    tx.commit().await?;
    result
}

pub(super) async fn set_remote_enabled(base: &Url, token: &str, enabled: bool) -> ApiResult<()> {
    post(base, token, "/reporting", json!({"enabled":enabled})).await
}

async fn post(base: &Url, token: &str, suffix: &str, body: Value) -> ApiResult<()> {
    let (client, mut endpoint) = integrations::client(base.as_str(), true)
        .await
        .map_err(|_| ApiError(StatusCode::BAD_GATEWAY, "mimorii_unreachable"))?;
    let prefix = base.path().trim_end_matches('/');
    let prefix = prefix.strip_suffix("/api").unwrap_or(prefix);
    endpoint.set_path(&format!("{prefix}/api/heartbeats/{token}{suffix}"));
    let response = client
        .post(endpoint)
        .timeout(Duration::from_secs(10))
        .json(&body)
        .send()
        .await
        .map_err(|_| ApiError(StatusCode::BAD_GATEWAY, "mimorii_unreachable"))?;
    if matches!(response.status().as_u16(), 401 | 403 | 404) {
        return Err(ApiError(StatusCode::BAD_REQUEST, "mimorii_code_rejected"));
    }
    if response.status() != StatusCode::ACCEPTED {
        return Err(ApiError(StatusCode::BAD_GATEWAY, "mimorii_report_rejected"));
    }
    let body = integrations::response_json(response)
        .await
        .map_err(|_| ApiError(StatusCode::BAD_GATEWAY, "mimorii_report_rejected"))?;
    if body["accepted"] != true {
        return Err(ApiError(StatusCode::BAD_GATEWAY, "mimorii_report_rejected"));
    }
    Ok(())
}
