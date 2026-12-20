use super::policy;
use crate::{
    AppState, auth,
    error::{ApiError, ApiResult},
    security,
};
use axum::{
    Json,
    extract::{Path, State},
    http::{HeaderMap, StatusCode},
};
use chrono::{DateTime, Utc};
use serde::{Deserialize, Serialize};
use sqlx::{Postgres, Transaction};
use uuid::Uuid;

#[derive(Serialize, Deserialize, utoipa::ToSchema)]
#[schema(rename_all = "camelCase")]
pub struct Invitation {
    pub id: Uuid,
    pub invitation_uri: String,
    pub expires_at: DateTime<Utc>,
}

#[derive(Serialize, Deserialize, utoipa::ToSchema)]
#[serde(rename_all = "snake_case")]
pub enum InvitationStatus {
    Pending,
    Claimed,
    Approved,
    Consumed,
    Denied,
    Cancelled,
    Expired,
}

#[derive(Serialize, Deserialize, utoipa::ToSchema)]
#[schema(rename_all = "camelCase")]
pub struct InvitationReview {
    pub id: Uuid,
    pub status: InvitationStatus,
    pub expires_at: DateTime<Utc>,
    pub device_name: Option<String>,
    pub user_code: Option<String>,
}

#[derive(Deserialize, utoipa::ToSchema)]
#[schema(rename_all = "camelCase")]
#[serde(deny_unknown_fields)]
pub struct Claim {
    #[schema(max_length = 128)]
    pub client_id: String,
    #[schema(max_length = 128)]
    pub invitation_code: String,
    pub server_id: Uuid,
    #[schema(max_length = 80)]
    pub device_name: String,
}

#[derive(sqlx::FromRow)]
struct Issuer {
    issuer_session_id: Uuid,
    account_id: Uuid,
    profile_id: Uuid,
    permissions_version: Uuid,
    expires_at: DateTime<Utc>,
    cancelled: bool,
}

fn unavailable() -> ApiError {
    ApiError(StatusCode::NOT_FOUND, "invalid_or_expired_invitation")
}

async fn require_issuer(
    tx: &mut Transaction<'_, Postgres>,
    policy: &policy::PolicyState,
    issuer: &Issuer,
    reviewer: Option<&auth::Identity>,
) -> ApiResult<()> {
    if issuer.cancelled {
        return Err(unavailable());
    }
    let current =
        auth::background_session_identity(tx, issuer.issuer_session_id, issuer.profile_id)
            .await
            .map_err(|error| {
                if error.0 == StatusCode::UNAUTHORIZED {
                    unavailable()
                } else {
                    error
                }
            })?;
    if current.account_id != issuer.account_id
        || current.permissions_version != issuer.permissions_version
    {
        return Err(unavailable());
    }
    current.require_admin()?;
    policy::require_approver(tx, policy, current.account_id).await?;
    if let Some(reviewer) = reviewer
        && (reviewer.session_id != current.session_id
            || reviewer.account_id != current.account_id
            || reviewer.profile_id != current.profile_id
            || reviewer.permissions_version != current.permissions_version)
    {
        return Err(unavailable());
    }
    let now: DateTime<Utc> = sqlx::query_scalar("SELECT clock_timestamp()")
        .fetch_one(&mut **tx)
        .await?;
    if issuer.expires_at <= now {
        return Err(unavailable());
    }
    Ok(())
}

pub(super) async fn require_scope(
    tx: &mut Transaction<'_, Postgres>,
    policy: &policy::PolicyState,
    pairing: Uuid,
    reviewer: Option<&auth::Identity>,
) -> ApiResult<()> {
    let issuer: Option<Issuer> = sqlx::query_as(
        "SELECT i.issuer_session_id,i.account_id,i.profile_id,i.permissions_version,i.expires_at,i.cancelled FROM pairing_invitations i JOIN pairing p ON p.invitation_id=i.id WHERE p.id=$1",
    )
    .bind(pairing)
    .fetch_optional(&mut **tx)
    .await?;
    if let Some(issuer) = issuer {
        require_issuer(tx, policy, &issuer, reviewer).await?;
    }
    Ok(())
}

#[utoipa::path(
    post,
    path = "/device-invitations",
    operation_id = "create_device_invitation",
    tag = "pairing",
    summary = "Invite a device",
    description = "Creates a code another device can use to sign in with the caller's profile.",
    responses((status = 201, description = "Created", body = Invitation)),
    extensions(("x-pureportal" = json!({"mcp": "excluded", "area": "household", "reason": "Pairing needs the person at the device"})))
)]
pub async fn create(
    State(state): State<AppState>,
    headers: HeaderMap,
) -> ApiResult<axum::response::Response> {
    let identity = auth::authenticate(&state, &headers).await?;
    auth::throttle(
        &state,
        &format!("pairing_invitation:{}", identity.account_id),
        20,
    )
    .await?;
    let mut tx = state.db.begin().await?;
    let policy = policy::lock(&mut tx).await?;
    let current = auth::session_identity(&mut tx, identity.session_id, identity.profile_id).await?;
    current.require_admin()?;
    if current.permissions_version != identity.permissions_version {
        return Err(ApiError(StatusCode::CONFLICT, "session_changed"));
    }
    policy::require_approver(&mut tx, &policy, current.account_id).await?;
    let id = Uuid::new_v4();
    let secret = security::token();
    let expires_at = sqlx::query_scalar(
        "INSERT INTO pairing_invitations(id,secret_hash,issuer_session_id,account_id,profile_id,permissions_version,expires_at) VALUES($1,$2,$3,$4,$5,$6,clock_timestamp()+interval '10 minutes') RETURNING expires_at",
    )
    .bind(id)
    .bind(security::digest(&secret))
    .bind(current.session_id)
    .bind(current.account_id)
    .bind(current.profile_id)
    .bind(current.permissions_version)
    .fetch_one(&mut *tx)
    .await?;
    let mut uri = state.config.public_origin(&headers).ok_or(ApiError(
        StatusCode::INTERNAL_SERVER_ERROR,
        "public_origin_missing",
    ))?;
    uri.set_path("/pair");
    uri.set_query(None);
    uri.set_fragment(Some(&format!(
        "server_id={}&invitation={secret}",
        state.server_id
    )));
    tx.commit().await?;
    Ok(crate::api::created(
        format!("/api/v1/device-invitations/{id}"),
        Invitation {
            id,
            invitation_uri: uri.to_string(),
            expires_at,
        },
    ))
}

#[utoipa::path(
    post,
    path = "/device-invitations/claim",
    operation_id = "claim_device_invitation",
    tag = "pairing",
    summary = "Use a device invitation",
    description = "Starts signing in a device with an invitation code.",
    request_body = Claim,
    responses((status = 200, description = "OK", body = super::DeviceAuthorization)),
    extensions(("x-pureportal" = json!({"mcp": "excluded", "area": "household", "reason": "Pairing needs the person at the device", "public": true})))
)]
pub async fn claim(
    State(state): State<AppState>,
    Json(input): Json<Claim>,
) -> ApiResult<Json<super::DeviceAuthorization>> {
    let client = super::clients::Client::parse(&input.client_id)?;
    if !super::tokens::valid_token(&input.invitation_code) {
        return Err(ApiError(StatusCode::BAD_REQUEST, "invalid_invitation_code"));
    }
    if input.server_id != state.server_id {
        return Err(ApiError(StatusCode::BAD_REQUEST, "server_mismatch"));
    }
    auth::throttle(&state, "pairing_invitation_claim", 30).await?;
    let mut tx = state.db.begin().await?;
    let policy = policy::lock(&mut tx).await?;
    policy::require_enabled(&policy)?;
    let invitation: Option<(Uuid,)> = sqlx::query_as(
        "SELECT id FROM pairing_invitations WHERE secret_hash=$1 AND claimed_at IS NULL AND NOT cancelled AND expires_at>clock_timestamp() FOR UPDATE",
    )
    .bind(security::digest(&input.invitation_code))
    .fetch_optional(&mut *tx)
    .await?;
    let (invitation,) = invitation.ok_or_else(unavailable)?;
    let issuer: Issuer = sqlx::query_as(
        "SELECT issuer_session_id,account_id,profile_id,permissions_version,expires_at,cancelled FROM pairing_invitations WHERE id=$1",
    )
    .bind(invitation)
    .fetch_one(&mut *tx)
    .await?;
    require_issuer(&mut tx, &policy, &issuer, None).await?;
    let authorization = super::start_pairing(
        &mut tx,
        &state,
        client,
        &input.device_name,
        Some(issuer.expires_at),
        Some(invitation),
    )
    .await?;
    let changed = sqlx::query(
        "UPDATE pairing_invitations SET claimed_at=clock_timestamp() WHERE id=$1 AND claimed_at IS NULL AND NOT cancelled AND expires_at>clock_timestamp()",
    )
    .bind(invitation)
    .execute(&mut *tx)
    .await?
    .rows_affected();
    if changed != 1 {
        return Err(unavailable());
    }
    tx.commit().await?;
    Ok(Json(authorization))
}

#[derive(sqlx::FromRow)]
struct Review {
    id: Uuid,
    expires_at: DateTime<Utc>,
    cancelled: bool,
    claimed_at: Option<DateTime<Utc>>,
    status: Option<String>,
    device_name: Option<String>,
    user_code: Option<String>,
}

#[utoipa::path(
    get,
    path = "/device-invitations/{id}",
    operation_id = "get_device_invitation",
    tag = "pairing",
    summary = "Get a device invitation",
    description = "Shows whether a device used an invitation.",
    params(("id" = Uuid, Path)),
    responses((status = 200, description = "OK", body = InvitationReview)),
    extensions(("x-pureportal" = json!({"mcp": "excluded", "area": "household", "reason": "Pairing needs the person at the device"})))
)]
pub async fn inspect(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(id): Path<Uuid>,
) -> ApiResult<Json<InvitationReview>> {
    let identity = auth::authenticate(&state, &headers).await?;
    let mut tx = state.db.begin().await?;
    let policy = policy::lock(&mut tx).await?;
    let issuer: Issuer = sqlx::query_as(
        "SELECT issuer_session_id,account_id,profile_id,permissions_version,expires_at,cancelled FROM pairing_invitations WHERE id=$1 AND issuer_session_id=$2 AND account_id=$3 AND profile_id=$4 AND permissions_version=$5",
    )
    .bind(id).bind(identity.session_id).bind(identity.account_id)
    .bind(identity.profile_id).bind(identity.permissions_version)
    .fetch_optional(&mut *tx).await?.ok_or_else(unavailable)?;
    let current = auth::session_identity(&mut tx, identity.session_id, identity.profile_id).await?;
    current.require_admin()?;
    if current.permissions_version != issuer.permissions_version {
        return Err(unavailable());
    }
    policy::require_approver(&mut tx, &policy, current.account_id).await?;
    let row: Review = sqlx::query_as(
        "SELECT i.id,i.expires_at,i.cancelled,i.claimed_at,p.status,p.device_name,p.user_code FROM pairing_invitations i LEFT JOIN pairing p ON p.invitation_id=i.id WHERE i.id=$1",
    ).bind(id).fetch_one(&mut *tx).await?;
    let now: DateTime<Utc> = sqlx::query_scalar("SELECT clock_timestamp()")
        .fetch_one(&mut *tx)
        .await?;
    let status = match row.status.as_deref() {
        _ if row.cancelled => InvitationStatus::Cancelled,
        Some("cancelled") => InvitationStatus::Cancelled,
        Some("consumed") => InvitationStatus::Consumed,
        Some("denied") => InvitationStatus::Denied,
        _ if row.expires_at <= now => InvitationStatus::Expired,
        Some("expired") => InvitationStatus::Expired,
        Some("approved") => InvitationStatus::Approved,
        Some("pending") => InvitationStatus::Claimed,
        None if row.claimed_at.is_some() => InvitationStatus::Cancelled,
        None => InvitationStatus::Pending,
        Some(_) => {
            return Err(ApiError(
                StatusCode::INTERNAL_SERVER_ERROR,
                "invalid_pairing_status",
            ));
        }
    };
    tx.commit().await?;
    Ok(Json(InvitationReview {
        id: row.id,
        status,
        expires_at: row.expires_at,
        device_name: row.device_name,
        user_code: row.user_code.as_deref().map(super::display_user_code),
    }))
}

#[utoipa::path(
    delete,
    path = "/device-invitations/{id}",
    operation_id = "cancel_device_invitation",
    tag = "pairing",
    summary = "Cancel a device invitation",
    description = "Withdraws an unused device invitation.",
    params(("id" = Uuid, Path)),
    responses((status = 204, description = "No Content")),
    extensions(("x-pureportal" = json!({"mcp": "excluded", "area": "household", "reason": "Pairing needs the person at the device"})))
)]
pub async fn cancel(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(id): Path<Uuid>,
) -> ApiResult<StatusCode> {
    let identity = auth::authenticate(&state, &headers).await?;
    let mut tx = state.db.begin().await?;
    sqlx::query("SELECT id FROM pairing_policy WHERE id FOR UPDATE")
        .execute(&mut *tx)
        .await?;
    let current = auth::session_identity(&mut tx, identity.session_id, identity.profile_id).await?;
    current.require_admin()?;
    if current.permissions_version != identity.permissions_version {
        return Err(ApiError(StatusCode::CONFLICT, "session_changed"));
    }
    let invitation: Option<Uuid> = sqlx::query_scalar(
        "UPDATE pairing_invitations SET cancelled=true WHERE id=$1 AND issuer_session_id=$2 AND account_id=$3 AND profile_id=$4 AND permissions_version=$5 RETURNING id",
    )
    .bind(id).bind(current.session_id).bind(current.account_id)
    .bind(current.profile_id).bind(current.permissions_version)
    .fetch_optional(&mut *tx).await?;
    let invitation = invitation.ok_or_else(unavailable)?;
    let pairing: Option<Uuid> =
        sqlx::query_scalar("SELECT id FROM pairing WHERE invitation_id=$1 FOR UPDATE")
            .bind(invitation)
            .fetch_optional(&mut *tx)
            .await?;
    if let Some(pairing) = pairing {
        sqlx::query("UPDATE sessions SET revoked=true,unlocked_until=NULL WHERE id=(SELECT session_id FROM pairing WHERE id=$1)")
            .bind(pairing).execute(&mut *tx).await?;
        sqlx::query("UPDATE playback_sessions SET cancelled=true WHERE session_id=(SELECT session_id FROM pairing WHERE id=$1)")
            .bind(pairing).execute(&mut *tx).await?;
        sqlx::query("UPDATE pairing SET status='cancelled',actor_profile_id=$2 WHERE id=$1")
            .bind(pairing)
            .bind(current.profile_id)
            .execute(&mut *tx)
            .await?;
    }
    tx.commit().await?;
    Ok(StatusCode::NO_CONTENT)
}
