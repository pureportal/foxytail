use pureportal_api::{
    api::BoxFuture,
    mcp::{AuditEvent, AuditOutcome, AuditSink},
};
use sqlx::PgPool;
use uuid::Uuid;

pub(super) struct ToolCallAudit(pub(super) PgPool);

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
            let outcome = match event.outcome {
                AuditOutcome::Success => "success",
                AuditOutcome::Error => "error",
                AuditOutcome::InputRequired => "input_required",
                AuditOutcome::Task => "task",
            };
            let recorded = sqlx::query("INSERT INTO tool_call_audit(at,user_id,tenant_id,grant_id,client_id,tool,operation,write,outcome,code,entity_ids,request_id,script) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13)")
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
                .execute(&self.0)
                .await;
            if let Err(error) = recorded {
                tracing::error!(error = %error, error_code = "tool_audit_failed", "Tool call audit failed");
            }
        })
    }
}
