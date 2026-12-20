use super::{
    browse, cache, catalog,
    google::{self, Call},
    models::{
        YoutubeChannelPage, YoutubePageQuery, YoutubePlaylists, YoutubeSubscription,
        YoutubeSubscriptionInput, YoutubeUploadKind, YoutubeUploadsQuery, YoutubeVideoPage,
    },
    session,
};
use crate::{AppState, auth, error::ApiResult};
use axum::{
    Json,
    extract::{Path, Query, State},
    http::HeaderMap,
};
use reqwest::Method;
use serde_json::json;

#[utoipa::path(
    get,
    path = "/youtube-channels/{id}",
    operation_id = "get_youtube_channel",
    tag = "youtube",
    summary = "Get a YouTube channel",
    description = "Returns a YouTube channel's details, latest videos and whether the caller subscribes to it.",
    params(("id" = String, Path, max_length = 100, description = "YouTube channel ID or @handle")),
    responses((status = 200, description = "OK", body = YoutubeChannelPage)),
    extensions(("x-pureportal" = json!({"mcp": "catalog", "area": "youtube", "openWorld": true})))
)]
pub async fn detail(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(id): Path<String>,
) -> ApiResult<Json<YoutubeChannelPage>> {
    let identity = auth::authenticate(&state, &headers).await?;
    let reference = catalog::channel_ref(&id)?;
    let session = session::open(&state, &identity).await?;
    let channel = catalog::channel(&state, &session, reference).await?;
    let subscribed = catalog::subscription(&state, &session, &channel.id)
        .await?
        .is_some();
    let videos = browse::uploads_page(
        &state,
        &session,
        &channel.id,
        YoutubeUploadKind::Videos,
        None,
    )
    .await?;
    Ok(Json(YoutubeChannelPage {
        channel,
        subscribed,
        videos,
    }))
}

#[utoipa::path(
    get,
    path = "/youtube-channels/{id}/videos",
    operation_id = "get_youtube_channel_videos",
    tag = "youtube",
    summary = "Get a YouTube channel's videos",
    description = "Returns a channel's videos, shorts or live streams. Pass `nextCursor` from a previous result as `cursor` for more.",
    params(("id" = String, Path, max_length = 100, description = "YouTube channel ID or @handle"), YoutubeUploadsQuery),
    responses((status = 200, description = "OK", body = YoutubeVideoPage)),
    extensions(("x-pureportal" = json!({"mcp": "catalog", "area": "youtube", "openWorld": true})))
)]
pub async fn videos(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(id): Path<String>,
    Query(query): Query<YoutubeUploadsQuery>,
) -> ApiResult<Json<YoutubeVideoPage>> {
    let identity = auth::authenticate(&state, &headers).await?;
    let channel = catalog::channel_id(&id)?;
    let page = catalog::page(query.cursor.as_deref())?;
    let session = session::open(&state, &identity).await?;
    Ok(Json(
        browse::uploads_page(
            &state,
            &session,
            channel,
            query.kind.unwrap_or(YoutubeUploadKind::Videos),
            page,
        )
        .await?,
    ))
}

#[utoipa::path(
    get,
    path = "/youtube-channels/{id}/playlists",
    operation_id = "get_youtube_channel_playlists",
    tag = "youtube",
    summary = "Get a YouTube channel's playlists",
    description = "Returns a channel's playlists. Pass `nextCursor` from a previous result as `cursor` for more.",
    params(("id" = String, Path, max_length = 100, description = "YouTube channel ID or @handle"), YoutubePageQuery),
    responses((status = 200, description = "OK", body = YoutubePlaylists)),
    extensions(("x-pureportal" = json!({"mcp": "catalog", "area": "youtube", "openWorld": true})))
)]
pub async fn playlists(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(id): Path<String>,
    Query(query): Query<YoutubePageQuery>,
) -> ApiResult<Json<YoutubePlaylists>> {
    let identity = auth::authenticate(&state, &headers).await?;
    let channel = catalog::channel_id(&id)?;
    let page = catalog::page(query.cursor.as_deref())?;
    let session = session::open(&state, &identity).await?;
    Ok(Json(
        browse::channel_playlists(&state, &session, channel, page).await?,
    ))
}

#[utoipa::path(
    put,
    path = "/youtube-channels/{id}/subscription",
    operation_id = "update_youtube_subscription",
    tag = "youtube",
    summary = "Subscribe to or unsubscribe from a YouTube channel",
    description = "Subscribes the caller's YouTube account to a channel or ends the subscription.",
    params(("id" = String, Path, max_length = 100, description = "YouTube channel ID or @handle")),
    request_body = YoutubeSubscriptionInput,
    responses((status = 200, description = "OK", body = YoutubeSubscription)),
    extensions(("x-pureportal" = json!({"mcp": "catalog", "area": "youtube", "openWorld": true})))
)]
pub async fn subscribe(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(id): Path<String>,
    Json(input): Json<YoutubeSubscriptionInput>,
) -> ApiResult<Json<YoutubeSubscription>> {
    let identity = auth::authenticate(&state, &headers).await?;
    let channel = catalog::channel_id(&id)?;
    let session = session::open(&state, &identity).await?;
    let keys = catalog::subscription_keys(&state, &session, channel);
    cache::forget(&state, &keys).await?;
    let current = catalog::subscription(&state, &session, channel).await?;
    match (input.subscribed, current) {
        (true, None) => {
            google::data(
                &session.token,
                Call {
                    method: Method::POST,
                    body: Some(json!({"snippet": {"resourceId": {"kind": "youtube#channel", "channelId": channel}}})),
                    ..Call::get("subscriptions", &[("part", "snippet")])
                },
            )
            .await?;
        }
        (false, Some(subscription)) => {
            google::data(
                &session.token,
                Call {
                    method: Method::DELETE,
                    ..Call::get("subscriptions", &[("id", subscription.as_str())])
                },
            )
            .await?;
        }
        _ => {}
    }
    cache::forget(&state, &keys).await?;
    Ok(Json(YoutubeSubscription {
        subscribed: input.subscribed,
    }))
}
