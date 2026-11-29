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
use serde::Deserialize;
use serde_json::{Value, json};
use uuid::Uuid;

pub mod configuration;
pub mod credentials;
pub mod history;
pub mod invitations;
pub mod policy;
pub mod settings;

#[derive(Deserialize, utoipa::ToSchema, utoipa::IntoParams)]
#[into_params(parameter_in = Query)]
pub struct ChallengeQuery {
    code: String,
}
#[utoipa::path(get, path = "/api/v1/auth/device/challenge", operation_id = "pairing_challenge", tag = "pairing", params(ChallengeQuery), responses((status = 200, body = crate::api::models::PairingReview), (status = "default", body = crate::api::models::Error)), security(("bearer" = []), ("cookie" = [])))]
pub async fn challenge(
    State(state): State<AppState>,
    headers: HeaderMap,
    axum::extract::Query(input): axum::extract::Query<ChallengeQuery>,
) -> ApiResult<Json<crate::api::models::PairingReview>> {
    let identity = auth::authenticate(&state, &headers).await?;
    auth::throttle(
        &state,
        &format!("pairing_review:{}", identity.account_id),
        10,
    )
    .await?;
    let mut tx = state.db.begin().await?;
    let policy = policy::lock(&mut tx).await?;
    policy::require_enabled(&policy)?;
    let pending: Option<(Uuid, Value)> = sqlx::query_as(
        "SELECT id,jsonb_build_object('device_name',device_name,'user_code',user_code,'expires_at',expires_at) FROM pairing WHERE user_code=$1 AND status='pending' AND expires_at>clock_timestamp() FOR SHARE",
    )
    .bind(input.code.trim().to_uppercase())
    .fetch_optional(&mut *tx)
    .await?;
    let (id, review) = pending.ok_or(ApiError(StatusCode::NOT_FOUND, "invalid_or_expired_code"))?;
    invitations::require_scope(&mut tx, &policy, id, Some(&identity)).await?;
    tx.commit().await?;
    crate::api::response(review)
}

fn validate_device_name(name: &str) -> ApiResult<()> {
    if name.trim().is_empty() || name.len() > 80 || name.chars().any(char::is_control) {
        return Err(ApiError(StatusCode::BAD_REQUEST, "invalid_device_name"));
    }
    Ok(())
}

#[derive(Deserialize, utoipa::ToSchema)]
pub struct Start {
    device_name: String,
}
#[utoipa::path(post, path = "/api/v1/auth/device/start", operation_id = "pairing_start", tag = "pairing", request_body = Start, responses((status = 200, body = crate::api::models::PairingChallenge), (status = "default", body = crate::api::models::Error)), security(()))]
pub async fn start(
    State(state): State<AppState>,
    headers: HeaderMap,
    Json(input): Json<Start>,
) -> ApiResult<Json<crate::api::models::PairingChallenge>> {
    auth::throttle(&state, "pairing_start", 30).await?;
    validate_device_name(&input.device_name)?;
    let origin = state
        .config
        .public_origin(&headers)
        .ok_or(ApiError(StatusCode::BAD_REQUEST, "invalid_host"))?;
    let secret = security::token();
    let code = security::token()[..8].to_uppercase();
    let id = Uuid::new_v4();
    let mut tx = state.db.begin().await?;
    let policy = policy::lock(&mut tx).await?;
    policy::require_enabled(&policy)?;
    let expiry:DateTime<Utc>=sqlx::query_scalar("INSERT INTO pairing(id,secret_hash,user_code,device_name,expires_at) VALUES($1,$2,$3,$4,clock_timestamp()+interval '5 minutes') RETURNING expires_at").bind(id).bind(security::digest(&secret)).bind(&code).bind(input.device_name.trim()).fetch_one(&mut *tx).await?;
    tx.commit().await?;
    crate::api::response(
        json!({"device_code":secret,"user_code":code,"verification_uri":origin.join("activate").unwrap(),"expires_at":expiry,"interval":5,"server_id":state.server_id}),
    )
}
#[derive(Deserialize, utoipa::ToSchema)]
pub struct Approval {
    user_code: String,
    #[serde(default)]
    deny: bool,
    #[serde(default)]
    administration: bool,
    #[serde(default)]
    viewers: Option<Vec<Uuid>>,
}
#[utoipa::path(post, path = "/api/v1/auth/device/approve", operation_id = "pairing_approve", tag = "pairing", request_body = Approval, responses((status = 200, body = crate::api::models::PairingApproval), (status = "default", body = crate::api::models::Error)), security(("bearer" = []), ("cookie" = [], "csrf" = [])))]
pub async fn approve(
    State(state): State<AppState>,
    headers: HeaderMap,
    Json(input): Json<Approval>,
) -> ApiResult<Json<crate::api::models::PairingApproval>> {
    let identity = auth::authenticate(&state, &headers).await?;
    identity.require_personal()?;
    auth::throttle(
        &state,
        &format!("pairing_approve:{}", identity.account_id),
        10,
    )
    .await?;
    let mut tx = state.db.begin().await?;
    let policy = policy::lock(&mut tx).await?;
    policy::require_enabled(&policy)?;
    let pending: Option<Uuid> = sqlx::query_scalar("SELECT id FROM pairing WHERE user_code=$1 AND status='pending' AND expires_at>now() FOR UPDATE")
        .bind(input.user_code.trim().to_uppercase()).fetch_optional(&mut *tx).await?;
    let id = pending.ok_or(ApiError(StatusCode::NOT_FOUND, "invalid_or_expired_code"))?;
    let fresh = auth::session_identity(&mut tx, identity.session_id, identity.profile_id).await?;
    if fresh.permissions_version != identity.permissions_version {
        return Err(ApiError(StatusCode::CONFLICT, "session_changed"));
    }
    invitations::require_scope(&mut tx, &policy, id, Some(&fresh)).await?;
    if input.administration || input.viewers.is_some() {
        fresh.require_admin()?;
    }
    let shared = input.viewers.is_some() && !input.deny;
    if let Some(viewers) = input.viewers.as_ref().filter(|_| shared) {
        let known: i64 = sqlx::query_scalar("SELECT count(*) FROM accounts WHERE id=ANY($1)")
            .bind(viewers)
            .fetch_one(&mut *tx)
            .await?;
        if viewers.is_empty() || viewers.len() > 32 || known as usize != viewers.len() {
            return Err(ApiError(StatusCode::BAD_REQUEST, "invalid_viewers"));
        }
        sqlx::query("INSERT INTO pairing_viewers(pairing_id,account_id) SELECT $1,unnest($2::uuid[]) ON CONFLICT DO NOTHING")
            .bind(id)
            .bind(viewers)
            .execute(&mut *tx)
            .await?;
    }
    if !input.deny {
        policy::require_approver(&mut tx, &policy, fresh.account_id).await?;
    }
    let changed=sqlx::query("UPDATE pairing SET status=$1,account_id=$2,profile_id=$3,administration=$5,shared=$6,actor_profile_id=$3 WHERE id=$4 AND status='pending' AND expires_at>clock_timestamp()").bind(if input.deny{"denied"}else{"approved"}).bind(fresh.account_id).bind(fresh.profile_id).bind(id).bind(input.administration && !input.deny && !shared).bind(shared).execute(&mut *tx).await?.rows_affected();
    if changed == 0 {
        return Err(ApiError(StatusCode::NOT_FOUND, "invalid_or_expired_code"));
    }
    tx.commit().await?;
    crate::api::response(json!({"approved":!input.deny}))
}
#[derive(Deserialize, utoipa::ToSchema)]
pub struct Poll {
    device_code: String,
}

fn validate_device_code(code: &str) -> ApiResult<()> {
    if code.len() != 64
        || !code
            .bytes()
            .all(|byte| byte.is_ascii_digit() || (b'a'..=b'f').contains(&byte))
    {
        return Err(ApiError(StatusCode::BAD_REQUEST, "invalid_device_code"));
    }
    Ok(())
}

#[utoipa::path(post, path = "/api/v1/auth/device/cancel", operation_id = "pairing_cancel", tag = "pairing", request_body = Poll, responses((status = 204), (status = "default", body = crate::api::models::Error)), security(()))]
pub async fn cancel(
    State(state): State<AppState>,
    Json(input): Json<Poll>,
) -> ApiResult<StatusCode> {
    validate_device_code(&input.device_code)?;
    auth::throttle(&state, "pairing_cancel", 120).await?;
    let mut tx = state.db.begin().await?;
    let issued: Option<Option<Uuid>> =
        sqlx::query_scalar("SELECT session_id FROM pairing WHERE secret_hash=$1 FOR UPDATE")
            .bind(security::digest(&input.device_code))
            .fetch_optional(&mut *tx)
            .await?;
    if let Some(session) = issued {
        if let Some(session) = session {
            sqlx::query("UPDATE sessions SET revoked=true,unlocked_until=NULL WHERE id=$1")
                .bind(session)
                .execute(&mut *tx)
                .await?;
        }
        sqlx::query(
            "UPDATE pairing SET status='cancelled',actor_profile_id=NULL WHERE secret_hash=$1 AND status IN ('pending','approved','consumed')",
        )
        .bind(security::digest(&input.device_code))
        .execute(&mut *tx)
        .await?;
    }
    tx.commit().await?;
    Ok(StatusCode::NO_CONTENT)
}
#[derive(sqlx::FromRow)]
struct Pending {
    id: Uuid,
    status: String,
    account_id: Option<Uuid>,
    profile_id: Option<Uuid>,
    device_name: String,
    expires_at: DateTime<Utc>,
    next_poll: DateTime<Utc>,
    administration: bool,
    shared: bool,
}
#[utoipa::path(post, path = "/api/v1/auth/device/poll", operation_id = "pairing_poll", tag = "pairing", request_body = Poll, responses((status = 200, body = crate::api::models::PairingPoll), (status = "default", body = crate::api::models::Error)), security(()))]
pub async fn poll(
    State(state): State<AppState>,
    Json(input): Json<Poll>,
) -> ApiResult<Json<crate::api::models::PairingPoll>> {
    validate_device_code(&input.device_code)?;
    auth::throttle(&state, "pairing_poll", 240).await?;
    let mut tx = state.db.begin().await?;
    let policy = policy::lock(&mut tx).await?;
    policy::require_enabled(&policy)?;
    let row:Option<Pending>=sqlx::query_as("SELECT id,status,account_id,profile_id,device_name,expires_at,next_poll,administration,shared FROM pairing WHERE secret_hash=$1 FOR UPDATE").bind(security::digest(&input.device_code)).fetch_optional(&mut *tx).await?;
    let Pending {
        id,
        status,
        account_id: account,
        profile_id: profile,
        device_name: name,
        expires_at,
        next_poll,
        administration,
        shared,
    } = row.ok_or(ApiError(StatusCode::BAD_REQUEST, "invalid_device_code"))?;
    if status == "cancelled" {
        tx.commit().await?;
        return crate::api::response(json!({"status":"cancelled"}));
    }
    let now: DateTime<Utc> = sqlx::query_scalar("SELECT clock_timestamp()")
        .fetch_one(&mut *tx)
        .await?;
    if status == "consumed" || status == "expired" {
        return Err(ApiError(StatusCode::BAD_REQUEST, "expired_token"));
    }
    if expires_at <= now {
        sqlx::query("UPDATE pairing SET status='expired',actor_profile_id=NULL WHERE id=$1 AND status IN ('pending','approved')").bind(id).execute(&mut *tx).await?;
        tx.commit().await?;
        return Err(ApiError(StatusCode::BAD_REQUEST, "expired_token"));
    }
    invitations::require_scope(&mut tx, &policy, id, None).await?;
    if next_poll > now {
        return Err(ApiError(StatusCode::TOO_MANY_REQUESTS, "slow_down"));
    }
    sqlx::query("UPDATE pairing SET next_poll=clock_timestamp()+interval '5 seconds' WHERE id=$1")
        .bind(id)
        .execute(&mut *tx)
        .await?;
    if status != "approved" {
        tx.commit().await?;
        return crate::api::response(json!({"status":status}));
    }
    policy::require_approver(
        &mut tx,
        &policy,
        account.ok_or(ApiError(StatusCode::BAD_REQUEST, "invalid_device_code"))?,
    )
    .await?;
    let token = security::token();
    let session = Uuid::new_v4();
    sqlx::query("INSERT INTO sessions(id,account_id,profile_id,token_hash,csrf,device_name,device,administration,shared,locked,expires_at,access_expires_at) VALUES($1,$2,$3,$4,$5,$6,true,$7,$8,$8,clock_timestamp()+make_interval(days=>$9),clock_timestamp()+make_interval(hours=>$10))").bind(session).bind(account).bind(profile).bind(security::digest(&token)).bind(security::token()).bind(name).bind(administration && !shared).bind(shared).bind(crate::auth::refresh::REFRESH_DAYS).bind(crate::auth::refresh::ACCESS_HOURS).execute(&mut *tx).await?;
    sqlx::query("INSERT INTO shared_device_viewers(session_id,account_id) SELECT $1,account_id FROM pairing_viewers WHERE pairing_id=$2")
        .bind(session)
        .bind(id)
        .execute(&mut *tx)
        .await?;
    let credential = crate::auth::refresh::issue(&mut tx, state.server_id, session, token).await?;
    let consumed = sqlx::query(
        "UPDATE pairing SET status='consumed',session_id=$2,actor_profile_id=NULL WHERE id=$1 AND status='approved' AND expires_at>clock_timestamp()",
    )
    .bind(id)
    .bind(session)
    .execute(&mut *tx)
    .await?.rows_affected();
    if consumed != 1 {
        return Err(ApiError(StatusCode::BAD_REQUEST, "expired_token"));
    }
    tx.commit().await?;
    let mut response = serde_json::to_value(credential)
        .map_err(|_| ApiError(StatusCode::INTERNAL_SERVER_ERROR, "credential_write_failed"))?;
    response["status"] = json!("approved");
    crate::api::response(response)
}
#[utoipa::path(get, path = "/api/v1/devices", operation_id = "pairing_devices", tag = "pairing", responses((status = 200, body = Vec<crate::api::models::Device>), (status = "default", body = crate::api::models::Error)), security(("bearer" = []), ("cookie" = [])))]
pub async fn devices(
    State(state): State<AppState>,
    headers: HeaderMap,
) -> ApiResult<Json<Vec<crate::api::models::Device>>> {
    let identity = auth::authenticate(&state, &headers).await?;
    identity.require_personal()?;
    crate::api::response(json!(sqlx::query_scalar::<_, Value>("SELECT jsonb_build_object('id',s.id,'name',s.device_name,'expires_at',s.expires_at,'last_seen',s.last_seen,'revoked',s.revoked,'current',s.id=$2,'created_at',s.created_at,'user_agent',s.user_agent,'account_id',a.id,'username',a.username,'profile_name',p.name,'device',s.device,'administration',s.administration AND a.admin,'shared',s.shared,'api_token',s.api_token,'viewers',CASE WHEN s.shared AND $3 THEN ARRAY(SELECT v.account_id FROM shared_device_viewers v WHERE v.session_id=s.id ORDER BY v.account_id) ELSE '{}'::uuid[] END,'settings',CASE WHEN $3 THEN ds.platform END,'buffer_limited',$3 AND ds.buffer_limited_at IS NOT NULL) FROM sessions s JOIN accounts a ON a.id=s.account_id JOIN profiles p ON p.id=s.profile_id LEFT JOIN device_settings ds ON ds.session_id=s.id WHERE (s.account_id=$1 OR (s.device AND $3)) AND NOT s.revoked AND s.expires_at>clock_timestamp() ORDER BY (s.id=$2) DESC,s.last_seen DESC,s.id").bind(identity.account_id).bind(identity.session_id).bind(identity.admin).fetch_all(&state.db).await?))
}
#[utoipa::path(delete, path = "/api/v1/devices/{id}", operation_id = "pairing_revoke", tag = "pairing", params(("id" = Uuid, Path)), responses((status = 204), (status = "default", body = crate::api::models::Error)), security(("bearer" = []), ("cookie" = [], "csrf" = [])))]
pub async fn revoke(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(id): Path<Uuid>,
) -> ApiResult<StatusCode> {
    let identity = auth::authenticate(&state, &headers).await?;
    identity.require_personal()?;
    sqlx::query(
        "UPDATE sessions SET revoked=true,unlocked_until=NULL WHERE id=$1 AND (account_id=$2 OR (device AND $3))",
    )
    .bind(id)
    .bind(identity.account_id)
    .bind(identity.admin)
    .execute(&state.db)
    .await?;
    Ok(StatusCode::NO_CONTENT)
}
