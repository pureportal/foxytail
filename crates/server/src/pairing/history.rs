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
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};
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
pub struct PairingEvent {
    pub id: String,
    pub pairing_id: Uuid,
    pub event: PairingEventKind,
    pub device_name: String,
    pub account_name: Option<String>,
    pub profile_name: Option<String>,
    pub actor_name: Option<String>,
    pub actor_profile_name: Option<String>,
    pub administration: bool,
    pub occurred_at: DateTime<Utc>,
}

#[derive(Serialize, Deserialize, utoipa::ToSchema)]
pub struct PairingHistory {
    pub items: Vec<PairingEvent>,
    pub next_cursor: Option<String>,
}

#[derive(Deserialize, utoipa::IntoParams)]
#[into_params(parameter_in=Query)]
pub struct HistoryQuery {
    cursor: Option<String>,
}

#[utoipa::path(get,path="/api/v1/server/pairing-history",operation_id="pairing_history",tag="pairing",params(HistoryQuery),responses((status=200,body=PairingHistory),(status="default",body=crate::api::models::Error)),security(("bearer"=[]),("cookie"=[])))]
pub async fn list(
    State(state): State<AppState>,
    headers: HeaderMap,
    Query(query): Query<HistoryQuery>,
) -> ApiResult<Json<PairingHistory>> {
    let identity = auth::authenticate(&state, &headers).await?;
    let before = match query.cursor {
        None => None,
        Some(value) => Some(
            value
                .parse::<i64>()
                .ok()
                .filter(|number| *number > 0 && number.to_string() == value)
                .ok_or(ApiError(StatusCode::BAD_REQUEST, "invalid_cursor"))?,
        ),
    };
    let mut tx = state.db.begin().await?;
    let current = auth::session_identity(&mut tx, identity.session_id, identity.profile_id).await?;
    current.require_admin()?;
    if current.permissions_version != identity.permissions_version {
        return Err(ApiError(StatusCode::CONFLICT, "session_changed"));
    }
    let mut items:Vec<Value>=sqlx::query_scalar("SELECT jsonb_build_object('id',id::text,'pairing_id',pairing_id,'event',event,'device_name',device_name,'account_name',account_name,'profile_name',profile_name,'actor_name',actor_name,'actor_profile_name',actor_profile_name,'administration',administration,'occurred_at',occurred_at) FROM pairing_events WHERE ($1::bigint IS NULL OR id<$1) ORDER BY id DESC LIMIT 51")
        .bind(before).fetch_all(&mut *tx).await?;
    let more = items.len() > 50;
    items.truncate(50);
    let next = if more {
        items
            .last()
            .and_then(|item| item["id"].as_str())
            .map(String::from)
    } else {
        None
    };
    tx.commit().await?;
    crate::api::response(json!({"items":items,"next_cursor":next}))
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
