use crate::{
    AppState,
    error::{ApiError, ApiResult},
    security,
};
use axum::{
    extract::{Request, State},
    http::{HeaderValue, StatusCode, header},
    middleware::Next,
    response::{IntoResponse, Response},
};
use pureportal_api::{
    actor::{Actor, ActorVia},
    api::RequestContext,
};
use sqlx::PgPool;
use std::sync::LazyLock;
use uuid::Uuid;

static AGENT_SECRET: LazyLock<String> = LazyLock::new(security::token);

pub(crate) async fn bridge(
    State(state): State<AppState>,
    mut request: Request,
    next: Next,
) -> Response {
    let actor = request
        .extensions()
        .get::<RequestContext>()
        .and_then(|context| context.actor.clone())
        .filter(|actor| {
            matches!(
                actor.via,
                ActorVia::Oauth | ActorVia::PersonalAccessToken | ActorVia::Mcp
            )
        });
    if let Some(actor) = actor {
        let credential = match session_token(&state.db, &actor).await {
            Ok(token) => HeaderValue::from_str(&format!("Bearer {token}"))
                .map_err(|_| ApiError(StatusCode::INTERNAL_SERVER_ERROR, "agent_session_failed")),
            Err(error) => Err(error),
        };
        match credential {
            Ok(credential) => {
                let headers = request.headers_mut();
                headers.remove(header::COOKIE);
                headers.insert(header::AUTHORIZATION, credential);
            }
            Err(error) => return error.into_response(),
        }
    }
    next.run(request).await
}

async fn session_token(db: &PgPool, actor: &Actor) -> ApiResult<String> {
    let unauthorized = || ApiError(StatusCode::UNAUTHORIZED, "sign_in_required");
    let grant = actor.grant_id.as_deref().ok_or_else(unauthorized)?;
    let account: Uuid = actor.user_id.parse().map_err(|_| unauthorized())?;
    let token = security::digest(&format!("{}:{grant}", *AGENT_SECRET));
    sqlx::query("INSERT INTO sessions(id,account_id,profile_id,token_hash,csrf,device_name,device,administration,expires_at,access_expires_at,agent_grant) SELECT $1,a.id,p.id,$2,$3,'Agent',false,true,now()+interval '1 hour',now()+interval '1 hour',$4 FROM accounts a JOIN profiles p ON p.account_id=a.id WHERE a.id=$5 ON CONFLICT (agent_grant) DO UPDATE SET token_hash=EXCLUDED.token_hash,expires_at=EXCLUDED.expires_at,access_expires_at=EXCLUDED.access_expires_at WHERE sessions.token_hash<>EXCLUDED.token_hash OR sessions.access_expires_at<now()+interval '50 minutes'")
        .bind(Uuid::new_v4())
        .bind(security::digest(&token))
        .bind(security::token())
        .bind(grant)
        .bind(account)
        .execute(db)
        .await?;
    Ok(token)
}

pub(crate) async fn revoke_agent_sessions(
    db: &PgPool,
    grant: Option<&str>,
    account: Uuid,
) -> sqlx::Result<()> {
    sqlx::query("UPDATE sessions SET revoked=true WHERE account_id=$1 AND agent_grant IS NOT NULL AND ($2::text IS NULL OR agent_grant=$2)")
        .bind(account)
        .bind(grant)
        .execute(db)
        .await?;
    Ok(())
}
