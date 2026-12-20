use super::{
    convert,
    google::{self, Call, Exchange},
    models::{YoutubeAccount, YoutubeProfile, YoutubeSignIn},
    session::{self, Credentials},
};
use crate::{
    AppState, auth,
    error::{ApiError, ApiResult},
};
use axum::{
    Json,
    extract::State,
    http::{HeaderMap, StatusCode},
};
use chrono::{DateTime, Duration, Utc};
use uuid::Uuid;

type ProfileRow = (
    Option<String>,
    Option<String>,
    Option<String>,
    DateTime<Utc>,
);
type SignInRow = (String, String, String, i32, DateTime<Utc>, DateTime<Utc>);

async fn profile(state: &AppState, identity: &auth::Identity) -> ApiResult<Option<YoutubeProfile>> {
    let row: Option<ProfileRow> = sqlx::query_as("SELECT channel_id,name,avatar,profile_refreshed_at FROM youtube_accounts WHERE profile_id=$1")
        .bind(identity.profile_id)
        .fetch_optional(&state.db)
        .await?;
    let Some((channel_id, name, avatar, refreshed_at)) = row else {
        return Ok(None);
    };
    if refreshed_at > Utc::now() - Duration::days(7) {
        return Ok(Some(YoutubeProfile {
            channel_id,
            name,
            avatar,
        }));
    }
    let session = match session::open(state, identity).await {
        Ok(session) => session,
        Err(ApiError(_, "youtube_signed_out")) => return Ok(None),
        Err(error) => return Err(error),
    };
    let fresh = own_channel(&session.token).await?;
    store_profile(state, identity.profile_id, &fresh).await?;
    Ok(Some(fresh))
}

async fn own_channel(token: &str) -> ApiResult<YoutubeProfile> {
    let body = match google::data(
        token,
        Call::get("channels", &[("part", "snippet"), ("mine", "true")]),
    )
    .await
    {
        Err(ApiError(_, "youtube_channel_required")) => serde_json::Value::Null,
        result => result?,
    };
    let channel = body["items"]
        .as_array()
        .and_then(|items| items.iter().find_map(convert::channel));
    Ok(YoutubeProfile {
        channel_id: channel.as_ref().map(|channel| channel.id.clone()),
        name: channel.as_ref().map(|channel| channel.title.clone()),
        avatar: channel.and_then(|channel| channel.avatar),
    })
}

async fn store_profile(
    state: &AppState,
    profile_id: Uuid,
    fresh: &YoutubeProfile,
) -> ApiResult<()> {
    sqlx::query("UPDATE youtube_accounts SET channel_id=$2,name=$3,avatar=$4,profile_refreshed_at=now() WHERE profile_id=$1")
        .bind(profile_id)
        .bind(&fresh.channel_id)
        .bind(&fresh.name)
        .bind(&fresh.avatar)
        .execute(&state.db)
        .await?;
    Ok(())
}

async fn pending(state: &AppState, profile_id: Uuid) -> ApiResult<Option<SignInRow>> {
    Ok(sqlx::query_as("SELECT encrypted_device_code,user_code,verification_url,poll_seconds,next_poll,expires_at FROM youtube_sign_ins WHERE profile_id=$1")
        .bind(profile_id)
        .fetch_optional(&state.db)
        .await?)
}

async fn overview(state: &AppState, identity: &auth::Identity) -> ApiResult<YoutubeAccount> {
    let configured: bool = sqlx::query_scalar("SELECT EXISTS(SELECT 1 FROM youtube_settings)")
        .fetch_one(&state.db)
        .await?;
    let sign_in = pending(state, identity.profile_id).await?.map(
        |(_, code, url, interval, _, expires_at)| YoutubeSignIn {
            code,
            url,
            expires_at,
            interval_seconds: interval,
        },
    );
    Ok(YoutubeAccount {
        configured,
        profile: if configured {
            profile(state, identity).await?
        } else {
            None
        },
        sign_in,
    })
}

#[utoipa::path(
    get,
    path = "/settings/youtube-account",
    operation_id = "get_youtube_account",
    tag = "youtube",
    summary = "Get the YouTube account",
    description = "Shows which YouTube account the caller is signed in with, or the state of a running sign-in.",
    responses((status = 200, description = "OK", body = YoutubeAccount)),
    extensions(("x-pureportal" = json!({"mcp": "catalog", "area": "youtube"})))
)]
pub async fn inspect(
    State(state): State<AppState>,
    headers: HeaderMap,
) -> ApiResult<Json<YoutubeAccount>> {
    let identity = auth::authenticate(&state, &headers).await?;
    identity.require_grown_up()?;
    Ok(Json(overview(&state, &identity).await?))
}

async fn begin(state: &AppState, credentials: &Credentials, profile_id: Uuid) -> ApiResult<()> {
    let code = google::device_code(&credentials.client_id).await?;
    let interval = code.interval.clamp(1, 60);
    sqlx::query("INSERT INTO youtube_sign_ins(profile_id,encrypted_device_code,user_code,verification_url,poll_seconds,next_poll,expires_at) VALUES($1,$2,$3,$4,$5,now()+make_interval(secs=>$5),now()+make_interval(secs=>$6)) ON CONFLICT(profile_id) DO UPDATE SET encrypted_device_code=EXCLUDED.encrypted_device_code,user_code=EXCLUDED.user_code,verification_url=EXCLUDED.verification_url,poll_seconds=EXCLUDED.poll_seconds,next_poll=EXCLUDED.next_poll,expires_at=EXCLUDED.expires_at")
        .bind(profile_id)
        .bind(session::seal(state, &code.device_code)?)
        .bind(&code.user_code)
        .bind(&code.verification_url)
        .bind(interval)
        .bind(code.expires_in.clamp(60, 1800) as f64)
        .execute(&state.db)
        .await?;
    Ok(())
}

#[utoipa::path(
    post,
    path = "/youtube-sign-ins",
    operation_id = "start_youtube_sign_in",
    tag = "youtube",
    summary = "Start signing in to YouTube",
    description = "Starts a sign-in and returns the code to enter on Google's device page.",
    responses((status = 200, description = "OK", body = YoutubeAccount)),
    extensions(("x-pureportal" = json!({"mcp": "excluded", "area": "youtube", "reason": "Signing in to YouTube takes the person's Google account"})))
)]
pub async fn start(
    State(state): State<AppState>,
    headers: HeaderMap,
) -> ApiResult<Json<YoutubeAccount>> {
    let identity = auth::authenticate(&state, &headers).await?;
    identity.require_grown_up()?;
    let credentials = session::required_credentials(&state).await?;
    begin(&state, &credentials, identity.profile_id).await?;
    Ok(Json(overview(&state, &identity).await?))
}

async fn connect(state: &AppState, profile_id: Uuid, tokens: google::Tokens) -> ApiResult<()> {
    let refresh = tokens
        .refresh_token
        .as_deref()
        .ok_or(ApiError(StatusCode::BAD_GATEWAY, "youtube_unavailable"))?;
    let fresh = own_channel(&tokens.access_token).await?;
    let mut transaction = state.db.begin().await?;
    sqlx::query("INSERT INTO youtube_accounts(profile_id,channel_id,name,avatar,encrypted_refresh_token,encrypted_access_token,access_expires_at) VALUES($1,$2,$3,$4,$5,$6,$7) ON CONFLICT(profile_id) DO UPDATE SET channel_id=EXCLUDED.channel_id,name=EXCLUDED.name,avatar=EXCLUDED.avatar,encrypted_refresh_token=EXCLUDED.encrypted_refresh_token,encrypted_access_token=EXCLUDED.encrypted_access_token,access_expires_at=EXCLUDED.access_expires_at,connected_at=now(),profile_refreshed_at=now()")
        .bind(profile_id)
        .bind(&fresh.channel_id)
        .bind(&fresh.name)
        .bind(&fresh.avatar)
        .bind(session::seal(state, refresh)?)
        .bind(session::seal(state, &tokens.access_token)?)
        .bind(session::token_expiry(tokens.expires_in))
        .execute(&mut *transaction)
        .await?;
    sqlx::query("DELETE FROM youtube_sign_ins WHERE profile_id=$1")
        .bind(profile_id)
        .execute(&mut *transaction)
        .await?;
    transaction.commit().await?;
    Ok(())
}

#[utoipa::path(
    post,
    path = "/youtube-sign-ins/poll",
    operation_id = "poll_youtube_sign_in",
    tag = "youtube",
    summary = "Check a YouTube sign-in",
    description = "Finishes a running sign-in once the code was entered on Google's device page.",
    responses((status = 200, description = "OK", body = YoutubeAccount)),
    extensions(("x-pureportal" = json!({"mcp": "excluded", "area": "youtube", "reason": "Signing in to YouTube takes the person's Google account"})))
)]
pub async fn poll(
    State(state): State<AppState>,
    headers: HeaderMap,
) -> ApiResult<Json<YoutubeAccount>> {
    let identity = auth::authenticate(&state, &headers).await?;
    identity.require_grown_up()?;
    let Some((device_code, _, _, interval, next_poll, expires_at)) =
        pending(&state, identity.profile_id).await?
    else {
        return Ok(Json(overview(&state, &identity).await?));
    };
    let credentials = session::required_credentials(&state).await?;
    if expires_at <= Utc::now() {
        begin(&state, &credentials, identity.profile_id).await?;
        return Ok(Json(overview(&state, &identity).await?));
    }
    if next_poll > Utc::now() {
        return Ok(Json(overview(&state, &identity).await?));
    }
    let exchange = google::exchange(
        &credentials.client_id,
        &credentials.client_secret,
        &session::open_secret(&state, &device_code)?,
    )
    .await?;
    let interval = match exchange {
        Exchange::Granted(tokens) => {
            connect(&state, identity.profile_id, tokens).await?;
            return Ok(Json(overview(&state, &identity).await?));
        }
        Exchange::Denied => {
            cancel_pending(&state, identity.profile_id).await?;
            return Err(ApiError(StatusCode::FORBIDDEN, "youtube_sign_in_denied"));
        }
        Exchange::Expired => {
            begin(&state, &credentials, identity.profile_id).await?;
            return Ok(Json(overview(&state, &identity).await?));
        }
        Exchange::SlowDown => (interval + 5).min(60),
        Exchange::Pending => interval,
    };
    sqlx::query("UPDATE youtube_sign_ins SET poll_seconds=$2,next_poll=now()+make_interval(secs=>$2) WHERE profile_id=$1")
        .bind(identity.profile_id)
        .bind(interval)
        .execute(&state.db)
        .await?;
    Ok(Json(overview(&state, &identity).await?))
}

async fn cancel_pending(state: &AppState, profile_id: Uuid) -> ApiResult<()> {
    sqlx::query("DELETE FROM youtube_sign_ins WHERE profile_id=$1")
        .bind(profile_id)
        .execute(&state.db)
        .await?;
    Ok(())
}

#[utoipa::path(
    delete,
    path = "/youtube-sign-ins/current",
    operation_id = "cancel_youtube_sign_in",
    tag = "youtube",
    summary = "Cancel signing in to YouTube",
    description = "Stops a running sign-in.",
    responses((status = 204, description = "No Content")),
    extensions(("x-pureportal" = json!({"mcp": "excluded", "area": "youtube", "reason": "Signing in to YouTube takes the person's Google account"})))
)]
pub async fn cancel(State(state): State<AppState>, headers: HeaderMap) -> ApiResult<StatusCode> {
    let identity = auth::authenticate(&state, &headers).await?;
    cancel_pending(&state, identity.profile_id).await?;
    Ok(StatusCode::NO_CONTENT)
}

#[utoipa::path(
    delete,
    path = "/settings/youtube-account",
    operation_id = "sign_out_youtube",
    tag = "youtube",
    summary = "Sign out of YouTube",
    description = "Signs the caller out of YouTube on this server.",
    responses((status = 204, description = "No Content")),
    extensions(("x-pureportal" = json!({"mcp": "excluded", "area": "youtube", "reason": "Signing in to YouTube takes the person's Google account"})))
)]
pub async fn sign_out(State(state): State<AppState>, headers: HeaderMap) -> ApiResult<StatusCode> {
    let identity = auth::authenticate(&state, &headers).await?;
    let token: Option<String> = sqlx::query_scalar(
        "DELETE FROM youtube_accounts WHERE profile_id=$1 RETURNING encrypted_refresh_token",
    )
    .bind(identity.profile_id)
    .fetch_optional(&state.db)
    .await?;
    if let Some(token) = token {
        google::revoke(&session::open_secret(&state, &token)?).await;
    }
    Ok(StatusCode::NO_CONTENT)
}
