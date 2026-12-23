use super::{Authorization, revoke_agent_sessions, tokens::AccessScope, trust::Trust};
use crate::{
    AppState, auth,
    error::{ApiError, ApiResult},
};
use async_trait::async_trait;
use axum::{
    Json,
    extract::{Query, State},
    http::HeaderMap,
};
use chrono::{DateTime, Utc};
use pureportal_api::{cursor::Page, oauth};
use pureportal_auth::{AppSignIn, ConnectedApp, ConnectedAppKind};
use serde::Serialize;
use sqlx::PgPool;
use std::{collections::HashMap, sync::Arc};
use time::OffsetDateTime;
use utoipa::ToSchema;
use uuid::Uuid;

pub(crate) struct ConnectedApps {
    pub(crate) authorization: Arc<Authorization>,
    pub(crate) db: PgPool,
}

async fn tool_calls(db: &PgPool, user_id: Uuid) -> sqlx::Result<HashMap<String, i64>> {
    let counts: Vec<(String, i64)> = sqlx::query_as("SELECT grant_id,count(*) FROM tool_call_audit WHERE user_id=$1 AND grant_id IS NOT NULL AND at>clock_timestamp()-interval '30 days' GROUP BY grant_id")
        .bind(user_id)
        .fetch_all(db)
        .await?;
    Ok(counts.into_iter().collect())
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
        let calls = tool_calls(&self.db, user_id).await?;
        Ok(apps
            .into_iter()
            .map(|app| ConnectedApp {
                tool_calls: calls.get(&app.id).map_or(0, |count| count.unsigned_abs()),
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

#[derive(Serialize, ToSchema)]
#[schema(as = ConnectedAppKind)]
#[serde(rename_all = "snake_case")]
pub enum AppKind {
    Oauth,
    PersonalAccessToken,
}

#[derive(Serialize, ToSchema)]
#[schema(as = ConnectedApp, rename_all = "camelCase")]
pub struct App {
    pub kind: AppKind,
    pub id: String,
    pub name: String,
    pub trust: Option<Trust>,
    pub scopes: Vec<AccessScope>,
    pub created_at: DateTime<Utc>,
    pub last_used_at: Option<DateTime<Utc>>,
    pub tool_calls: i64,
}

#[utoipa::path(
    get,
    path = "/connected-apps",
    operation_id = "list_connected_apps",
    tag = "access-tokens",
    summary = "List connected apps",
    description = "Lists the caller's connected apps and access tokens with who published them and how many tool calls they made in the last 30 days.",
    params(crate::api::Pagination),
    responses((status = 200, description = "OK", body = Page<App>)),
    extensions(("x-pureportal" = json!({"mcp": "excluded", "area": "household", "reason": "The account owner reviews connected apps in settings"})))
)]
pub async fn list(
    State(state): State<AppState>,
    headers: HeaderMap,
    Query(page): Query<crate::api::Pagination>,
) -> ApiResult<Json<Page<App>>> {
    let identity = auth::authenticate(&state, &headers).await?;
    identity.require_grown_up()?;
    let apps = state
        .oauth
        .connected_apps(&identity.account_id.to_string())
        .await
        .map_err(|error| ApiError(error.status, error.code))?;
    let calls = tool_calls(&state.db, identity.account_id).await?;
    let apps = apps
        .into_iter()
        .map(|app| App {
            tool_calls: calls.get(&app.id).copied().unwrap_or_default(),
            kind: match app.kind {
                oauth::ConnectedAppKind::Oauth => AppKind::Oauth,
                oauth::ConnectedAppKind::PersonalAccessToken => AppKind::PersonalAccessToken,
            },
            id: app.id,
            name: app.name,
            trust: app.trust.map(Trust::from),
            scopes: app.scopes.into_iter().map(AccessScope::from).collect(),
            created_at: utc(app.created_at),
            last_used_at: app.last_used_at.map(utc),
        })
        .collect();
    Ok(Json(page.apply(apps, |app| app.id.clone())?))
}
