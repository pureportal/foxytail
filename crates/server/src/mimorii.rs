mod collection;
pub mod metrics;
mod operations;
mod reporting;
pub use metrics::ReportingPolicy;
#[cfg(test)]
mod tests;

use crate::{
    AppState, auth,
    error::{ApiError, ApiResult},
    security,
};
use axum::{
    Json,
    extract::State,
    http::{HeaderMap, StatusCode},
};
use chrono::{DateTime, Utc};
use serde::{Deserialize, Serialize};
use url::Url;

pub const DEFAULT_URL: &str = "https://mimorii.app";
pub use reporting::run;

#[derive(Deserialize, utoipa::ToSchema)]
#[schema(rename_all = "camelCase")]
#[serde(deny_unknown_fields)]
pub struct Enrollment {
    #[schema(max_length = 2048)]
    pub base_url: Option<String>,
    #[schema(max_length = 128)]
    pub enrollment_code: String,
    #[serde(default)]
    pub policy: ReportingPolicy,
}

#[derive(Serialize, sqlx::FromRow, utoipa::ToSchema)]
#[schema(rename_all = "camelCase")]
pub struct ConnectionStatus {
    pub connected: bool,
    pub base_url: String,
    pub last_attempt_at: Option<DateTime<Utc>>,
    pub last_sent_at: Option<DateTime<Utc>>,
    pub last_error: Option<String>,
    pub enabled: bool,
    pub report_problems: bool,
    pub metrics: Vec<String>,
    #[sqlx(skip)]
    pub available_metrics: Vec<metrics::MetricDefinition>,
}

fn server_url(value: &str) -> ApiResult<Url> {
    let invalid = || ApiError(StatusCode::BAD_REQUEST, "mimorii_invalid_url");
    let mut url = Url::parse(value.trim()).map_err(|_| invalid())?;
    let local = matches!(url.host_str(), Some("localhost" | "127.0.0.1" | "[::1]"));
    if !(url.scheme() == "https" || (url.scheme() == "http" && local))
        || url.host_str().is_none()
        || !url.username().is_empty()
        || url.password().is_some()
        || url.query().is_some()
        || url.fragment().is_some()
    {
        return Err(invalid());
    }
    let path = url.path().trim_end_matches('/').to_owned();
    url.set_path(&path);
    Ok(url)
}

fn enrollment_token(value: &str) -> ApiResult<&str> {
    let token = value.trim();
    if token.strip_prefix("mim_hb_").is_none_or(|secret| {
        secret.len() != 43
            || !secret
                .bytes()
                .all(|c| c.is_ascii_alphanumeric() || c == b'-' || c == b'_')
    }) {
        return Err(ApiError(StatusCode::BAD_REQUEST, "mimorii_invalid_code"));
    }
    Ok(token)
}

#[utoipa::path(
    get,
    path = "/settings/mimorii",
    operation_id = "get_mimorii_connection",
    tag = "monitoring",
    summary = "Get the Mimorii connection",
    description = "Shows whether the server reports its health to Mimorii and what it shares.",
    responses((status = 200, description = "OK", body = ConnectionStatus)),
    extensions(("x-pureportal" = json!({"mcp": "catalog", "area": "server"})))
)]
pub async fn inspect(
    State(state): State<AppState>,
    headers: HeaderMap,
) -> ApiResult<Json<ConnectionStatus>> {
    auth::authenticate(&state, &headers)
        .await?
        .require_admin()?;
    let saved = sqlx::query_as("SELECT true connected,base_url,last_attempt_at,last_sent_at,last_error,enabled,report_problems,metrics FROM mimorii_connection WHERE id")
        .fetch_optional(&state.db).await?;
    let mut status = saved.unwrap_or(ConnectionStatus {
        connected: false,
        base_url: DEFAULT_URL.into(),
        last_attempt_at: None,
        last_sent_at: None,
        last_error: None,
        enabled: false,
        report_problems: false,
        metrics: vec![],
        available_metrics: vec![],
    });
    status.available_metrics = metrics::definitions();
    Ok(Json(status))
}

#[utoipa::path(
    put,
    path = "/settings/mimorii",
    operation_id = "connect_mimorii",
    tag = "monitoring",
    summary = "Connect to Mimorii",
    description = "Connects the server to Mimorii with an enrolment code so it reports its health.",
    request_body=Enrollment,
    responses((status = 200, description = "OK", body = ConnectionStatus)),
    extensions(("x-pureportal" = json!({"mcp": "excluded", "area": "server", "reason": "Enrolment takes a code from Mimorii"})))
)]
pub async fn enroll(
    State(state): State<AppState>,
    headers: HeaderMap,
    Json(input): Json<Enrollment>,
) -> ApiResult<Json<ConnectionStatus>> {
    auth::authenticate(&state, &headers)
        .await?
        .require_settings()?;
    let base = server_url(input.base_url.as_deref().unwrap_or(DEFAULT_URL))?;
    input.policy.validate()?;
    let token = enrollment_token(&input.enrollment_code)?;
    let encrypted = security::encrypt(token, &state.config.master_key)
        .map_err(|_| ApiError(StatusCode::INTERNAL_SERVER_ERROR, "encryption_failed"))?;
    let mut tx = state.db.begin().await?;
    sqlx::query("SELECT pg_advisory_xact_lock(hashtext('mimorii:' || current_schema()))")
        .execute(&mut *tx)
        .await?;
    reporting::set_remote_enabled(&base, token, false).await?;
    sqlx::query("INSERT INTO mimorii_connection(id,base_url,encrypted_token,enabled,report_problems,metrics) VALUES(true,$1,$2,$3,$4,$5) ON CONFLICT(id) DO UPDATE SET base_url=EXCLUDED.base_url,encrypted_token=EXCLUDED.encrypted_token,enabled=EXCLUDED.enabled,report_problems=EXCLUDED.report_problems,metrics=EXCLUDED.metrics,last_attempt_at=NULL,last_sent_at=NULL,last_error=NULL,next_report_at=now()")
        .bind(base.as_str()).bind(encrypted).bind(input.policy.enabled).bind(input.policy.report_problems).bind(&input.policy.metrics).execute(&mut *tx).await?;
    tx.commit().await?;
    if let Err(error) = reporting::report_due(&state).await {
        tracing::warn!(
            error_code = error.1,
            "Mimorii settings saved; synchronization pending"
        );
    }
    inspect(State(state), headers).await
}

#[utoipa::path(
    patch,
    path = "/settings/mimorii",
    operation_id = "update_mimorii_reporting",
    tag = "monitoring",
    summary = "Change what is reported to Mimorii",
    description = "Sets which health data the server reports to Mimorii. Administrators with approved settings access only.",
    request_body=ReportingPolicy,
    responses((status = 200, description = "OK", body = ConnectionStatus)),
    extensions(("x-pureportal" = json!({"mcp": "excluded", "area": "server", "reason": "Server settings take the administrator's PIN or password"})))
)]
pub async fn preferences(
    State(state): State<AppState>,
    headers: HeaderMap,
    Json(policy): Json<ReportingPolicy>,
) -> ApiResult<Json<ConnectionStatus>> {
    auth::authenticate(&state, &headers)
        .await?
        .require_settings()?;
    policy.validate()?;
    let mut tx = state.db.begin().await?;
    sqlx::query("SELECT pg_advisory_xact_lock(hashtext('mimorii:' || current_schema()))")
        .execute(&mut *tx)
        .await?;
    let updated = sqlx::query("UPDATE mimorii_connection SET enabled=$1,report_problems=$2,metrics=$3,next_report_at=now() WHERE id")
        .bind(policy.enabled).bind(policy.report_problems).bind(&policy.metrics).execute(&mut *tx).await?;
    if updated.rows_affected() == 0 {
        return Err(ApiError(StatusCode::NOT_FOUND, "unavailable"));
    }
    tx.commit().await?;
    if let Err(error) = reporting::report_due(&state).await {
        tracing::warn!(
            error_code = error.1,
            "Mimorii settings saved; synchronization pending"
        );
    }
    inspect(State(state), headers).await
}

#[utoipa::path(
    delete,
    path = "/settings/mimorii",
    operation_id = "disconnect_mimorii",
    tag = "monitoring",
    summary = "Disconnect from Mimorii",
    description = "Stops reporting the server's health to Mimorii. Administrators with approved settings access only.",
    responses((status = 204, description = "No Content")),
    extensions(("x-pureportal" = json!({"mcp": "excluded", "area": "server", "reason": "Server settings take the administrator's PIN or password"})))
)]
pub async fn disconnect(
    State(state): State<AppState>,
    headers: HeaderMap,
) -> ApiResult<StatusCode> {
    auth::authenticate(&state, &headers)
        .await?
        .require_settings()?;
    let mut tx = state.db.begin().await?;
    sqlx::query("SELECT pg_advisory_xact_lock(hashtext('mimorii:' || current_schema()))")
        .execute(&mut *tx)
        .await?;
    let saved: Option<(String, String)> =
        sqlx::query_as("SELECT base_url,encrypted_token FROM mimorii_connection WHERE id")
            .fetch_optional(&mut *tx)
            .await?;
    if let Some((base, encrypted)) = saved {
        let token = security::decrypt(&encrypted, &state.config.master_key)
            .map_err(|_| ApiError(StatusCode::INTERNAL_SERVER_ERROR, "mimorii_invalid_code"))?;
        reporting::set_remote_enabled(&server_url(&base)?, &token, false).await?;
    }
    sqlx::query("DELETE FROM mimorii_connection")
        .execute(&mut *tx)
        .await?;
    tx.commit().await?;
    Ok(StatusCode::NO_CONTENT)
}
