use crate::{AppState, auth, error::ApiResult};
use axum::{
    Json,
    extract::{Path, Query, State},
    http::HeaderMap,
};
use chrono::{DateTime, Utc};
use pureportal_api::{
    api::BoxFuture,
    cursor::{Page, page_of},
    mcp::{ActivityWindow, AuditAlert, AuditEvent, AuditOutcome, AuditSink, GrantActivity},
};
use serde::{Deserialize, Serialize};
use sqlx::PgPool;
use uuid::Uuid;

pub(super) struct ToolCallAudit(pub(super) PgPool);

impl ToolCallAudit {
    async fn alerts(&self, grant: &str, event: &AuditEvent) -> sqlx::Result<Vec<AuditAlert>> {
        let window = ActivityWindow::before(event.at);
        let (tool_seen, calls_last_day, calls_prior_week, writes_last_day, writes_prior_week): (
            bool,
            i64,
            i64,
            i64,
            i64,
        ) = sqlx::query_as("SELECT COALESCE(bool_or(tool=$2),false),count(*) FILTER (WHERE at>$3),count(*) FILTER (WHERE at<=$3 AND at>$4),count(*) FILTER (WHERE write AND at>$3),count(*) FILTER (WHERE write AND at<=$3 AND at>$4) FROM tool_call_audit WHERE grant_id=$1")
            .bind(grant)
            .bind(&event.tool)
            .bind(window.day_start)
            .bind(window.week_start)
            .fetch_one(&self.0)
            .await?;
        Ok(GrantActivity {
            tool_seen,
            calls_last_day: calls_last_day as u64,
            calls_prior_week: calls_prior_week as u64,
            writes_last_day: writes_last_day as u64,
            writes_prior_week: writes_prior_week as u64,
        }
        .alerts(event.write))
    }
}

impl AuditSink for ToolCallAudit {
    fn record(&self, event: AuditEvent) -> BoxFuture<'_, ()> {
        Box::pin(async move {
            let Ok(user) = event.user_id.parse::<Uuid>() else {
                tracing::error!(
                    error_code = "tool_audit_user",
                    "Tool call audit has no account"
                );
                return;
            };
            let alerts = match event.grant_id.as_deref() {
                Some(grant) => self.alerts(grant, &event).await.unwrap_or_else(|error| {
                    tracing::error!(error = %error, error_code = "tool_audit_alerts_failed", "Tool call alerts failed");
                    Vec::new()
                }),
                None => Vec::new(),
            };
            let alert_names: Vec<&str> = alerts.iter().map(|alert| alert.as_str()).collect();
            for alert in &alert_names {
                tracing::warn!(
                    error_code = "agent_activity_alert",
                    alert,
                    tool = %event.tool,
                    grant = event.grant_id.as_deref().unwrap_or_default(),
                    "Unusual agent activity"
                );
            }
            let outcome = match event.outcome {
                AuditOutcome::Success => "success",
                AuditOutcome::Error => "error",
                AuditOutcome::InputRequired => "input_required",
                AuditOutcome::Task => "task",
            };
            let recorded = sqlx::query("INSERT INTO tool_call_audit(at,user_id,tenant_id,grant_id,client_id,tool,operation,write,outcome,code,entity_ids,request_id,script,alerts) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14)")
                .bind(event.at)
                .bind(user)
                .bind(event.tenant_id)
                .bind(event.grant_id)
                .bind(event.client_id)
                .bind(event.tool)
                .bind(event.operation)
                .bind(event.write)
                .bind(outcome)
                .bind(event.code)
                .bind(event.entity_ids)
                .bind(event.request_id)
                .bind(event.script)
                .bind(&alert_names)
                .execute(&self.0)
                .await;
            if let Err(error) = recorded {
                tracing::error!(error = %error, error_code = "tool_audit_failed", "Tool call audit failed");
            }
        })
    }
}

#[derive(Serialize, Deserialize, utoipa::ToSchema)]
#[serde(rename_all = "snake_case")]
pub enum AuditRecordOutcome {
    Success,
    Error,
    InputRequired,
    Task,
}

#[derive(Serialize, Deserialize, utoipa::ToSchema)]
#[serde(rename_all = "snake_case")]
pub enum AuditRecordAlert {
    FirstCall,
    CallSpike,
    WriteSpike,
}

#[derive(Serialize, Deserialize, utoipa::ToSchema)]
#[schema(rename_all = "camelCase")]
pub struct AuditRecord {
    pub id: String,
    pub at: DateTime<Utc>,
    pub tool: String,
    pub operation: Option<String>,
    pub write: bool,
    pub outcome: AuditRecordOutcome,
    pub code: Option<String>,
    pub entity_ids: Vec<String>,
    pub alerts: Vec<AuditRecordAlert>,
}

#[utoipa::path(
    get,
    path = "/connected-apps/{id}/audit-records",
    operation_id = "list_connected_app_audit_records",
    tag = "access-tokens",
    summary = "List a connected app's tool calls",
    description = "Lists the tool calls of one of the caller's connected apps or access tokens from the last 30 days, newest first, with the alerts they raised.",
    params(("id" = String, Path, max_length = 200), crate::api::Pagination),
    responses((status = 200, description = "OK", body = Page<AuditRecord>)),
    extensions(("x-pureportal" = json!({"mcp": "excluded", "area": "household", "reason": "The account owner reviews agent activity in settings"})))
)]
pub async fn list(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(id): Path<String>,
    Query(page): Query<crate::api::Pagination>,
) -> ApiResult<Json<Page<AuditRecord>>> {
    let identity = auth::authenticate(&state, &headers).await?;
    identity.require_grown_up()?;
    let limit = crate::api::limit(page.limit)?;
    let before: Option<i64> = crate::api::cursor(page.cursor.as_deref())?;
    let rows: Vec<(i64, sqlx::types::Json<AuditRecord>)> = sqlx::query_as("SELECT id,jsonb_build_object('id',id::text,'at',at,'tool',tool,'operation',operation,'write',write,'outcome',outcome,'code',code,'entity_ids',to_jsonb(entity_ids),'alerts',to_jsonb(alerts)) FROM tool_call_audit WHERE grant_id=$1 AND user_id=$2 AND ($3::bigint IS NULL OR id<$3) ORDER BY id DESC LIMIT $4")
        .bind(id)
        .bind(identity.account_id)
        .bind(before)
        .bind(limit as i64 + 1)
        .fetch_all(&state.db)
        .await?;
    let page = page_of(rows, limit, |(id, _)| *id);
    Ok(Json(Page {
        items: page.items.into_iter().map(|(_, record)| record.0).collect(),
        next_cursor: page.next_cursor,
    }))
}
