use super::{
    google::{self, Exchange},
    models::{YoutubeSetup, YoutubeSetupInput},
    session,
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
use regex::Regex;
use std::sync::LazyLock;

static CLIENT_ID: LazyLock<Regex> = LazyLock::new(|| {
    Regex::new(r"^[0-9]{6,32}-[0-9a-z]{8,64}\.apps\.googleusercontent\.com$")
        .expect("valid client pattern")
});

#[utoipa::path(
    get,
    path = "/settings/youtube",
    operation_id = "get_youtube_setup",
    tag = "youtube",
    summary = "Get the YouTube setup",
    description = "Shows whether YouTube is set up on the server.",
    responses((status = 200, description = "OK", body = YoutubeSetup)),
    extensions(("x-pureportal" = json!({"mcp": "catalog", "area": "youtube"})))
)]
pub async fn inspect(
    State(state): State<AppState>,
    headers: HeaderMap,
) -> ApiResult<Json<YoutubeSetup>> {
    auth::authenticate(&state, &headers)
        .await?
        .require_admin()?;
    let client_id: Option<String> =
        sqlx::query_scalar("SELECT client_id FROM youtube_settings WHERE id")
            .fetch_optional(&state.db)
            .await?;
    Ok(Json(YoutubeSetup {
        configured: client_id.is_some(),
        client_id,
    }))
}

#[utoipa::path(
    put,
    path = "/settings/youtube",
    operation_id = "update_youtube_setup",
    tag = "youtube",
    summary = "Set up YouTube",
    description = "Stores the Google API credentials the server uses for YouTube.",
    request_body = YoutubeSetupInput,
    responses((status = 200, description = "OK", body = YoutubeSetup)),
    extensions(("x-pureportal" = json!({"mcp": "excluded", "area": "youtube", "reason": "YouTube setup takes Google API credentials"})))
)]
pub async fn update(
    State(state): State<AppState>,
    headers: HeaderMap,
    Json(input): Json<YoutubeSetupInput>,
) -> ApiResult<Json<YoutubeSetup>> {
    auth::authenticate(&state, &headers)
        .await?
        .require_settings()?;
    let client_id = input.client_id.trim();
    let client_secret = input.client_secret.trim();
    if !CLIENT_ID.is_match(client_id) {
        return Err(ApiError(
            StatusCode::BAD_REQUEST,
            "youtube_client_id_invalid",
        ));
    }
    if !(8..=256).contains(&client_secret.len())
        || !client_secret.bytes().all(|byte| byte.is_ascii_graphic())
    {
        return Err(ApiError(
            StatusCode::BAD_REQUEST,
            "youtube_client_secret_invalid",
        ));
    }
    let probe = google::device_code(client_id).await?;
    match google::exchange(client_id, client_secret, &probe.device_code).await {
        Ok(Exchange::Pending | Exchange::SlowDown) => {}
        Err(ApiError(_, "youtube_client_invalid")) => {
            return Err(ApiError(
                StatusCode::BAD_REQUEST,
                "youtube_client_secret_invalid",
            ));
        }
        Err(error) => return Err(error),
        Ok(_) => return Err(ApiError(StatusCode::BAD_GATEWAY, "youtube_unavailable")),
    }
    let previous: Option<String> =
        sqlx::query_scalar("SELECT client_id FROM youtube_settings WHERE id")
            .fetch_optional(&state.db)
            .await?;
    if previous
        .as_deref()
        .is_some_and(|previous| previous != client_id)
    {
        disconnect_everyone(&state).await?;
    }
    sqlx::query("INSERT INTO youtube_settings(id,client_id,encrypted_client_secret) VALUES(true,$1,$2) ON CONFLICT(id) DO UPDATE SET client_id=EXCLUDED.client_id,encrypted_client_secret=EXCLUDED.encrypted_client_secret,updated_at=now()")
        .bind(client_id)
        .bind(session::seal(&state, client_secret)?)
        .execute(&state.db)
        .await?;
    Ok(Json(YoutubeSetup {
        configured: true,
        client_id: Some(client_id.to_owned()),
    }))
}

async fn disconnect_everyone(state: &AppState) -> ApiResult<()> {
    let tokens: Vec<String> =
        sqlx::query_scalar("DELETE FROM youtube_accounts RETURNING encrypted_refresh_token")
            .fetch_all(&state.db)
            .await?;
    sqlx::query("DELETE FROM youtube_sign_ins")
        .execute(&state.db)
        .await?;
    for token in tokens {
        google::revoke(&session::open_secret(state, &token)?).await;
    }
    Ok(())
}

#[utoipa::path(
    delete,
    path = "/settings/youtube",
    operation_id = "delete_youtube_setup",
    tag = "youtube",
    summary = "Remove the YouTube setup",
    description = "Removes the Google API credentials and signs everyone out of YouTube.",
    responses((status = 204, description = "No Content")),
    extensions(("x-pureportal" = json!({"mcp": "excluded", "area": "youtube", "reason": "YouTube setup takes Google API credentials"})))
)]
pub async fn remove(State(state): State<AppState>, headers: HeaderMap) -> ApiResult<StatusCode> {
    auth::authenticate(&state, &headers)
        .await?
        .require_settings()?;
    disconnect_everyone(&state).await?;
    sqlx::query("DELETE FROM youtube_settings")
        .execute(&state.db)
        .await?;
    Ok(StatusCode::NO_CONTENT)
}
