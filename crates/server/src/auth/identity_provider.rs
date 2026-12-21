use super::accounts::{self, AccountInput};
use crate::{config::Config, oauth};
use anyhow::{Context, Result, ensure};
use async_trait::async_trait;
use pureportal_auth::{
    AnomalySignal, Auth, AuthHooks, AuthMethods, AuthOptions, AuthUser, DeletionVeto,
    InstanceAdmins, LegalVersions, PurePortalFederation, SessionsRevoked, UserSource, mail::Theme,
};
use sqlx::PgPool;
use std::sync::Arc;
use uuid::Uuid;

pub const SESSION_COOKIE: &str = "__Host-foxytail_session";
const SLUG: &str = "foxytail";
const LEGAL_VERSION: &str = "2026-12";
const PROFILE_NAME_LIMIT: usize = 64;
const MAINTENANCE_INTERVAL: std::time::Duration = std::time::Duration::from_secs(3600);

pub(crate) fn build(
    config: &Config,
    db: PgPool,
    authorization: Arc<oauth::Authorization>,
) -> Result<Auth> {
    let origin = config
        .public_url
        .as_ref()
        .context("MEDIA_PUBLIC_BASE_URL is required")?;
    let public_origin = origin.origin().ascii_serialization();
    let mut options = AuthOptions::new(
        "Foxytail".into(),
        SLUG.into(),
        public_origin.clone(),
        hex::encode(config.master_key),
        LegalVersions {
            terms: LEGAL_VERSION.into(),
            privacy: LEGAL_VERSION.into(),
        },
        Theme {
            logo_url: Some(format!("{public_origin}/brand/foxytail.svg")),
            accent: "#f0b884".into(),
            foreground: "#f2f2f0".into(),
            background: "#0f1012".into(),
            radius: "12px".into(),
            font_family: "system-ui, sans-serif".into(),
        },
    )?;
    options.methods = AuthMethods {
        passkey: origin.scheme() == "https" || origin.host_str() == Some("localhost"),
        email: true,
        password: true,
    };
    options.usernames = true;
    if !config.password_breach_check {
        options.breach_check = None;
    }
    options.federation.pureportal = Some(PurePortalFederation {
        issuer: config.account_url.clone(),
        ..PurePortalFederation::instance()
    });
    options.hooks = Arc::new(AccountHooks {
        db: db.clone(),
        authorization: authorization.clone(),
    });
    options.connected_apps = Some(Arc::new(oauth::ConnectedApps {
        authorization,
        db: db.clone(),
    }));
    options.instance_admins = Some(Arc::new(Administrators { db: db.clone() }));
    Auth::new(db, options)
}

struct Administrators {
    db: PgPool,
}

#[async_trait]
impl InstanceAdmins for Administrators {
    async fn is_instance_admin(&self, user: &AuthUser) -> Result<bool> {
        Ok(
            sqlx::query_scalar::<_, bool>("SELECT admin FROM accounts WHERE id=$1")
                .bind(user.id)
                .fetch_optional(&self.db)
                .await?
                .unwrap_or(false),
        )
    }
}

pub async fn maintain(state: crate::AppState) {
    let mut timer = tokio::time::interval(MAINTENANCE_INTERVAL);
    timer.set_missed_tick_behavior(tokio::time::MissedTickBehavior::Skip);
    loop {
        timer.tick().await;
        if let Err(error) = maintenance(&state).await {
            tracing::warn!(error = %error, error_code = "identity_maintenance_failed", "Identity maintenance failed");
        }
    }
}

async fn maintenance(state: &crate::AppState) -> anyhow::Result<()> {
    state.auth.maintain().await?;
    sqlx::query("DELETE FROM authorization_codes WHERE expires_at<=clock_timestamp()")
        .execute(&state.db)
        .await?;
    state.oauth.cleanup().await?;
    sqlx::query("DELETE FROM tool_call_audit WHERE at<clock_timestamp()-interval '30 days'")
        .execute(&state.db)
        .await?;
    Ok(())
}

struct AccountHooks {
    db: PgPool,
    authorization: Arc<oauth::Authorization>,
}

fn ends_device_grants(reason: &str) -> bool {
    !matches!(reason, "sign_out" | "user")
}

fn profile_name(user: &AuthUser) -> String {
    let name = user
        .display_name
        .as_deref()
        .map(str::trim)
        .filter(|name| !name.is_empty())
        .or_else(|| {
            user.email
                .as_deref()
                .and_then(|email| email.split('@').next())
        })
        .unwrap_or("Foxytail");
    name.chars().take(PROFILE_NAME_LIMIT).collect()
}

#[async_trait]
impl AuthHooks for AccountHooks {
    async fn user_created(&self, user: &AuthUser, _source: UserSource) -> Result<()> {
        let mut tx = self.db.begin().await?;
        accounts::insert_member(
            &mut tx,
            user.id,
            &AccountInput {
                name: profile_name(user),
                adult: true,
                admin: false,
                child: false,
                birth_year: None,
                rating_offset: 0,
            },
        )
        .await
        .map_err(|error| anyhow::anyhow!(error.1))?;
        tx.commit().await?;
        Ok(())
    }

    async fn owner_created(&self, user: &AuthUser) -> Result<()> {
        let updated = sqlx::query("UPDATE accounts SET admin=true WHERE id=$1")
            .bind(user.id)
            .execute(&self.db)
            .await?
            .rows_affected();
        ensure!(updated == 1, "The owner account is missing");
        Ok(())
    }

    async fn user_deleting(&self, user: &AuthUser) -> Result<Option<DeletionVeto>> {
        let mut tx = self.db.begin().await?;
        let heir: Option<Uuid> = sqlx::query_scalar(
            "SELECT p.id FROM accounts a JOIN profiles p ON p.account_id=a.id WHERE a.admin AND a.id<>$1 ORDER BY a.created_at,a.id LIMIT 1",
        )
        .bind(user.id)
        .fetch_optional(&mut *tx)
        .await?;
        let Some(heir) = heir else {
            return Ok(Some(DeletionVeto {
                blocked_by: "last_administrator".into(),
            }));
        };
        accounts::release(&mut tx, user.id, heir, true)
            .await
            .map_err(|error| anyhow::anyhow!(error.1))?;
        tx.commit().await?;
        Ok(None)
    }

    async fn sessions_revoked(&self, event: &SessionsRevoked) -> Result<()> {
        let mut tx = self.db.begin().await?;
        sqlx::query("UPDATE playback_sessions ps SET cancelled=true FROM sessions s WHERE s.id=ps.session_id AND s.account_id=$1 AND (s.auth_session=ANY($2) OR ($3 AND s.device AND NOT s.revoked))")
            .bind(event.user_id)
            .bind(&event.session_ids)
            .bind(ends_device_grants(&event.reason))
            .execute(&mut *tx)
            .await?;
        sqlx::query("UPDATE sessions SET revoked=true,unlocked_until=NULL WHERE account_id=$1 AND (auth_session=ANY($2) OR ($3 AND device AND NOT revoked))")
            .bind(event.user_id)
            .bind(&event.session_ids)
            .bind(ends_device_grants(&event.reason))
            .execute(&mut *tx)
            .await?;
        tx.commit().await?;
        Ok(())
    }

    async fn revoke_grants(&self, user_id: Uuid, _organization_id: Option<Uuid>) -> Result<()> {
        self.authorization
            .revoke_user(&user_id.to_string(), None)
            .await?;
        oauth::revoke_agent_sessions(&self.db, None, user_id).await?;
        Ok(())
    }

    async fn anomaly_detected(&self, signal: &AnomalySignal) -> Result<()> {
        tracing::warn!(signal = %serde_json::to_string(signal)?, "Unusual sign-in activity");
        Ok(())
    }
}
