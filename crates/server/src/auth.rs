use crate::{
    AppState,
    error::{ApiError, ApiResult},
    security,
};
use axum::{
    Json,
    extract::{Path, Request, State},
    http::{HeaderMap, StatusCode, header},
    middleware::Next,
    response::{IntoResponse, Response},
};
use chrono::{DateTime, Utc};
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};
use sqlx::FromRow;
use uuid::Uuid;

pub mod accounts;
mod browser;
pub mod recovery;
mod session_scope;
pub mod setup;
pub use accounts::{AccountInput, insert_account};
pub(crate) use session_scope::{background_session_identity, session_identity};

#[derive(Clone, FromRow, Serialize, utoipa::ToSchema)]
pub struct Identity {
    pub session_id: Uuid,
    pub account_id: Uuid,
    pub profile_id: Uuid,
    pub permissions_version: Uuid,
    pub username: String,
    pub profile_name: String,
    pub admin: bool,
    pub adult: bool,
    pub unlocked: bool,
    pub unlocked_until: Option<DateTime<Utc>>,
    pub server_time: DateTime<Utc>,
    pub csrf: String,
}
impl Identity {
    pub fn require_admin(&self) -> ApiResult<()> {
        if self.admin {
            Ok(())
        } else {
            Err(ApiError(StatusCode::FORBIDDEN, "administrator_required"))
        }
    }
}
const IDENTITY_SELECT: &str = "SELECT s.id session_id,s.expires_at,s.device,s.access_expires_at,a.id account_id,p.id profile_id,p.permissions_version,a.username,p.name profile_name,(s.administration AND a.admin AND a.adult AND p.adult) admin,(a.adult AND p.adult) adult,(a.adult AND p.adult AND s.unlocked_until>now()) IS TRUE unlocked,CASE WHEN a.adult AND p.adult AND s.unlocked_until>now() THEN s.unlocked_until END unlocked_until,clock_timestamp() server_time,s.csrf FROM sessions s JOIN accounts a ON a.id=s.account_id JOIN profiles p ON p.id=s.profile_id";

#[derive(FromRow)]
struct AuthenticatedSession {
    #[sqlx(flatten)]
    identity: Identity,
    device: bool,
    access_expires_at: Option<DateTime<Utc>>,
}

fn session_token(headers: &HeaderMap) -> Option<&str> {
    headers
        .get(header::AUTHORIZATION)
        .and_then(|v| v.to_str().ok())
        .and_then(|v| v.strip_prefix("Bearer "))
        .or_else(|| {
            headers
                .get(header::COOKIE)
                .and_then(|v| v.to_str().ok())
                .and_then(|v| {
                    v.split(';')
                        .find_map(|s| s.trim().strip_prefix("media_session="))
                })
        })
}
pub async fn authenticate(state: &AppState, headers: &HeaderMap) -> ApiResult<Identity> {
    let token =
        session_token(headers).ok_or(ApiError(StatusCode::UNAUTHORIZED, "sign_in_required"))?;
    let query =
        format!("{IDENTITY_SELECT} WHERE s.token_hash=$1 AND NOT s.revoked AND s.expires_at>now()");
    let session: AuthenticatedSession = sqlx::query_as(sqlx::AssertSqlSafe(query))
        .bind(security::digest(token))
        .fetch_optional(&state.db)
        .await?
        .ok_or(ApiError(StatusCode::UNAUTHORIZED, "sign_in_required"))?;
    let identity = session.identity;
    if session.device
        && session
            .access_expires_at
            .is_none_or(|expiry| expiry <= identity.server_time)
    {
        return Err(ApiError(StatusCode::UNAUTHORIZED, "access_token_expired"));
    }
    if let Some(expected) = headers.get("x-foxytail-profile") {
        let expected = expected
            .to_str()
            .ok()
            .and_then(|value| Uuid::parse_str(value).ok())
            .ok_or(ApiError(StatusCode::BAD_REQUEST, "invalid_profile_scope"))?;
        if expected != identity.profile_id {
            return Err(ApiError(StatusCode::CONFLICT, "session_changed"));
        }
    }
    if let Some(expected) = headers.get("x-foxytail-permissions") {
        let expected = expected
            .to_str()
            .ok()
            .and_then(|value| Uuid::parse_str(value).ok())
            .ok_or(ApiError(
                StatusCode::BAD_REQUEST,
                "invalid_permission_scope",
            ))?;
        if expected != identity.permissions_version {
            return Err(ApiError(StatusCode::CONFLICT, "session_changed"));
        }
    }
    browser::record_activity(state, headers, &identity).await?;
    Ok(identity)
}
pub async fn csrf(State(state): State<AppState>, request: Request, next: Next) -> Response {
    if !matches!(
        *request.method(),
        axum::http::Method::GET | axum::http::Method::HEAD | axum::http::Method::OPTIONS
    ) {
        let headers = request.headers();
        if let Some(origin) = headers.get(header::ORIGIN).and_then(|v| v.to_str().ok())
            && !state.config.allows_client_origin(origin, headers)
        {
            return ApiError(StatusCode::FORBIDDEN, "origin_rejected").into_response();
        }
        if !matches!(request.uri().path(), "/api/v1/auth/login" | "/api/v1/setup")
            && session_token(headers).is_some()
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
    let (token, session) = insert_session(&mut transaction, account, profile, name, device).await?;
    if device {
        crate::pairing::credentials::issue(
            &mut transaction,
            state.server_id,
            session,
            token.clone(),
        )
        .await?;
    }
    transaction.commit().await?;
    let mut headers = HeaderMap::new();
    headers.insert(
        header::AUTHORIZATION,
        format!("Bearer {token}").parse().unwrap(),
    );
    Ok((token, authenticate(state, &headers).await?))
}

async fn insert_session(
    connection: &mut sqlx::PgConnection,
    account: Uuid,
    profile: Uuid,
    name: &str,
    device: bool,
) -> ApiResult<(String, Uuid)> {
    let token = security::token();
    let csrf = security::token();
    let session = Uuid::new_v4();
    sqlx::query("INSERT INTO sessions(id,account_id,profile_id,token_hash,csrf,device_name,device,administration,expires_at,access_expires_at) VALUES($1,$2,$3,$4,$5,$6,$7,$8,clock_timestamp()+CASE WHEN $7 THEN interval '90 days' ELSE interval '7 days' END,CASE WHEN $7 THEN clock_timestamp()+interval '15 minutes' END)")
        .bind(session).bind(account).bind(profile).bind(security::digest(&token)).bind(csrf).bind(name).bind(device).bind(!device).execute(connection).await?;
    Ok((token, session))
}
#[derive(Deserialize, utoipa::ToSchema)]
pub struct Login {
    username: String,
    password: String,
}
#[utoipa::path(post, path = "/api/v1/auth/login", operation_id = "auth_login", tag = "auth", request_body = Login, responses((status = 200, body = crate::auth::Identity), (status = "default", body = crate::api::models::Error)), security(()))]
pub async fn login(
    State(state): State<AppState>,
    headers: HeaderMap,
    Json(input): Json<Login>,
) -> ApiResult<Response> {
    if input.username.is_empty()
        || input.username.len() > 64
        || input.password.is_empty()
        || input.password.len() > 1024
    {
        return Err(ApiError(StatusCode::UNAUTHORIZED, "invalid_credentials"));
    }
    throttle(&state, "login_global", 60).await?;
    throttle(
        &state,
        &format!("login:{}", input.username.to_lowercase()),
        8,
    )
    .await?;
    let account: Option<(Uuid, String)> =
        sqlx::query_as("SELECT id,password_hash FROM accounts WHERE username=$1")
            .bind(&input.username)
            .fetch_optional(&state.db)
            .await?;
    let dummy = "$argon2id$v=19$m=19456,t=2,p=1$c29tZXNhbHRzYWx0c2FsdA$XQjPKZ4S54SyZGEfAGY8wHJ2elWJ2gqTXMOu2Il7WfM";
    let hash = account
        .as_ref()
        .map(|a| a.1.as_str())
        .unwrap_or(dummy)
        .to_owned();
    let valid = tokio::task::spawn_blocking(move || security::verify(&input.password, &hash))
        .await
        .unwrap_or(false);
    let (account, verified_hash) = account
        .filter(|_| valid)
        .ok_or(ApiError(StatusCode::UNAUTHORIZED, "invalid_credentials"))?;
    let mut tx = state.db.begin().await?;
    let current_hash: Option<String> =
        sqlx::query_scalar("SELECT password_hash FROM accounts WHERE id=$1 FOR SHARE")
            .bind(account)
            .fetch_optional(&mut *tx)
            .await?;
    if current_hash.as_deref() != Some(verified_hash.as_str()) {
        return Err(ApiError(StatusCode::UNAUTHORIZED, "invalid_credentials"));
    }
    let profile = sqlx::query_scalar(
        "SELECT id FROM profiles WHERE account_id=$1 ORDER BY adult DESC,name LIMIT 1",
    )
    .bind(account)
    .fetch_one(&mut *tx)
    .await?;
    let browser_key = browser::browser_key(&headers);
    let (token, session) =
        browser::insert_browser_session(&mut tx, account, profile, &headers, &browser_key).await?;
    let identity = session_identity(&mut tx, session, profile).await?;
    tx.commit().await?;
    Ok(login_response(
        &state,
        &headers,
        token,
        identity,
        browser_key,
    ))
}

pub(crate) fn login_response(
    state: &AppState,
    headers: &HeaderMap,
    token: String,
    identity: Identity,
    browser_key: String,
) -> Response {
    let secure = if state.config.secure_cookies(headers) {
        "; Secure"
    } else {
        ""
    };
    let mut response = Json(identity).into_response();
    for cookie in [
        format!("media_session={token}; Path=/; HttpOnly; SameSite=Strict; Max-Age=604800{secure}"),
        format!(
            "media_browser={browser_key}; Path=/; HttpOnly; SameSite=Strict; Max-Age=31536000{secure}"
        ),
    ] {
        response
            .headers_mut()
            .append(header::SET_COOKIE, cookie.parse().unwrap());
    }
    response
}
#[utoipa::path(get, path = "/api/v1/auth/me", operation_id = "auth_me", tag = "auth", responses((status = 200, body = crate::auth::Identity), (status = "default", body = crate::api::models::Error)), security(("bearer" = []), ("cookie" = [])))]
pub async fn me(State(state): State<AppState>, headers: HeaderMap) -> ApiResult<Json<Identity>> {
    Ok(Json(authenticate(&state, &headers).await?))
}
#[utoipa::path(post, path = "/api/v1/auth/logout", operation_id = "auth_logout", tag = "auth", responses((status = 204), (status = "default", body = crate::api::models::Error)), security(("bearer" = []), ("cookie" = [], "csrf" = [])))]
pub async fn logout(State(state): State<AppState>, headers: HeaderMap) -> ApiResult<Response> {
    let identity = authenticate(&state, &headers).await?;
    sqlx::query("UPDATE sessions SET revoked=true,unlocked_until=NULL WHERE id=$1")
        .bind(identity.session_id)
        .execute(&state.db)
        .await?;
    Ok((
        [(
            header::SET_COOKIE,
            "media_session=; Path=/; HttpOnly; SameSite=Strict; Max-Age=0",
        )],
        StatusCode::NO_CONTENT,
    )
        .into_response())
}
#[utoipa::path(post, path = "/api/v1/accounts", operation_id = "auth_create_account", tag = "auth", request_body = AccountInput, responses((status = 200, body = crate::api::models::Id), (status = "default", body = crate::api::models::Error)), security(("bearer" = []), ("cookie" = [], "csrf" = [])))]
pub async fn create_account(
    State(state): State<AppState>,
    headers: HeaderMap,
    Json(input): Json<AccountInput>,
) -> ApiResult<Json<crate::api::models::Id>> {
    authenticate(&state, &headers).await?.require_admin()?;
    let id = insert_account(&state, input).await?;
    crate::api::response(json!({"id":id}))
}
#[utoipa::path(get, path = "/api/v1/accounts", operation_id = "auth_accounts", tag = "auth", responses((status = 200, body = Vec<crate::api::models::Account>), (status = "default", body = crate::api::models::Error)), security(("bearer" = []), ("cookie" = [])))]
pub async fn accounts(
    State(state): State<AppState>,
    headers: HeaderMap,
) -> ApiResult<Json<Vec<crate::api::models::Account>>> {
    authenticate(&state, &headers).await?.require_admin()?;
    let accounts:Vec<Value>=sqlx::query_scalar("SELECT jsonb_build_object('id',a.id,'username',a.username,'adult',a.adult,'admin',a.admin,'profiles',COALESCE((SELECT jsonb_agg(jsonb_build_object('id',p.id,'name',p.name,'adult',p.adult,'libraries',COALESCE((SELECT jsonb_agg(g.library_id ORDER BY g.library_id) FROM library_grants g WHERE g.profile_id=p.id),'[]'::jsonb)) ORDER BY p.name) FROM profiles p WHERE p.account_id=a.id),'[]'::jsonb)) FROM accounts a ORDER BY a.username").fetch_all(&state.db).await?;
    crate::api::response(json!(accounts))
}
#[utoipa::path(get, path = "/api/v1/profiles", operation_id = "auth_profiles", tag = "auth", responses((status = 200, body = Vec<crate::api::models::Profile>), (status = "default", body = crate::api::models::Error)), security(("bearer" = []), ("cookie" = [])))]
pub async fn profiles(
    State(state): State<AppState>,
    headers: HeaderMap,
) -> ApiResult<Json<Vec<crate::api::models::Profile>>> {
    let identity = authenticate(&state, &headers).await?;
    crate::api::response(json!(sqlx::query_scalar::<_, Value>("SELECT jsonb_build_object('id',id,'name',name,'adult',adult) FROM profiles WHERE account_id=$1 ORDER BY name").bind(identity.account_id).fetch_all(&state.db).await?))
}
#[derive(Deserialize, utoipa::ToSchema)]
pub struct ProfileInput {
    name: String,
    adult: bool,
}
#[utoipa::path(post, path = "/api/v1/profiles", operation_id = "auth_create_profile", tag = "auth", request_body = ProfileInput, responses((status = 200, body = crate::api::models::Id), (status = "default", body = crate::api::models::Error)), security(("bearer" = []), ("cookie" = [], "csrf" = [])))]
pub async fn create_profile(
    State(state): State<AppState>,
    headers: HeaderMap,
    Json(input): Json<ProfileInput>,
) -> ApiResult<Json<crate::api::models::Id>> {
    let identity = authenticate(&state, &headers).await?;
    identity.require_admin()?;
    if input.name.trim().is_empty() || input.name.len() > 64 || input.adult && !identity.adult {
        return Err(ApiError(StatusCode::BAD_REQUEST, "invalid_profile"));
    }
    let mut transaction = state.db.begin().await?;
    let current =
        session_identity(&mut transaction, identity.session_id, identity.profile_id).await?;
    if current.permissions_version != identity.permissions_version
        || current.admin != identity.admin
    {
        return Err(ApiError(StatusCode::CONFLICT, "session_changed"));
    }
    current.require_admin()?;
    let id = Uuid::new_v4();
    sqlx::query("INSERT INTO profiles(id,account_id,name,adult) VALUES($1,$2,$3,$4)")
        .bind(id)
        .bind(identity.account_id)
        .bind(input.name)
        .bind(input.adult)
        .execute(&mut *transaction)
        .await?;
    transaction.commit().await?;
    crate::api::response(json!({"id":id}))
}
#[utoipa::path(post, path = "/api/v1/profiles/{id}/activate", operation_id = "auth_activate_profile", tag = "auth", params(("id" = Uuid, Path)), responses((status = 200, body = crate::auth::Identity), (status = "default", body = crate::api::models::Error)), security(("bearer" = []), ("cookie" = [], "csrf" = [])))]
pub async fn activate_profile(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(id): Path<Uuid>,
) -> ApiResult<Json<Identity>> {
    let identity = authenticate(&state, &headers).await?;
    let mut tx = state.db.begin().await?;
    sqlx::query("SELECT id FROM pairing_policy WHERE id FOR UPDATE")
        .execute(&mut *tx)
        .await?;
    let account: Option<Uuid> = sqlx::query_scalar("SELECT id FROM accounts WHERE id=$1 FOR SHARE")
        .bind(identity.account_id)
        .fetch_optional(&mut *tx)
        .await?;
    account.ok_or(ApiError(StatusCode::UNAUTHORIZED, "sign_in_required"))?;
    let target: Option<bool> =
        sqlx::query_scalar("SELECT adult FROM profiles WHERE id=$1 AND account_id=$2 FOR SHARE")
            .bind(id)
            .bind(identity.account_id)
            .fetch_optional(&mut *tx)
            .await?;
    let Some(target_adult) = target else {
        return Err(ApiError(StatusCode::NOT_FOUND, "unavailable"));
    };
    let profile: Option<Uuid> = sqlx::query_scalar(
        "SELECT profile_id FROM sessions WHERE id=$1 AND NOT revoked FOR UPDATE",
    )
    .bind(identity.session_id)
    .fetch_optional(&mut *tx)
    .await?;
    let profile = profile.ok_or(ApiError(StatusCode::UNAUTHORIZED, "sign_in_required"))?;
    if profile != identity.profile_id {
        return Err(ApiError(StatusCode::CONFLICT, "session_changed"));
    }
    let query = format!(
        "{IDENTITY_SELECT} WHERE s.id=$1 AND p.id=$2 AND NOT s.revoked AND s.expires_at>clock_timestamp()"
    );
    let current: Identity = sqlx::query_as(sqlx::AssertSqlSafe(query))
        .bind(identity.session_id)
        .bind(identity.profile_id)
        .fetch_optional(&mut *tx)
        .await?
        .ok_or(ApiError(StatusCode::UNAUTHORIZED, "sign_in_required"))?;
    if current.permissions_version != identity.permissions_version {
        return Err(ApiError(StatusCode::CONFLICT, "session_changed"));
    }
    if target_adult && !current.adult {
        return Err(ApiError(StatusCode::FORBIDDEN, "reauthentication_required"));
    }
    if id != identity.profile_id {
        sqlx::query("UPDATE pairing_invitations i SET cancelled=true WHERE issuer_session_id=$1 AND NOT cancelled AND NOT EXISTS(SELECT 1 FROM pairing p WHERE p.invitation_id=i.id AND p.status='consumed')")
            .bind(identity.session_id).execute(&mut *tx).await?;
        sqlx::query("UPDATE pairing SET status='cancelled',actor_profile_id=NULL WHERE invitation_id IN (SELECT id FROM pairing_invitations WHERE issuer_session_id=$1 AND cancelled) AND status IN ('pending','approved')")
            .bind(identity.session_id).execute(&mut *tx).await?;
    }
    sqlx::query("UPDATE playback_sessions SET cancelled=true WHERE session_id=$1")
        .bind(identity.session_id)
        .execute(&mut *tx)
        .await?;
    let changed = sqlx::query("UPDATE sessions SET profile_id=$1,unlocked_until=NULL WHERE id=$2 AND expires_at>clock_timestamp()")
        .bind(id)
        .bind(identity.session_id)
        .execute(&mut *tx)
        .await?.rows_affected();
    if changed == 0 {
        return Err(ApiError(StatusCode::UNAUTHORIZED, "sign_in_required"));
    }
    let current = session_identity(&mut tx, identity.session_id, id).await?;
    tx.commit().await?;
    Ok(Json(current))
}
#[derive(Deserialize, utoipa::ToSchema)]
pub struct PinInput {
    pin: String,
}
#[derive(Deserialize, utoipa::ToSchema)]
pub struct PinChange {
    pin: String,
    password: String,
}
#[utoipa::path(put, path = "/api/v1/protected/pin", operation_id = "auth_set_pin", tag = "auth", request_body = PinChange, responses((status = 204), (status = "default", body = crate::api::models::Error)), security(("bearer" = []), ("cookie" = [], "csrf" = [])))]
pub async fn set_pin(
    State(state): State<AppState>,
    headers: HeaderMap,
    Json(input): Json<PinChange>,
) -> ApiResult<StatusCode> {
    let identity = authenticate(&state, &headers).await?;
    if !identity.adult
        || input.pin.len() < 6
        || input.pin.len() > 128
        || input.password.is_empty()
        || input.password.len() > 1024
    {
        return Err(ApiError(StatusCode::BAD_REQUEST, "invalid_pin"));
    }
    throttle(&state, &format!("pin_change:{}", identity.account_id), 5).await?;
    let password_hash: String =
        sqlx::query_scalar("SELECT password_hash FROM accounts WHERE id=$1")
            .bind(identity.account_id)
            .fetch_one(&state.db)
            .await?;
    let (verified_password_hash, hash) = tokio::task::spawn_blocking(move || {
        if !security::verify(&input.password, &password_hash) {
            return Err(ApiError(StatusCode::UNAUTHORIZED, "invalid_credentials"));
        }
        let pin_hash = security::hash_password(&input.pin)
            .map_err(|_| ApiError(StatusCode::INTERNAL_SERVER_ERROR, "hash_failure"))?;
        Ok((password_hash, pin_hash))
    })
    .await
    .map_err(|_| ApiError(StatusCode::INTERNAL_SERVER_ERROR, "hash_failure"))??;
    let mut tx = state.db.begin().await?;
    let password_hash: Option<String> =
        sqlx::query_scalar("SELECT password_hash FROM accounts WHERE id=$1 FOR UPDATE")
            .bind(identity.account_id)
            .fetch_optional(&mut *tx)
            .await?;
    let password_hash =
        password_hash.ok_or(ApiError(StatusCode::UNAUTHORIZED, "sign_in_required"))?;
    let profile: Option<Uuid> =
        sqlx::query_scalar("SELECT id FROM profiles WHERE id=$1 AND account_id=$2 FOR SHARE")
            .bind(identity.profile_id)
            .bind(identity.account_id)
            .fetch_optional(&mut *tx)
            .await?;
    profile.ok_or(ApiError(StatusCode::CONFLICT, "session_changed"))?;
    let selected: Option<Uuid> = sqlx::query_scalar(
        "SELECT profile_id FROM sessions WHERE id=$1 AND NOT revoked FOR UPDATE",
    )
    .bind(identity.session_id)
    .fetch_optional(&mut *tx)
    .await?;
    let selected = selected.ok_or(ApiError(StatusCode::UNAUTHORIZED, "sign_in_required"))?;
    if selected != identity.profile_id {
        return Err(ApiError(StatusCode::CONFLICT, "session_changed"));
    }
    let current = session_identity(&mut tx, identity.session_id, identity.profile_id).await?;
    if !current.adult
        || current.permissions_version != identity.permissions_version
        || password_hash != verified_password_hash
    {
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
    Ok(StatusCode::NO_CONTENT)
}
#[utoipa::path(post, path = "/api/v1/protected/unlock", operation_id = "auth_unlock", tag = "auth", request_body = PinInput, responses((status = 200, body = crate::api::models::Expiry), (status = "default", body = crate::api::models::Error)), security(("bearer" = []), ("cookie" = [], "csrf" = [])))]
pub async fn unlock(
    State(state): State<AppState>,
    headers: HeaderMap,
    Json(input): Json<PinInput>,
) -> ApiResult<Json<crate::api::models::Expiry>> {
    let identity = authenticate(&state, &headers).await?;
    throttle(&state, &format!("pin:{}", identity.account_id), 5).await?;
    if !identity.adult || input.pin.len() < 6 || input.pin.len() > 128 {
        return Err(ApiError(StatusCode::FORBIDDEN, "unavailable"));
    }
    let hash: Option<String> = sqlx::query_scalar("SELECT pin_hash FROM accounts WHERE id=$1")
        .bind(identity.account_id)
        .fetch_one(&state.db)
        .await?;
    let valid =
        tokio::task::spawn_blocking(move || hash.is_some_and(|h| security::verify(&input.pin, &h)))
            .await
            .unwrap_or(false);
    if !valid {
        return Err(ApiError(StatusCode::FORBIDDEN, "invalid_pin"));
    }
    let expiry:DateTime<Utc>=sqlx::query_scalar("UPDATE sessions SET unlocked_until=now()+interval '15 minutes' WHERE id=$1 RETURNING unlocked_until").bind(identity.session_id).fetch_one(&state.db).await?;
    crate::api::response(json!({"expires_at":expiry}))
}
#[utoipa::path(post, path = "/api/v1/protected/lock", operation_id = "auth_lock", tag = "auth", responses((status = 204), (status = "default", body = crate::api::models::Error)), security(("bearer" = []), ("cookie" = [], "csrf" = [])))]
pub async fn lock(State(state): State<AppState>, headers: HeaderMap) -> ApiResult<StatusCode> {
    let identity = authenticate(&state, &headers).await?;
    let mut tx = state.db.begin().await?;
    sqlx::query("UPDATE sessions SET unlocked_until=NULL WHERE id=$1")
        .bind(identity.session_id)
        .execute(&mut *tx)
        .await?;
    sqlx::query("UPDATE playback_sessions SET cancelled=true WHERE session_id=$1 AND file_id IN (SELECT f.id FROM media_files f JOIN items i ON i.id=f.item_id JOIN libraries l ON l.id=i.library_id WHERE l.protected)").bind(identity.session_id).execute(&mut *tx).await?;
    tx.commit().await?;
    Ok(StatusCode::NO_CONTENT)
}
