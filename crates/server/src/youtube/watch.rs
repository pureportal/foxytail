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

#[utoipa::path(
    get,
    path = "/youtube-videos/{id}",
    operation_id = "get_youtube_video",
    tag = "youtube",
    summary = "Get a YouTube video",
    description = "Returns a YouTube video's details, the caller's rating and where they stopped watching.",
    params(("id" = String, Path, max_length = 100, description = "YouTube video ID")),
    responses((status = 200, description = "OK", body = YoutubeVideoDetail)),
    extensions(("x-pureportal" = json!({"mcp": "catalog", "area": "youtube", "openWorld": true})))
)]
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

#[utoipa::path(
    put,
    path = "/youtube-videos/{id}/rating",
    operation_id = "rate_youtube_video",
    tag = "youtube",
    summary = "Rate a YouTube video",
    description = "Likes or dislikes a YouTube video with the caller's account, or removes the rating.",
    params(("id" = String, Path, max_length = 100, description = "YouTube video ID")),
    request_body = YoutubeRatingInput,
    responses((status = 200, description = "OK", body = YoutubeRatingInput)),
    extensions(("x-pureportal" = json!({"mcp": "catalog", "area": "youtube", "openWorld": true})))
)]
pub async fn rate(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(id): Path<String>,
    Json(input): Json<YoutubeRatingInput>,
) -> ApiResult<Json<YoutubeRatingInput>> {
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
    Ok(Json(input))
}

#[utoipa::path(
    put,
    path = "/youtube-videos/{id}/progress",
    operation_id = "save_youtube_progress",
    tag = "youtube",
    summary = "Save where a YouTube video stopped",
    description = "Remembers how far the caller watched a YouTube video.",
    params(("id" = String, Path, max_length = 100, description = "YouTube video ID")),
    request_body = YoutubeProgressInput,
    responses((status = 200, description = "OK", body = YoutubeProgressInput)),
    extensions(("x-pureportal" = json!({"mcp": "excluded", "area": "youtube", "reason": "Players report progress while a video plays"})))
)]
pub async fn save_progress(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(id): Path<String>,
    Json(input): Json<YoutubeProgressInput>,
) -> ApiResult<Json<YoutubeProgressInput>> {
    let identity = auth::authenticate(&state, &headers).await?;
    identity.require_grown_up()?;
    let id = catalog::video_id(&id)?;
    let position = f64::from(input.position_seconds);
    let duration = input.duration_seconds.map(f64::from);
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
    Ok(Json(input))
}

#[utoipa::path(
    delete,
    path = "/youtube-videos/{id}/progress",
    operation_id = "delete_youtube_progress",
    tag = "youtube",
    summary = "Forget where a YouTube video stopped",
    description = "Removes a YouTube video from the caller's continue-watching list.",
    params(("id" = String, Path, max_length = 100, description = "YouTube video ID")),
    responses((status = 204, description = "No Content")),
    extensions(("x-pureportal" = json!({"mcp": "catalog", "area": "youtube"})))
)]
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
