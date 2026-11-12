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

#[utoipa::path(get, path = "/api/v1/youtube/channels/{id}", operation_id = "youtube_channel", tag = "youtube", params(("id" = String, Path, description = "Channel ID or @handle")), responses((status = 200, body = YoutubeChannelPage), (status = "default", body = crate::api::models::Error)), security(("bearer" = []), ("cookie" = [])))]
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

#[utoipa::path(get, path = "/api/v1/youtube/channels/{id}/videos", operation_id = "youtube_channel_videos", tag = "youtube", params(("id" = String, Path), YoutubeUploadsQuery), responses((status = 200, body = YoutubeVideoPage), (status = "default", body = crate::api::models::Error)), security(("bearer" = []), ("cookie" = [])))]
pub async fn videos(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(id): Path<String>,
    Query(query): Query<YoutubeUploadsQuery>,
) -> ApiResult<Json<YoutubeVideoPage>> {
    let identity = auth::authenticate(&state, &headers).await?;
    let channel = catalog::channel_id(&id)?;
    let page = catalog::page(query.page.as_deref())?;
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

#[utoipa::path(get, path = "/api/v1/youtube/channels/{id}/playlists", operation_id = "youtube_channel_playlists", tag = "youtube", params(("id" = String, Path), YoutubePageQuery), responses((status = 200, body = YoutubePlaylists), (status = "default", body = crate::api::models::Error)), security(("bearer" = []), ("cookie" = [])))]
pub async fn playlists(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(id): Path<String>,
    Query(query): Query<YoutubePageQuery>,
) -> ApiResult<Json<YoutubePlaylists>> {
    let identity = auth::authenticate(&state, &headers).await?;
    let channel = catalog::channel_id(&id)?;
    let page = catalog::page(query.page.as_deref())?;
    let session = session::open(&state, &identity).await?;
    Ok(Json(
        browse::channel_playlists(&state, &session, channel, page).await?,
    ))
}

#[utoipa::path(put, path = "/api/v1/youtube/channels/{id}/subscription", operation_id = "youtube_subscribe", tag = "youtube", params(("id" = String, Path)), request_body = YoutubeSubscriptionInput, responses((status = 200, body = YoutubeSubscription), (status = "default", body = crate::api::models::Error)), security(("bearer" = []), ("cookie" = [], "csrf" = [])))]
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
