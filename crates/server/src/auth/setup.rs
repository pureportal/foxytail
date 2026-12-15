use crate::AppState;
use anyhow::Context;

pub async fn announce(state: &AppState) -> anyhow::Result<()> {
    if let Some(token) = state.auth.issue_setup_token().await? {
        let mut link = state
            .config
            .public_url
            .clone()
            .context("MEDIA_PUBLIC_BASE_URL is required")?;
        link.set_fragment(Some(&format!("token={token}")));
        tracing::warn!(
            setup_link = %link,
            "No account exists yet. Open this link within 24 hours to create the owner account"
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
