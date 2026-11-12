use super::{
    browse, cache, catalog,
    google::{self, Call},
    models::{
        YoutubeProgressInput, YoutubeRating, YoutubeRatingInput, YoutubeUploadKind,
        YoutubeVideoDetail,
    },
    session,
};
use crate::{
    AppState, auth,
    error::{ApiError, ApiResult},
};
use axum::{
    Json,
    extract::{Path, State},
    http::{HeaderMap, StatusCode},
};
use reqwest::Method;

#[utoipa::path(get, path = "/api/v1/youtube/videos/{id}", operation_id = "youtube_video", tag = "youtube", params(("id" = String, Path)), responses((status = 200, body = YoutubeVideoDetail), (status = "default", body = crate::api::models::Error)), security(("bearer" = []), ("cookie" = [])))]
pub async fn detail(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(id): Path<String>,
) -> ApiResult<Json<YoutubeVideoDetail>> {
    let identity = auth::authenticate(&state, &headers).await?;
    let id = catalog::video_id(&id)?;
    let session = session::open(&state, &identity).await?;
    let record = catalog::records(&state, &session, &[id.to_owned()])
        .await?
        .into_iter()
        .next()
        .ok_or(ApiError(StatusCode::NOT_FOUND, "unavailable"))?;
    let channel_id = record.video.channel_id.clone();
    let channel = catalog::channel(&state, &session, catalog::ChannelRef::Id(&channel_id)).await?;
    let subscribed = catalog::subscription(&state, &session, &channel_id)
        .await?
        .is_some();
    let rating = catalog::rating(&state, &session, id).await?;
    let mut more = browse::uploads_page(
        &state,
        &session,
        &channel_id,
        YoutubeUploadKind::Videos,
        None,
    )
    .await?
    .items;
    more.retain(|video| video.id != id);
    more.truncate(12);
    let mut video = vec![record.video];
    catalog::personalize(&state, &session, &mut video).await?;
    Ok(Json(YoutubeVideoDetail {
        video: video.remove(0),
        description: record.description,
        like_count: record.like_count,
        comment_count: record.comment_count,
        tags: record.tags,
        chapters: record.chapters,
        embeddable: record.embeddable,
        channel,
        subscribed,
        rating,
        more_from_channel: more,
    }))
}

#[utoipa::path(put, path = "/api/v1/youtube/videos/{id}/rating", operation_id = "youtube_rate", tag = "youtube", params(("id" = String, Path)), request_body = YoutubeRatingInput, responses((status = 204), (status = "default", body = crate::api::models::Error)), security(("bearer" = []), ("cookie" = [], "csrf" = [])))]
pub async fn rate(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(id): Path<String>,
    Json(input): Json<YoutubeRatingInput>,
) -> ApiResult<StatusCode> {
    let identity = auth::authenticate(&state, &headers).await?;
    let id = catalog::video_id(&id)?;
    let session = session::open(&state, &identity).await?;
    let rating = match input.rating {
        YoutubeRating::Like => "like",
        YoutubeRating::Dislike => "dislike",
        YoutubeRating::None => "none",
    };
    google::data(
        &session.token,
        Call {
            method: Method::POST,
            ..Call::get("videos/rate", &[("id", id), ("rating", rating)])
        },
    )
    .await?;
    let keys = [
        catalog::rating_key(&state, &session, id),
        catalog::liked_key(&state, &session, None),
    ];
    cache::forget(&state, &keys).await?;
    Ok(StatusCode::NO_CONTENT)
}

#[utoipa::path(put, path = "/api/v1/youtube/videos/{id}/progress", operation_id = "youtube_save_progress", tag = "youtube", params(("id" = String, Path)), request_body = YoutubeProgressInput, responses((status = 204), (status = "default", body = crate::api::models::Error)), security(("bearer" = []), ("cookie" = [], "csrf" = [])))]
pub async fn save_progress(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(id): Path<String>,
    Json(input): Json<YoutubeProgressInput>,
) -> ApiResult<StatusCode> {
    let identity = auth::authenticate(&state, &headers).await?;
    identity.require_grown_up()?;
    let id = catalog::video_id(&id)?;
    let position = input.position_seconds;
    let duration = input.duration_seconds;
    if !position.is_finite()
        || position < 0.0
        || duration.is_some_and(|duration| !duration.is_finite() || duration <= 0.0)
    {
        return Err(ApiError(StatusCode::BAD_REQUEST, "invalid_request"));
    }
    let watched =
        duration.is_some_and(|duration| position >= duration * 0.95 || duration - position <= 20.0);
    sqlx::query("INSERT INTO youtube_progress(profile_id,video_id,position_seconds,duration_seconds,watched) VALUES($1,$2,$3,$4,$5) ON CONFLICT(profile_id,video_id) DO UPDATE SET position_seconds=EXCLUDED.position_seconds,duration_seconds=coalesce(EXCLUDED.duration_seconds,youtube_progress.duration_seconds),watched=EXCLUDED.watched,dismissed=false,updated_at=now()")
        .bind(identity.profile_id)
        .bind(id)
        .bind(position)
        .bind(duration)
        .bind(watched)
        .execute(&state.db)
        .await?;
    Ok(StatusCode::NO_CONTENT)
}

#[utoipa::path(delete, path = "/api/v1/youtube/videos/{id}/progress", operation_id = "youtube_dismiss_progress", tag = "youtube", params(("id" = String, Path)), responses((status = 204), (status = "default", body = crate::api::models::Error)), security(("bearer" = []), ("cookie" = [], "csrf" = [])))]
pub async fn dismiss_progress(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(id): Path<String>,
) -> ApiResult<StatusCode> {
    let identity = auth::authenticate(&state, &headers).await?;
    let id = catalog::video_id(&id)?;
    sqlx::query("UPDATE youtube_progress SET dismissed=true WHERE profile_id=$1 AND video_id=$2")
        .bind(identity.profile_id)
        .bind(id)
        .execute(&state.db)
        .await?;
    Ok(StatusCode::NO_CONTENT)
}
