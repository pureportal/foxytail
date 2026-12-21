use crate::{
    AppState,
    error::{ApiError, ApiResult},
    security,
};
use axum::{
    Json,
    extract::{Query, Request, State},
    http::{HeaderMap, StatusCode, header},
    middleware::Next,
    response::{IntoResponse, Response},
};
use chrono::{DateTime, Utc};
use pureportal_api::cursor::Page;
use pureportal_auth::{ClientInfo, password};
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};
use sqlx::FromRow;
use uuid::Uuid;

const ACCOUNT_ROWS: &str = "SELECT jsonb_build_object('id',a.id,'email',u.email,'name',p.name,'sign_in',EXISTS(SELECT 1 FROM auth_passwords m WHERE m.user_id=a.id) OR EXISTS(SELECT 1 FROM auth_passkeys m WHERE m.user_id=a.id) OR EXISTS(SELECT 1 FROM auth_identities m WHERE m.user_id=a.id),'admin',a.admin,'adult',a.adult,'child',a.child,'pin',a.pin_hash IS NOT NULL,'birth_year',a.birth_year,'rating_offset',a.rating_offset,'allowed_age',CASE WHEN a.child THEN allowed_rating(a.birth_year,a.rating_offset) END,'avatar',avatar_data_url(p.avatar)) FROM accounts a JOIN users u ON u.id=a.id JOIN profiles p ON p.account_id=a.id WHERE ($1::uuid IS NULL OR a.id=$1) ORDER BY lower(p.name),a.id";

pub mod access;
pub mod accounts;
pub mod appearance;
pub mod avatar;
pub mod identity_provider;
mod session_scope;
pub mod setup;
pub mod sign_in_providers;
pub mod viewers;
pub use accounts::{AccountInput, insert_account};
pub(crate) use session_scope::{background_session_identity, session_identity};

pub(crate) const DEVICE_ACCESS_HOURS: i32 = 24;
pub(crate) const DEVICE_REFRESH_DAYS: i32 = 28;

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, utoipa::ToSchema, sqlx::Type)]
#[serde(rename_all = "snake_case")]
#[sqlx(type_name = "text", rename_all = "snake_case")]
pub enum DeviceSettingsAccess {
    Open,
    Locked,
    Unavailable,
}

#[derive(Clone, FromRow, Serialize, utoipa::ToSchema)]
#[schema(rename_all = "camelCase")]
pub struct Identity {
    pub session_id: Uuid,
    pub account_id: Uuid,
    pub profile_id: Uuid,
    pub permissions_version: Uuid,
    pub profile_name: String,
    pub admin: bool,
    pub adult: bool,
    pub child: bool,
    pub pin: bool,
    pub unlocked: bool,
    pub unlocked_until: Option<DateTime<Utc>>,
    pub settings_approved: bool,
    pub settings_until: Option<DateTime<Utc>>,
    pub device_settings: DeviceSettingsAccess,
    pub shared: bool,
    pub age_limit: Option<i32>,
    pub party: Vec<Uuid>,
    pub unlock_minutes: i32,
    pub server_time: DateTime<Utc>,
    pub csrf: String,
    #[serde(skip)]
    pub browser: bool,
}
impl Identity {
    pub fn require_admin(&self) -> ApiResult<()> {
        if self.admin {
            Ok(())
        } else {
            Err(ApiError(StatusCode::FORBIDDEN, "administrator_required"))
        }
    }
    pub fn require_settings(&self) -> ApiResult<()> {
        self.require_admin()?;
        if self.settings_approved {
            Ok(())
        } else {
            Err(ApiError(StatusCode::FORBIDDEN, "approval_required"))
        }
    }
    pub fn require_approval(&self) -> ApiResult<()> {
        if self.settings_approved {
            Ok(())
        } else if self.browser {
            Err(ApiError(StatusCode::FORBIDDEN, "step_up_required"))
        } else {
            Err(ApiError(StatusCode::FORBIDDEN, "approval_required"))
        }
    }
    pub fn require_step_up(&self) -> ApiResult<()> {
        if !self.browser {
            Err(ApiError(StatusCode::FORBIDDEN, "account_session_required"))
        } else if self.settings_approved {
            Ok(())
        } else {
            Err(ApiError(StatusCode::FORBIDDEN, "step_up_required"))
        }
    }
    pub fn require_private_access(&self, protected: bool, owner: Uuid) -> ApiResult<()> {
        if protected && (!self.unlocked || self.profile_id != owner) {
            Err(ApiError(StatusCode::NOT_FOUND, "unavailable"))
        } else {
            Ok(())
        }
    }
    pub fn require_personal(&self) -> ApiResult<()> {
        if self.shared {
            Err(ApiError(StatusCode::FORBIDDEN, "shared_device"))
        } else {
            Ok(())
        }
    }
    pub fn require_grown_up(&self) -> ApiResult<()> {
        if self.child {
            Err(ApiError(StatusCode::FORBIDDEN, "unavailable"))
        } else {
            Ok(())
        }
    }
}
const IDENTITY_SELECT: &str = "SELECT s.id session_id,s.expires_at,s.access_expires_at,s.locked,s.auth_session IS NOT NULL browser,a.id account_id,p.id profile_id,p.permissions_version,p.name profile_name,(s.administration AND a.admin AND NOT s.shared) admin,a.adult,a.child,a.pin_hash IS NOT NULL pin,(a.adult AND s.unlocked_until>now() AND NOT EXISTS(SELECT 1 FROM session_party sp JOIN accounts v ON v.id=sp.account_id WHERE sp.session_id=s.id AND v.child)) IS TRUE unlocked,CASE WHEN a.adult AND s.unlocked_until>now() AND NOT EXISTS(SELECT 1 FROM session_party sp JOIN accounts v ON v.id=sp.account_id WHERE sp.session_id=s.id AND v.child) THEN s.unlocked_until END unlocked_until,(g.approved_until>now() AND NOT s.shared) IS TRUE settings_approved,CASE WHEN g.approved_until>now() AND (NOT s.shared OR a.admin) THEN g.approved_until END settings_until,CASE WHEN NOT s.shared OR (a.admin AND g.approved_until>now()) THEN 'open' WHEN a.admin THEN 'locked' ELSE 'unavailable' END device_settings,s.shared,(SELECT min(allowed_rating(v.birth_year,v.rating_offset)) FROM accounts v WHERE v.child AND (v.id=a.id OR v.id IN (SELECT sp.account_id FROM session_party sp WHERE sp.session_id=s.id))) age_limit,ARRAY(SELECT sp.account_id FROM session_party sp WHERE sp.session_id=s.id ORDER BY sp.account_id) party,a.unlock_minutes,clock_timestamp() server_time,s.csrf,(s.auth_session IS NULL OR (k.revoked_at IS NULL AND NOT k.pending_mfa AND k.idle_expires_at>clock_timestamp() AND k.expires_at>clock_timestamp())) account_valid FROM sessions s JOIN accounts a ON a.id=s.account_id JOIN profiles p ON p.id=s.profile_id LEFT JOIN auth_sessions k ON k.id_hash=s.auth_session CROSS JOIN LATERAL (SELECT CASE WHEN s.auth_session IS NULL THEN s.settings_until WHEN NOT k.pending_mfa THEN k.auth_time+interval '10 minutes' END approved_until) g";

#[derive(FromRow)]
struct AuthenticatedSession {
    #[sqlx(flatten)]
    identity: Identity,
    locked: bool,
    access_expires_at: DateTime<Utc>,
}

fn bearer_token(headers: &HeaderMap) -> Option<&str> {
    headers
        .get(header::AUTHORIZATION)
        .and_then(|value| value.to_str().ok())
        .and_then(|value| value.strip_prefix("Bearer "))
}

fn account_cookie(headers: &HeaderMap) -> bool {
    headers
        .get_all(header::COOKIE)
        .iter()
        .filter_map(|value| value.to_str().ok())
        .flat_map(|value| value.split(';'))
        .filter_map(|value| value.trim().split_once('='))
        .any(|(name, _)| name == identity_provider::SESSION_COOKIE)
}

pub async fn authenticate(state: &AppState, headers: &HeaderMap) -> ApiResult<Identity> {
    authenticate_session(state, headers, false).await
}

impl axum::extract::FromRequestParts<AppState> for Identity {
    type Rejection = ApiError;

    async fn from_request_parts(
        parts: &mut axum::http::request::Parts,
        state: &AppState,
    ) -> ApiResult<Self> {
        authenticate(state, &parts.headers).await
    }
}

async fn authenticate_session(
    state: &AppState,
    headers: &HeaderMap,
    allow_locked: bool,
) -> ApiResult<Identity> {
    let session = match bearer_token(headers) {
        Some(token) => bearer_session(state, token).await?,
        None => account_session(state, headers).await?,
    }
    .ok_or(ApiError(StatusCode::UNAUTHORIZED, "sign_in_required"))?;
    let identity = session.identity;
    if session.locked && !allow_locked {
        return Err(ApiError(StatusCode::FORBIDDEN, "session_locked"));
    }
    if session.access_expires_at <= identity.server_time {
        return Err(ApiError(StatusCode::UNAUTHORIZED, "access_token_expired"));
    }
    for (name, rejection, current) in [
        (
            "x-foxytail-profile",
            "invalid_profile_scope",
            identity.profile_id,
        ),
        (
            "x-foxytail-permissions",
            "invalid_permission_scope",
            identity.permissions_version,
        ),
    ] {
        if let Some(expected) = headers.get(name) {
            let expected = expected
                .to_str()
                .ok()
                .and_then(|value| Uuid::parse_str(value).ok())
                .ok_or(ApiError(StatusCode::BAD_REQUEST, rejection))?;
            if expected != current {
                return Err(ApiError(StatusCode::CONFLICT, "session_changed"));
            }
        }
    }
    record_activity(state, headers, &identity).await?;
    Ok(identity)
}

async fn bearer_session(state: &AppState, token: &str) -> ApiResult<Option<AuthenticatedSession>> {
    let query =
        format!("{IDENTITY_SELECT} WHERE s.token_hash=$1 AND NOT s.revoked AND s.expires_at>now()");
    Ok(sqlx::query_as(sqlx::AssertSqlSafe(query))
        .bind(security::digest(token))
        .fetch_optional(&state.db)
        .await?)
}

async fn account_session(
    state: &AppState,
    headers: &HeaderMap,
) -> ApiResult<Option<AuthenticatedSession>> {
    let signed_in = state
        .auth
        .signed_in(headers, &ClientInfo::default())
        .await
        .map_err(|error| {
            tracing::error!(error = %error, "Account session lookup failed");
            ApiError(StatusCode::INTERNAL_SERVER_ERROR, "session_lookup_failed")
        })?;
    let Some(signed_in) = signed_in else {
        return Ok(None);
    };
    let session_hash = signed_in.session.id_hash;
    sqlx::query("INSERT INTO sessions(id,account_id,profile_id,auth_session,csrf,device_name,device,administration,expires_at,access_expires_at,user_agent) SELECT $1,a.id,p.id,k.id_hash,$2,'Browser',false,true,k.expires_at,k.expires_at,k.user_agent FROM auth_sessions k JOIN accounts a ON a.id=k.user_id JOIN profiles p ON p.account_id=a.id WHERE k.id_hash=$3 ON CONFLICT (auth_session) DO NOTHING")
        .bind(Uuid::new_v4())
        .bind(security::token())
        .bind(&session_hash)
        .execute(&state.db)
        .await?;
    let query = format!("{IDENTITY_SELECT} WHERE s.auth_session=$1 AND NOT s.revoked");
    Ok(sqlx::query_as(sqlx::AssertSqlSafe(query))
        .bind(&session_hash)
        .fetch_optional(&state.db)
        .await?)
}

async fn record_activity(
    state: &AppState,
    headers: &HeaderMap,
    identity: &Identity,
) -> ApiResult<()> {
    let user_agent = headers
        .get(header::USER_AGENT)
        .and_then(|value| value.to_str().ok())
        .map(str::trim)
        .filter(|value| !value.is_empty() && value.len() <= 1024);
    sqlx::query("UPDATE sessions SET last_seen=clock_timestamp(),user_agent=COALESCE($2,user_agent) WHERE id=$1 AND NOT revoked AND (last_seen<clock_timestamp()-interval '1 minute' OR ($2::text IS NOT NULL AND user_agent IS DISTINCT FROM $2))")
        .bind(identity.session_id)
        .bind(user_agent)
        .execute(&state.db)
        .await?;
    Ok(())
}

pub async fn csrf(State(state): State<AppState>, request: Request, next: Next) -> Response {
    let path = request.uri().path();
    if path.starts_with("/oauth/") || path == "/mcp" {
        return next.run(request).await;
    }
    if !matches!(
        *request.method(),
        axum::http::Method::GET | axum::http::Method::HEAD | axum::http::Method::OPTIONS
    ) {
        let headers = request.headers();
        if let Some(origin) = headers.get(header::ORIGIN).and_then(|v| v.to_str().ok())
            && !state.config.allows_client_origin(origin)
        {
            return ApiError(StatusCode::FORBIDDEN, "origin_rejected").into_response();
        }
        if !request.uri().path().starts_with("/auth/")
            && account_cookie(headers)
            && !headers.contains_key(header::AUTHORIZATION)
        {
            match authenticate(&state, headers).await {
                Ok(identity)
                    if headers.get("x-csrf-token").and_then(|v| v.to_str().ok())
                        == Some(&identity.csrf) => {}
                Ok(_) => return ApiError(StatusCode::FORBIDDEN, "csrf_rejected").into_response(),
                Err(error) => return error.into_response(),
            }
        }
    }
    next.run(request).await
}

pub async fn throttle(state: &AppState, key: &str, limit: i64) -> ApiResult<()> {
    let mut redis = state.redis.clone();
    let key = format!(
        "foxytail:{}:rate:{}",
        state.server_id,
        security::digest(key)
    );
    let script = redis::Script::new(
        "local n=redis.call('INCR',KEYS[1]); if n==1 then redis.call('EXPIRE',KEYS[1],60) end; return n",
    );
    let count: i64 = script
        .key(key)
        .invoke_async(&mut redis)
        .await
        .map_err(|_| ApiError(StatusCode::SERVICE_UNAVAILABLE, "rate_limit_unavailable"))?;
    if count > limit {
        Err(ApiError(StatusCode::TOO_MANY_REQUESTS, "try_again_later"))
    } else {
        Ok(())
    }
}

pub async fn new_session(
    state: &AppState,
    account: Uuid,
    profile: Uuid,
    name: &str,
    device: bool,
) -> ApiResult<(String, Identity)> {
    let mut transaction = state.db.begin().await?;
    let client = device.then_some(crate::pairing::clients::Client::Television);
    let (token, _) = insert_session(&mut transaction, account, profile, name, client).await?;
    transaction.commit().await?;
    let mut headers = HeaderMap::new();
    headers.insert(
        header::AUTHORIZATION,
        format!("Bearer {token}").parse().unwrap(),
    );
    Ok((token, authenticate(state, &headers).await?))
}

pub(crate) async fn insert_session(
    connection: &mut sqlx::PgConnection,
    account: Uuid,
    profile: Uuid,
    name: &str,
    client: Option<crate::pairing::clients::Client>,
) -> ApiResult<(String, Uuid)> {
    let token = security::token();
    let session = Uuid::new_v4();
    sqlx::query("INSERT INTO sessions(id,account_id,profile_id,token_hash,csrf,device_name,device,administration,client_id,expires_at,access_expires_at,settings_until) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,clock_timestamp()+make_interval(days=>$10),clock_timestamp()+make_interval(hours=>$11),CASE WHEN $7 THEN NULL ELSE clock_timestamp()+interval '15 minutes' END)")
        .bind(session).bind(account).bind(profile).bind(security::digest(&token)).bind(security::token()).bind(name).bind(client.is_some()).bind(client.is_none_or(|client| client.administration())).bind(client.map(|client| client.id())).bind(DEVICE_REFRESH_DAYS).bind(DEVICE_ACCESS_HOURS).execute(connection).await?;
    Ok((token, session))
}

#[utoipa::path(
    get,
    path = "/me",
    operation_id = "get_me",
    tag = "me",
    summary = "Get the caller",
    description = "Returns the signed-in account and profile with its permissions, such as administrator, adult and protected-content access.",
    responses((status = 200, description = "OK", body = crate::auth::Identity)),
    extensions(("x-pureportal" = json!({"mcp": "catalog", "area": "household", "synonyms": ["who am i", "my profile", "account"]})))
)]
pub async fn me(State(state): State<AppState>, headers: HeaderMap) -> ApiResult<Json<Identity>> {
    Ok(Json(authenticate(&state, &headers).await?))
}

#[utoipa::path(
    post,
    path = "/accounts",
    operation_id = "create_account",
    tag = "accounts",
    summary = "Create an account",
    description = "Adds an account to the household.",
    request_body = AccountInput,
    responses((status = 201, description = "Created", body = crate::api::models::Id)),
    extensions(("x-pureportal" = json!({"mcp": "excluded", "area": "household", "reason": "Accounts are created by a person in the app"})))
)]
pub async fn create_account(
    State(state): State<AppState>,
    headers: HeaderMap,
    Json(input): Json<AccountInput>,
) -> ApiResult<axum::response::Response> {
    authenticate(&state, &headers).await?.require_settings()?;
    let id = insert_account(&state, input).await?;
    Ok(crate::api::created(
        format!("/api/v1/accounts/{id}"),
        crate::api::models::Id { id },
    ))
}

#[utoipa::path(
    get,
    path = "/accounts",
    operation_id = "list_accounts",
    tag = "accounts",
    summary = "List household accounts",
    description = "Lists the household's accounts with their roles and profiles. Administrators only.",
    params(crate::api::Pagination),
    responses((status = 200, description = "OK", body = Page<crate::api::models::Account>)),
    extensions(("x-pureportal" = json!({"mcp": "catalog", "area": "household", "synonyms": ["users", "people", "family"]})))
)]
pub async fn accounts(
    State(state): State<AppState>,
    headers: HeaderMap,
    Query(page): Query<crate::api::Pagination>,
) -> ApiResult<Json<Page<crate::api::models::Account>>> {
    authenticate(&state, &headers).await?.require_admin()?;
    let items = account_list(&state.db, None).await?;
    Ok(Json(page.apply(items, |account| account.id)?))
}

pub(crate) async fn account_list(
    db: &sqlx::PgPool,
    only: Option<Uuid>,
) -> ApiResult<Vec<crate::api::models::Account>> {
    let accounts: Vec<Value> = sqlx::query_scalar(ACCOUNT_ROWS)
        .bind(only)
        .fetch_all(db)
        .await?;
    crate::api::response(json!(accounts)).map(|Json(accounts)| accounts)
}

pub(crate) fn valid_pin(pin: &str) -> bool {
    (4..=12).contains(&pin.len()) && pin.bytes().all(|byte| byte.is_ascii_digit())
}

pub(crate) async fn hash_pin(pin: &str) -> ApiResult<String> {
    password::hash_password(pin)
        .await
        .map_err(|_| ApiError(StatusCode::INTERNAL_SERVER_ERROR, "hash_failure"))
}

pub(crate) async fn pin_matches(pin: &str, hash: Option<&str>) -> bool {
    match hash {
        Some(hash) => password::verify_password(pin, hash)
            .await
            .is_ok_and(|(valid, _)| valid),
        None => false,
    }
}

#[derive(Deserialize, utoipa::ToSchema)]
#[schema(rename_all = "camelCase")]
#[serde(deny_unknown_fields)]
pub struct PinInput {
    #[schema(max_length = 12)]
    pin: String,
}

#[derive(Serialize, utoipa::ToSchema)]
#[schema(rename_all = "camelCase")]
pub struct PinState {
    pub pin_set: bool,
}

#[derive(Serialize, utoipa::ToSchema)]
pub struct Lock {
    pub locked: bool,
}

#[utoipa::path(
    put,
    path = "/settings/protected-pin",
    operation_id = "set_protected_pin",
    tag = "protected-content",
    summary = "Set the protected-content PIN",
    description = "Sets the caller's PIN for protected content.",
    request_body = PinInput,
    responses((status = 200, description = "OK", body = crate::auth::PinState)),
    extensions(("x-pureportal" = json!({"mcp": "excluded", "area": "household", "reason": "PINs are managed by a person in the app"})))
)]
pub async fn set_pin(
    State(state): State<AppState>,
    headers: HeaderMap,
    Json(input): Json<PinInput>,
) -> ApiResult<Json<PinState>> {
    let identity = authenticate(&state, &headers).await?;
    identity.require_personal()?;
    identity.require_step_up()?;
    if !valid_pin(&input.pin) {
        return Err(ApiError(StatusCode::BAD_REQUEST, "pin_format"));
    }
    throttle(&state, &format!("pin_change:{}", identity.account_id), 5).await?;
    let hash = hash_pin(&input.pin).await?;
    let mut tx = state.db.begin().await?;
    let current = session_identity(&mut tx, identity.session_id, identity.profile_id).await?;
    if current.permissions_version != identity.permissions_version {
        return Err(ApiError(StatusCode::CONFLICT, "session_changed"));
    }
    sqlx::query("UPDATE accounts SET pin_hash=$1 WHERE id=$2")
        .bind(hash)
        .bind(identity.account_id)
        .execute(&mut *tx)
        .await?;
    sqlx::query("UPDATE sessions SET unlocked_until=NULL WHERE account_id=$1")
        .bind(identity.account_id)
        .execute(&mut *tx)
        .await?;
    sqlx::query("UPDATE playback_sessions ps SET cancelled=true FROM sessions s WHERE s.id=ps.session_id AND s.account_id=$1 AND ps.file_id IN (SELECT f.id FROM media_files f JOIN items i ON i.id=f.item_id JOIN libraries l ON l.id=i.library_id WHERE l.protected)")
        .bind(identity.account_id).execute(&mut *tx).await?;
    tx.commit().await?;
    Ok(Json(PinState { pin_set: true }))
}

#[utoipa::path(
    post,
    path = "/protected-libraries/unlock",
    operation_id = "unlock_protected_content",
    tag = "protected-content",
    summary = "Unlock protected content",
    description = "Shows protected content on this device for a while after checking the PIN.",
    request_body = PinInput,
    responses((status = 200, description = "OK", body = crate::api::models::Expiry)),
    extensions(("x-pureportal" = json!({"mcp": "excluded", "area": "household", "reason": "Unlocking takes the person's PIN"})))
)]
pub async fn unlock(
    State(state): State<AppState>,
    headers: HeaderMap,
    Json(input): Json<PinInput>,
) -> ApiResult<Json<crate::api::models::Expiry>> {
    let identity = authenticate(&state, &headers).await?;
    throttle(&state, &format!("pin:{}", identity.account_id), 5).await?;
    if !identity.adult || identity.age_limit.is_some() {
        return Err(ApiError(StatusCode::FORBIDDEN, "unavailable"));
    }
    if !valid_pin(&input.pin) {
        return Err(ApiError(StatusCode::FORBIDDEN, "invalid_pin"));
    }
    let hash: Option<String> = sqlx::query_scalar("SELECT pin_hash FROM accounts WHERE id=$1")
        .bind(identity.account_id)
        .fetch_one(&state.db)
        .await?;
    if !pin_matches(&input.pin, hash.as_deref()).await {
        return Err(ApiError(StatusCode::FORBIDDEN, "invalid_pin"));
    }
    let expiry:DateTime<Utc>=sqlx::query_scalar("UPDATE sessions s SET unlocked_until=now()+make_interval(mins=>a.unlock_minutes) FROM accounts a WHERE s.id=$1 AND a.id=s.account_id RETURNING s.unlocked_until").bind(identity.session_id).fetch_one(&state.db).await?;
    crate::api::response(json!({"expires_at":expiry}))
}

#[utoipa::path(
    post,
    path = "/protected-libraries/lock",
    operation_id = "lock_protected_content",
    tag = "protected-content",
    summary = "Lock protected content",
    description = "Hides protected content on this device again.",
    responses((status = 200, description = "OK", body = crate::auth::Lock)),
    extensions(("x-pureportal" = json!({"mcp": "excluded", "area": "household", "reason": "Changes the caller's own device session"})))
)]
pub async fn lock(State(state): State<AppState>, headers: HeaderMap) -> ApiResult<Json<Lock>> {
    let identity = authenticate(&state, &headers).await?;
    let mut tx = state.db.begin().await?;
    sqlx::query("UPDATE sessions SET unlocked_until=NULL WHERE id=$1")
        .bind(identity.session_id)
        .execute(&mut *tx)
        .await?;
    sqlx::query("UPDATE playback_sessions SET cancelled=true WHERE session_id=$1 AND file_id IN (SELECT f.id FROM media_files f JOIN items i ON i.id=f.item_id JOIN libraries l ON l.id=i.library_id WHERE l.protected)").bind(identity.session_id).execute(&mut *tx).await?;
    tx.commit().await?;
    Ok(Json(Lock { locked: true }))
}
