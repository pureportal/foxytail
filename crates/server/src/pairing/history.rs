use crate::{
    AppState, auth,
    error::{ApiError, ApiResult},
};
use axum::{
    Json,
    extract::{Query, State},
    http::{HeaderMap, StatusCode},
};
use chrono::{DateTime, Utc};
use pureportal_api::cursor::{Page, page_of};
use serde::{Deserialize, Serialize};
use std::time::Duration;
use uuid::Uuid;

#[derive(Serialize, Deserialize, utoipa::ToSchema)]
#[serde(rename_all = "snake_case")]
pub enum PairingEventKind {
    Started,
    Approved,
    Denied,
    Issued,
    Cancelled,
    Expired,
}

#[derive(Serialize, Deserialize, utoipa::ToSchema)]
#[schema(rename_all = "camelCase")]
pub struct PairingEvent {
    pub id: String,
    pub pairing_id: Uuid,
    pub event: PairingEventKind,
    pub device_name: String,
    pub account_name: Option<String>,
    pub profile_name: Option<String>,
    pub actor_name: Option<String>,
    pub actor_profile_name: Option<String>,
    pub occurred_at: DateTime<Utc>,
}

#[utoipa::path(
    get,
    path = "/pairing-events",
    operation_id = "list_pairing_events",
    tag = "pairing",
    summary = "List device sign-ins",
    description = "Lists recent device pairings, sign-ins and sign-outs, newest first. Administrators only.",
    params(crate::api::Pagination),
    responses((status = 200, description = "OK", body = Page<PairingEvent>)),
    extensions(("x-pureportal" = json!({"mcp": "catalog", "area": "household", "synonyms": ["security log", "sign-in history"]})))
)]
pub async fn list(
    State(state): State<AppState>,
    headers: HeaderMap,
    Query(page): Query<crate::api::Pagination>,
) -> ApiResult<Json<Page<PairingEvent>>> {
    let identity = auth::authenticate(&state, &headers).await?;
    let limit = crate::api::limit(page.limit)?;
    let before: Option<i64> = crate::api::cursor(page.cursor.as_deref())?;
    let mut tx = state.db.begin().await?;
    let current = auth::session_identity(&mut tx, identity.session_id, identity.profile_id).await?;
    current.require_admin()?;
    if current.permissions_version != identity.permissions_version {
        return Err(ApiError(StatusCode::CONFLICT, "session_changed"));
    }
    let rows: Vec<(i64, sqlx::types::Json<PairingEvent>)> = sqlx::query_as("SELECT id,jsonb_build_object('id',id::text,'pairing_id',pairing_id,'event',event,'device_name',device_name,'account_name',account_name,'profile_name',profile_name,'actor_name',actor_name,'actor_profile_name',actor_profile_name,'occurred_at',occurred_at) FROM pairing_events WHERE ($1::bigint IS NULL OR id<$1) ORDER BY id DESC LIMIT $2")
        .bind(before).bind(limit as i64 + 1).fetch_all(&mut *tx).await?;
    tx.commit().await?;
    let page = page_of(rows, limit, |(id, _)| *id);
    Ok(Json(Page {
        items: page.items.into_iter().map(|(_, event)| event.0).collect(),
        next_cursor: page.next_cursor,
    }))
}

pub async fn expire(state: &AppState) -> anyhow::Result<()> {
    sqlx::query("WITH due AS (SELECT id FROM pairing WHERE status IN ('pending','approved') AND expires_at<=clock_timestamp() ORDER BY expires_at,id LIMIT 200 FOR UPDATE SKIP LOCKED) UPDATE pairing p SET status='expired',actor_profile_id=NULL FROM due WHERE p.id=due.id").execute(&state.db).await?;
    Ok(())
}

pub async fn run(state: &AppState) -> anyhow::Result<()> {
    let mut timer = tokio::time::interval(Duration::from_secs(60));
    timer.set_missed_tick_behavior(tokio::time::MissedTickBehavior::Skip);
    loop {
        timer.tick().await;
        if let Err(error) = expire(state).await {
            tracing::warn!(error_code = "pairing_expiry_unavailable", cause = %error, "Pairing expiry deferred");
        }
    }
}
