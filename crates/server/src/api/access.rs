use crate::{AppState, config::Config, oauth::Authorization, security};
use axum::http::HeaderMap;
use pureportal_api::{
    actor::{Principal, PrincipalKind},
    api::{Audience, Authenticator, BoxFuture, Challenge, SessionUser, Sessions},
    scope::ALL_SCOPES,
};
use pureportal_auth::ClientInfo;
use sqlx::PgPool;
use uuid::Uuid;

pub(crate) struct Access {
    db: PgPool,
    auth: pureportal_auth::Auth,
    config: std::sync::Arc<Config>,
    authorization: std::sync::Arc<Authorization>,
}

impl Access {
    pub(crate) fn new(state: &AppState) -> Self {
        Self {
            db: state.db.clone(),
            auth: state.auth.clone(),
            config: state.config.clone(),
            authorization: state.oauth.clone(),
        }
    }

    async fn device(&self, token: &str) -> Option<Principal> {
        let session: Option<(Uuid, Uuid, Option<String>)> = sqlx::query_as(
            "SELECT id,account_id,client_id FROM sessions WHERE token_hash=$1 AND NOT revoked AND expires_at>now()",
        )
        .bind(security::digest(token))
        .fetch_optional(&self.db)
        .await
        .inspect_err(|error| tracing::error!(error = %error, "Device session lookup failed"))
        .ok()?;
        let (session, account, client) = session?;
        Some(Principal {
            kind: PrincipalKind::FirstParty,
            user_id: account.to_string(),
            tenant_id: None,
            scopes: ALL_SCOPES.to_vec(),
            grant_id: session.to_string(),
            client_id: client,
        })
    }
}

impl Authenticator for Access {
    fn verify<'a>(
        &'a self,
        token: &'a str,
        audience: Audience,
    ) -> BoxFuture<'a, Option<Principal>> {
        Box::pin(async move {
            if let Some(principal) = self.authorization.verify(token, audience).await {
                return Some(principal);
            }
            match audience {
                Audience::Api => self.device(token).await,
                Audience::Mcp => None,
            }
        })
    }

    fn challenge(&self, challenge: Challenge<'_>) -> String {
        self.authorization.challenge(challenge)
    }
}

impl Sessions for Access {
    fn user<'a>(&'a self, headers: &'a HeaderMap) -> BoxFuture<'a, Option<SessionUser>> {
        Box::pin(async move {
            let signed_in = self
                .auth
                .signed_in(headers, &ClientInfo::default())
                .await
                .inspect_err(
                    |error| tracing::error!(error = %error, "Account session lookup failed"),
                )
                .ok()??;
            Some(SessionUser {
                user_id: signed_in.user.id.to_string(),
                tenant_id: None,
            })
        })
    }

    fn accepts_origin(&self, origin: &str) -> bool {
        self.config.allows_client_origin(origin)
    }
}
