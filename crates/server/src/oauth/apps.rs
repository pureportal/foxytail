use super::{Authorization, revoke_agent_sessions};
use async_trait::async_trait;
use chrono::{DateTime, Utc};
use pureportal_api::oauth;
use pureportal_auth::{AppSignIn, ConnectedApp, ConnectedAppKind};
use sqlx::PgPool;
use std::sync::Arc;
use time::OffsetDateTime;
use uuid::Uuid;

pub(crate) struct ConnectedApps {
    pub(crate) authorization: Arc<Authorization>,
    pub(crate) db: PgPool,
}

fn utc(at: OffsetDateTime) -> DateTime<Utc> {
    DateTime::from_timestamp(at.unix_timestamp(), at.nanosecond()).unwrap_or_default()
}

#[async_trait]
impl pureportal_auth::ConnectedApps for ConnectedApps {
    async fn connected_apps(&self, user_id: Uuid) -> anyhow::Result<Vec<ConnectedApp>> {
        let apps = self
            .authorization
            .connected_apps(&user_id.to_string())
            .await?;
        Ok(apps
            .into_iter()
            .map(|app| ConnectedApp {
                kind: match app.kind {
                    oauth::ConnectedAppKind::Oauth => ConnectedAppKind::Oauth,
                    oauth::ConnectedAppKind::PersonalAccessToken => {
                        ConnectedAppKind::PersonalAccessToken
                    }
                },
                id: app.id,
                name: app.name,
                scopes: app
                    .scopes
                    .iter()
                    .map(|scope| scope.as_str().to_owned())
                    .collect(),
                created_at: utc(app.created_at),
                last_used_at: app.last_used_at.map(utc),
            })
            .collect())
    }

    async fn app_sign_ins(&self, user_id: Uuid) -> anyhow::Result<Vec<AppSignIn>> {
        let sign_ins = self
            .authorization
            .app_sign_ins(&user_id.to_string())
            .await?;
        Ok(sign_ins
            .into_iter()
            .map(|sign_in| AppSignIn {
                id: sign_in.id,
                name: sign_in.name,
                created_at: utc(sign_in.created_at),
                last_used_at: sign_in.last_used_at.map(utc),
            })
            .collect())
    }

    async fn revoke_connected_app(
        &self,
        user_id: Uuid,
        kind: ConnectedAppKind,
        id: &str,
    ) -> anyhow::Result<bool> {
        let kind = match kind {
            ConnectedAppKind::Oauth => oauth::ConnectedAppKind::Oauth,
            ConnectedAppKind::PersonalAccessToken => oauth::ConnectedAppKind::PersonalAccessToken,
        };
        let revoked = self
            .authorization
            .revoke_connected_app(&user_id.to_string(), kind, id)
            .await?;
        if revoked {
            revoke_agent_sessions(&self.db, Some(id), user_id).await?;
        }
        Ok(revoked)
    }
}
