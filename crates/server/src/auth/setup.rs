use crate::{AppState, error::ApiResult};
use anyhow::Context;
use axum::{Json, extract::State};
use serde::Serialize;

#[derive(Serialize, utoipa::ToSchema)]
pub struct SetupStatus {
    pub required: bool,
}

#[utoipa::path(get, path = "/api/v1/setup", operation_id = "setup_status", tag = "auth", responses((status = 200, body = SetupStatus), (status = "default", body = crate::api::models::Error)), security(()))]
pub async fn status(State(state): State<AppState>) -> ApiResult<Json<SetupStatus>> {
    let exists: bool = sqlx::query_scalar("SELECT EXISTS(SELECT 1 FROM users)")
        .fetch_one(&state.db)
        .await?;
    Ok(Json(SetupStatus { required: !exists }))
}

pub async fn announce(state: &AppState) -> anyhow::Result<()> {
    if let Some(token) = state.auth.issue_setup_token().await? {
        let origin = state
            .config
            .public_url
            .as_ref()
            .map(|url| url.origin().ascii_serialization())
            .unwrap_or_default();
        tracing::warn!(
            setup_token = %token,
            "No account exists yet. Open {origin}/setup and enter this setup token to create the owner account; it is valid for 24 hours"
        );
    }
    Ok(())
}

pub async fn recovery_link(
    state: &AppState,
    email: &str,
    account: Option<&str>,
) -> anyhow::Result<String> {
    let mut link = state
        .config
        .public_url
        .as_ref()
        .context("MEDIA_PUBLIC_BASE_URL is required")?
        .join("/auth-action")?;
    let email = pureportal_auth::password::normalize_email(email)
        .ok_or_else(|| anyhow::anyhow!("Enter a valid email address"))?;
    if let Some(account) = account {
        let assigned = sqlx::query("UPDATE users u SET email=$1,updated_at=clock_timestamp() FROM profiles p WHERE p.account_id=u.id AND p.name=$2 AND u.email IS NULL")
            .bind(&email)
            .bind(account)
            .execute(&state.db)
            .await?
            .rows_affected();
        anyhow::ensure!(
            assigned == 1,
            "No account named {account} is waiting for an email address"
        );
    }
    let token = state
        .auth
        .issue_recovery_token(&email)
        .await?
        .ok_or_else(|| anyhow::anyhow!("No active account uses {email}"))?;
    link.set_fragment(Some(
        &url::form_urlencoded::Serializer::new(String::new())
            .append_pair("action", "recover")
            .append_pair("token", &token)
            .finish(),
    ));
    Ok(link.into())
}
