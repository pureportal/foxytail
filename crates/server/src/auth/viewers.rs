use super::{Identity, authenticate, authenticate_session};
use crate::{
    AppState,
    error::{ApiError, ApiResult},
};
use axum::{
    Json,
    extract::{Query, State},
    http::{HeaderMap, StatusCode},
};
use pureportal_api::cursor::Page;
use serde::{Deserialize, Serialize};
use uuid::Uuid;

#[derive(Serialize, sqlx::FromRow, utoipa::ToSchema)]
#[schema(rename_all = "camelCase")]
pub struct Viewer {
    pub id: Uuid,
    pub name: String,
    pub child: bool,
    pub avatar: Option<String>,
}

#[derive(Deserialize, utoipa::ToSchema)]
#[schema(rename_all = "camelCase")]
#[serde(deny_unknown_fields)]
pub struct ViewerSelection {
    #[schema(max_items = 32)]
    pub accounts: Vec<Uuid>,
}

async fn candidates(
    connection: &mut sqlx::PgConnection,
    identity: &Identity,
) -> ApiResult<Vec<Viewer>> {
    let viewers = if identity.shared {
        sqlx::query_as("SELECT a.id,p.name,a.child,avatar_data_url(p.avatar) AS avatar FROM shared_device_viewers v JOIN accounts a ON a.id=v.account_id JOIN profiles p ON p.account_id=a.id WHERE v.session_id=$1 ORDER BY lower(p.name),a.id")
            .bind(identity.session_id)
            .fetch_all(connection)
            .await?
    } else if identity.child {
        Vec::new()
    } else {
        sqlx::query_as("SELECT a.id,p.name,a.child,avatar_data_url(p.avatar) AS avatar FROM accounts a JOIN profiles p ON p.account_id=a.id WHERE a.child AND a.id<>$1 ORDER BY lower(p.name),a.id")
            .bind(identity.account_id)
            .fetch_all(connection)
            .await?
    };
    Ok(viewers)
}

#[utoipa::path(
    get,
    path = "/sessions/viewers",
    operation_id = "list_session_viewers",
    tag = "sessions",
    summary = "List who can watch on this device",
    description = "Lists the profiles that can join the caller on a shared device.",
    params(crate::api::Pagination),
    responses((status = 200, description = "OK", body = Page<Viewer>)),
    extensions(("x-pureportal" = json!({"mcp": "excluded", "area": "household", "reason": "Changes the caller's own device session"})))
)]
pub async fn list(
    State(state): State<AppState>,
    headers: HeaderMap,
    Query(page): Query<crate::api::Pagination>,
) -> ApiResult<Json<Page<Viewer>>> {
    let identity = authenticate_session(&state, &headers, true).await?;
    let mut connection = state.db.acquire().await?;
    Ok(Json(page.apply(
        candidates(&mut connection, &identity).await?,
        |viewer| viewer.id,
    )?))
}

#[utoipa::path(
    put,
    path = "/sessions/viewers",
    operation_id = "choose_session_viewers",
    tag = "sessions",
    summary = "Choose who is watching",
    description = "Sets which profiles watch together on a shared device.",
    request_body = ViewerSelection,
    responses((status = 200, description = "OK", body = crate::auth::Identity)),
    extensions(("x-pureportal" = json!({"mcp": "excluded", "area": "household", "reason": "Changes the caller's own device session"})))
)]
pub async fn choose(
    State(state): State<AppState>,
    headers: HeaderMap,
    Json(input): Json<ViewerSelection>,
) -> ApiResult<Json<Identity>> {
    let identity = authenticate_session(&state, &headers, true).await?;
    if !identity.shared {
        authenticate(&state, &headers).await?;
    }
    let mut tx = state.db.begin().await?;
    let allowed: Vec<Uuid> = candidates(&mut tx, &identity)
        .await?
        .into_iter()
        .map(|viewer| viewer.id)
        .collect();
    let mut selected: Vec<Uuid> = Vec::with_capacity(input.accounts.len());
    for account in input.accounts {
        if !allowed.contains(&account) {
            return Err(ApiError(StatusCode::BAD_REQUEST, "invalid_viewers"));
        }
        if !selected.contains(&account) {
            selected.push(account);
        }
    }
    let (primary, party) = if identity.shared {
        let (primary, party) = selected
            .split_first()
            .ok_or(ApiError(StatusCode::BAD_REQUEST, "invalid_viewers"))?;
        (*primary, party.to_vec())
    } else {
        (identity.account_id, selected)
    };
    sqlx::query("UPDATE sessions s SET account_id=$2,profile_id=p.id,locked=false,unlocked_until=CASE WHEN s.account_id=$2 AND cardinality($3::uuid[])=0 THEN s.unlocked_until END,settings_until=NULL FROM profiles p WHERE s.id=$1 AND p.account_id=$2 AND NOT s.revoked")
        .bind(identity.session_id)
        .bind(primary)
        .bind(&party)
        .execute(&mut *tx)
        .await?;
    sqlx::query("DELETE FROM session_party WHERE session_id=$1")
        .bind(identity.session_id)
        .execute(&mut *tx)
        .await?;
    sqlx::query("INSERT INTO session_party(session_id,account_id) SELECT $1,unnest($2::uuid[])")
        .bind(identity.session_id)
        .bind(&party)
        .execute(&mut *tx)
        .await?;
    if identity.shared || !party.is_empty() {
        sqlx::query(
            "UPDATE playback_sessions SET cancelled=true WHERE session_id=$1 AND NOT cancelled",
        )
        .bind(identity.session_id)
        .execute(&mut *tx)
        .await?;
    }
    tx.commit().await?;
    let mut scoped = headers.clone();
    scoped.remove("x-foxytail-profile");
    scoped.remove("x-foxytail-permissions");
    Ok(Json(authenticate(&state, &scoped).await?))
}
