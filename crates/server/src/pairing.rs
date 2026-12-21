use crate::{
    AppState, auth,
    error::{ApiError, ApiResult},
    security,
};
use axum::{
    Json,
    extract::{Path, Query, State},
    http::{HeaderMap, StatusCode},
};
use chrono::{DateTime, Utc};
use pureportal_api::cursor::Page;
use rand::Rng;
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};
use sqlx::PgConnection;
use uuid::Uuid;

pub(crate) mod authorization;
pub(crate) mod clients;
pub mod configuration;
pub mod grant;
pub mod history;
pub mod invitations;
pub mod policy;
pub mod settings;
pub(crate) mod tokens;

const USER_CODE_ALPHABET: &[u8] = b"BCDFGHJKLMNPQRSTVWXZ";
const USER_CODE_LENGTH: usize = 8;
const CODE_ATTEMPTS: usize = 3;
pub(crate) const POLL_INTERVAL_SECONDS: u32 = 5;

#[derive(Serialize, Deserialize, utoipa::ToSchema)]
#[schema(rename_all = "camelCase")]
pub struct DeviceAuthorization {
    pub device_code: String,
    pub user_code: String,
    pub verification_uri: String,
    pub verification_uri_complete: String,
    pub expires_in: i64,
    pub interval: u32,
    pub server_id: Uuid,
}

#[derive(Serialize, Deserialize, utoipa::ToSchema)]
#[schema(rename_all = "camelCase")]
pub struct DeviceReview {
    pub client_name: String,
    pub device_type: String,
    pub device_name: String,
    pub user_code: String,
    pub expires_at: DateTime<Utc>,
}

fn generate_user_code() -> String {
    let mut random = rand::thread_rng();
    (0..USER_CODE_LENGTH)
        .map(|_| char::from(USER_CODE_ALPHABET[random.gen_range(0..USER_CODE_ALPHABET.len())]))
        .collect()
}

fn display_user_code(code: &str) -> String {
    let (first, second) = code.split_at(USER_CODE_LENGTH / 2);
    format!("{first}-{second}")
}

fn normalize_user_code(input: &str) -> Option<String> {
    let code: String = input
        .chars()
        .filter(|character| !matches!(character, '-' | ' '))
        .map(|character| character.to_ascii_uppercase())
        .collect();
    (code.len() == USER_CODE_LENGTH && code.bytes().all(|byte| USER_CODE_ALPHABET.contains(&byte)))
        .then_some(code)
}

pub(crate) async fn start_pairing(
    connection: &mut PgConnection,
    state: &AppState,
    client: clients::Client,
    device_name: &str,
    expires_at: Option<DateTime<Utc>>,
    invitation: Option<Uuid>,
) -> ApiResult<DeviceAuthorization> {
    validate_device_name(device_name)?;
    let origin = state.config.public_url.clone().ok_or(ApiError(
        StatusCode::INTERNAL_SERVER_ERROR,
        "public_origin_missing",
    ))?;
    let secret = security::token();
    for _ in 0..CODE_ATTEMPTS {
        let code = generate_user_code();
        let created: Option<(DateTime<Utc>, DateTime<Utc>)> = sqlx::query_as(
            "INSERT INTO pairing(id,secret_hash,user_code,device_name,client_id,expires_at,invitation_id) VALUES($1,$2,$3,$4,$5,COALESCE($6,clock_timestamp()+interval '10 minutes'),$7) ON CONFLICT (user_code) DO NOTHING RETURNING expires_at,clock_timestamp()",
        )
        .bind(Uuid::new_v4())
        .bind(security::digest(&secret))
        .bind(&code)
        .bind(device_name.trim())
        .bind(client.id())
        .bind(expires_at)
        .bind(invitation)
        .fetch_optional(&mut *connection)
        .await?;
        if let Some((expires_at, now)) = created {
            let user_code = display_user_code(&code);
            let mut complete = origin.join("activate").map_err(|_| {
                ApiError(StatusCode::INTERNAL_SERVER_ERROR, "public_origin_missing")
            })?;
            let verification_uri = complete.to_string();
            complete.query_pairs_mut().append_pair("code", &user_code);
            return Ok(DeviceAuthorization {
                device_code: secret,
                user_code,
                verification_uri,
                verification_uri_complete: complete.to_string(),
                expires_in: (expires_at - now).num_seconds(),
                interval: POLL_INTERVAL_SECONDS,
                server_id: state.server_id,
            });
        }
    }
    Err(ApiError(StatusCode::SERVICE_UNAVAILABLE, "try_again_later"))
}

pub(crate) fn require_account_session(identity: &auth::Identity) -> ApiResult<()> {
    identity.require_personal()?;
    if identity.browser {
        Ok(())
    } else {
        Err(ApiError(StatusCode::FORBIDDEN, "account_session_required"))
    }
}

#[derive(Deserialize, utoipa::ToSchema, utoipa::IntoParams)]
#[schema(rename_all = "camelCase")]
#[into_params(rename_all = "camelCase", parameter_in = Query)]
pub struct ChallengeQuery {
    #[param(max_length = 128)]
    code: String,
}
#[utoipa::path(
    get,
    path = "/device-pairings/challenge",
    operation_id = "get_device_pairing",
    tag = "pairing",
    summary = "Review a device pairing",
    description = "Shows the device that asks to pair with a code shown on its screen.",
    params(ChallengeQuery),
    responses((status = 200, description = "OK", body = DeviceReview)),
    extensions(("x-pureportal" = json!({"mcp": "excluded", "area": "household", "reason": "Pairing needs the person at the device"})))
)]
pub async fn challenge(
    State(state): State<AppState>,
    headers: HeaderMap,
    axum::extract::Query(input): axum::extract::Query<ChallengeQuery>,
) -> ApiResult<Json<DeviceReview>> {
    let identity = auth::authenticate(&state, &headers).await?;
    require_account_session(&identity)?;
    auth::throttle(
        &state,
        &format!("pairing_review:{}", identity.account_id),
        10,
    )
    .await?;
    let code = normalize_user_code(&input.code)
        .ok_or(ApiError(StatusCode::NOT_FOUND, "invalid_or_expired_code"))?;
    let mut tx = state.db.begin().await?;
    let policy = policy::lock(&mut tx).await?;
    policy::require_enabled(&policy)?;
    let pending: Option<(Uuid, String, DateTime<Utc>)> = sqlx::query_as(
        "SELECT id,device_name,expires_at FROM pairing WHERE user_code=$1 AND status='pending' AND expires_at>clock_timestamp() FOR SHARE",
    )
    .bind(&code)
    .fetch_optional(&mut *tx)
    .await?;
    let (id, device_name, expires_at) =
        pending.ok_or(ApiError(StatusCode::NOT_FOUND, "invalid_or_expired_code"))?;
    invitations::require_scope(&mut tx, &policy, id, Some(&identity)).await?;
    tx.commit().await?;
    Ok(Json(DeviceReview {
        client_name: clients::Client::Television.name().into(),
        device_type: "tv".into(),
        device_name,
        user_code: display_user_code(&code),
        expires_at,
    }))
}

pub(crate) fn validate_device_name(name: &str) -> ApiResult<()> {
    if name.trim().is_empty() || name.len() > 80 || name.chars().any(char::is_control) {
        return Err(ApiError(StatusCode::BAD_REQUEST, "invalid_device_name"));
    }
    Ok(())
}

#[derive(Deserialize, utoipa::ToSchema)]
#[schema(rename_all = "camelCase")]
#[serde(deny_unknown_fields)]
pub struct Approval {
    #[schema(max_length = 16)]
    user_code: String,
    #[serde(default)]
    deny: bool,
    #[serde(default)]
    #[schema(max_items = 32)]
    viewers: Option<Vec<Uuid>>,
}
#[utoipa::path(
    post,
    path = "/device-pairings/approve",
    operation_id = "approve_device_pairing",
    tag = "pairing",
    summary = "Approve a device pairing",
    description = "Signs a device in with the caller's profile after checking the code on its screen.",
    request_body = Approval,
    responses((status = 200, description = "OK", body = crate::api::models::PairingApproval)),
    extensions(("x-pureportal" = json!({"mcp": "excluded", "area": "household", "reason": "Pairing needs the person at the device"})))
)]
pub async fn approve(
    State(state): State<AppState>,
    headers: HeaderMap,
    Json(input): Json<Approval>,
) -> ApiResult<Json<crate::api::models::PairingApproval>> {
    let identity = auth::authenticate(&state, &headers).await?;
    require_account_session(&identity)?;
    auth::throttle(
        &state,
        &format!("pairing_approve:{}", identity.account_id),
        10,
    )
    .await?;
    let code = normalize_user_code(&input.user_code)
        .ok_or(ApiError(StatusCode::NOT_FOUND, "invalid_or_expired_code"))?;
    let mut tx = state.db.begin().await?;
    let policy = policy::lock(&mut tx).await?;
    policy::require_enabled(&policy)?;
    let pending: Option<Uuid> = sqlx::query_scalar("SELECT id FROM pairing WHERE user_code=$1 AND status='pending' AND expires_at>now() FOR UPDATE")
        .bind(&code).fetch_optional(&mut *tx).await?;
    let id = pending.ok_or(ApiError(StatusCode::NOT_FOUND, "invalid_or_expired_code"))?;
    let fresh = auth::session_identity(&mut tx, identity.session_id, identity.profile_id).await?;
    if fresh.permissions_version != identity.permissions_version {
        return Err(ApiError(StatusCode::CONFLICT, "session_changed"));
    }
    invitations::require_scope(&mut tx, &policy, id, Some(&fresh)).await?;
    if input.viewers.is_some() {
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
    let changed=sqlx::query("UPDATE pairing SET status=$1,account_id=$2,profile_id=$3,shared=$5,actor_profile_id=$3 WHERE id=$4 AND status='pending' AND expires_at>clock_timestamp()").bind(if input.deny{"denied"}else{"approved"}).bind(fresh.account_id).bind(fresh.profile_id).bind(id).bind(shared).execute(&mut *tx).await?.rows_affected();
    if changed == 0 {
        return Err(ApiError(StatusCode::NOT_FOUND, "invalid_or_expired_code"));
    }
    tx.commit().await?;
    crate::api::response(json!({"approved":!input.deny}))
}

#[derive(Deserialize, utoipa::ToSchema)]
#[schema(rename_all = "camelCase")]
pub struct Cancellation {
    #[schema(max_length = 128)]
    device_code: String,
}

#[derive(Serialize, utoipa::ToSchema)]
pub struct PairingCancelled {
    pub cancelled: bool,
}

#[utoipa::path(
    post,
    path = "/device-pairings/cancel",
    operation_id = "cancel_device_pairing",
    tag = "pairing",
    summary = "Cancel a device pairing",
    description = "Cancels a pending pairing from the device that started it.",
    request_body = Cancellation,
    responses((status = 200, description = "OK", body = crate::pairing::PairingCancelled)),
    extensions(("x-pureportal" = json!({"mcp": "excluded", "area": "household", "reason": "Pairing needs the person at the device", "public": true})))
)]
pub async fn cancel(
    State(state): State<AppState>,
    Json(input): Json<Cancellation>,
) -> ApiResult<Json<PairingCancelled>> {
    if !tokens::valid_token(&input.device_code) {
        return Err(ApiError(StatusCode::BAD_REQUEST, "invalid_device_code"));
    }
    auth::throttle(&state, "pairing_cancel", 120).await?;
    let mut tx = state.db.begin().await?;
    let issued: Option<Option<Uuid>> =
        sqlx::query_scalar("SELECT session_id FROM pairing WHERE secret_hash=$1 FOR UPDATE")
            .bind(security::digest(&input.device_code))
            .fetch_optional(&mut *tx)
            .await?;
    let cancelled = issued.is_some();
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
    Ok(Json(PairingCancelled { cancelled }))
}

#[utoipa::path(
    get,
    path = "/devices",
    operation_id = "list_devices",
    tag = "devices",
    summary = "List signed-in devices",
    description = "Lists the TVs, phones, computers and browsers signed in to the server, with their profile and last use.",
    params(crate::api::Pagination),
    responses((status = 200, description = "OK", body = Page<crate::api::models::Device>)),
    extensions(("x-pureportal" = json!({"mcp": "catalog", "area": "household", "synonyms": ["sessions", "tvs", "phones", "signed in"]})))
)]
pub async fn devices(
    State(state): State<AppState>,
    headers: HeaderMap,
    Query(page): Query<crate::api::Pagination>,
) -> ApiResult<Json<Page<crate::api::models::Device>>> {
    let identity = auth::authenticate(&state, &headers).await?;
    identity.require_personal()?;
    let Json(items) = crate::api::response(json!(sqlx::query_scalar::<_, Value>("SELECT jsonb_build_object('id',s.id,'name',s.device_name,'expires_at',s.expires_at,'last_seen',s.last_seen,'revoked',s.revoked,'current',s.id=$2,'created_at',s.created_at,'user_agent',s.user_agent,'account_id',a.id,'profile_name',p.name,'device',s.device,'administration',s.administration AND a.admin,'shared',s.shared,'viewers',CASE WHEN s.shared AND $3 THEN ARRAY(SELECT v.account_id FROM shared_device_viewers v WHERE v.session_id=s.id ORDER BY v.account_id) ELSE '{}'::uuid[] END,'settings',CASE WHEN $3 THEN ds.platform END,'buffer_limited',$3 AND ds.buffer_limited_at IS NOT NULL) FROM sessions s JOIN accounts a ON a.id=s.account_id JOIN profiles p ON p.id=s.profile_id LEFT JOIN device_settings ds ON ds.session_id=s.id WHERE s.auth_session IS NULL AND s.agent_grant IS NULL AND (s.account_id=$1 OR (s.device AND $3)) AND NOT s.revoked AND s.expires_at>clock_timestamp() ORDER BY (s.id=$2) DESC,s.last_seen DESC,s.id").bind(identity.account_id).bind(identity.session_id).bind(identity.admin).fetch_all(&state.db).await?))?;
    Ok(Json(
        page.apply(items, |device: &crate::api::models::Device| device.id)?,
    ))
}

#[utoipa::path(
    delete,
    path = "/devices/{id}",
    operation_id = "sign_out_device",
    tag = "devices",
    summary = "Sign out a device",
    description = "Signs a device out of the server. It has to be paired again to be used.",
    params(("id" = Uuid, Path)),
    responses((status = 204, description = "No Content")),
    extensions(("x-pureportal" = json!({"mcp": "catalog", "area": "household", "synonyms": ["revoke", "remove device", "log out"], "confirm": true})))
)]
pub async fn revoke(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(id): Path<Uuid>,
) -> ApiResult<StatusCode> {
    let identity = auth::authenticate(&state, &headers).await?;
    identity.require_personal()?;
    sqlx::query(
        "UPDATE sessions SET revoked=true,unlocked_until=NULL WHERE id=$1 AND auth_session IS NULL AND (account_id=$2 OR (device AND $3))",
    )
    .bind(id)
    .bind(identity.account_id)
    .bind(identity.admin)
    .execute(&state.db)
    .await?;
    Ok(StatusCode::NO_CONTENT)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn user_codes_use_the_unambiguous_alphabet() {
        for _ in 0..64 {
            let code = generate_user_code();
            assert_eq!(code.len(), USER_CODE_LENGTH);
            assert!(code.bytes().all(|byte| USER_CODE_ALPHABET.contains(&byte)));
            let shown = display_user_code(&code);
            assert_eq!(normalize_user_code(&shown.to_lowercase()), Some(code));
        }
        assert_eq!(normalize_user_code("BCDF-GHJA"), None);
        assert_eq!(normalize_user_code("BCDFGHJ"), None);
    }
}
