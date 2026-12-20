use super::{
    cache::{self, HOUR, MINUTE},
    convert,
    google::{self, Call},
    models::{VideoRecord, YoutubeChannel, YoutubeRating, YoutubeUploadKind, YoutubeVideo},
    session::Session,
};
use crate::{
    AppState,
    error::{ApiError, ApiResult},
};
use axum::http::StatusCode;
use chrono::{DateTime, Utc};
use regex::Regex;
use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::{collections::HashMap, sync::LazyLock};

pub(super) const VIDEO_PARTS: &str =
    "snippet,contentDetails,statistics,liveStreamingDetails,status";
const RECORD_SECONDS: u64 = 6 * HOUR;

static VIDEO_ID: LazyLock<Regex> =
    LazyLock::new(|| Regex::new(r"^[A-Za-z0-9_-]{11}$").expect("valid video pattern"));
static CHANNEL_ID: LazyLock<Regex> =
    LazyLock::new(|| Regex::new(r"^UC[A-Za-z0-9_-]{22}$").expect("valid channel pattern"));
static HANDLE: LazyLock<Regex> =
    LazyLock::new(|| Regex::new(r"^@[\p{L}\p{N}._-]{3,100}$").expect("valid handle pattern"));
static PLAYLIST_ID: LazyLock<Regex> =
    LazyLock::new(|| Regex::new(r"^[A-Za-z0-9_-]{2,64}$").expect("valid playlist pattern"));
static PAGE: LazyLock<Regex> =
    LazyLock::new(|| Regex::new(r"^[A-Za-z0-9_-]{1,128}$").expect("valid page pattern"));

fn invalid() -> ApiError {
    ApiError(StatusCode::BAD_REQUEST, "invalid_request")
}

pub(super) fn video_id(value: &str) -> ApiResult<&str> {
    VIDEO_ID
        .is_match(value)
        .then_some(value)
        .ok_or_else(invalid)
}

pub(super) fn playlist_id(value: &str) -> ApiResult<&str> {
    PLAYLIST_ID
        .is_match(value)
        .then_some(value)
        .ok_or_else(invalid)
}

pub(super) fn page(value: Option<&str>) -> ApiResult<Option<&str>> {
    value
        .map(|value| PAGE.is_match(value).then_some(value).ok_or_else(invalid))
        .transpose()
}

pub(super) enum ChannelRef<'a> {
    Id(&'a str),
    Handle(&'a str),
}

pub(super) fn channel_ref(value: &str) -> ApiResult<ChannelRef<'_>> {
    if CHANNEL_ID.is_match(value) {
        Ok(ChannelRef::Id(value))
    } else if HANDLE.is_match(value) {
        Ok(ChannelRef::Handle(value))
    } else {
        Err(invalid())
    }
}

pub(super) fn channel_id(value: &str) -> ApiResult<&str> {
    CHANNEL_ID
        .is_match(value)
        .then_some(value)
        .ok_or_else(invalid)
}

fn items(body: &Value) -> &[Value] {
    body["items"]
        .as_array()
        .map(Vec::as_slice)
        .unwrap_or_default()
}

pub(super) fn next_page(body: &Value) -> Option<String> {
    convert::text(&body["nextPageToken"])
}

pub(super) async fn remember(state: &AppState, body: &Value) -> ApiResult<Vec<VideoRecord>> {
    let mut records = Vec::new();
    for item in items(body) {
        if let Some(record) = convert::video(item) {
            let key = cache::key(state, &format!("video:{}", record.video.id));
            cache::put(state, &key, &record, RECORD_SECONDS).await?;
            records.push(record);
        }
    }
    Ok(records)
}

pub(super) async fn records(
    state: &AppState,
    session: &Session,
    ids: &[String],
) -> ApiResult<Vec<VideoRecord>> {
    let keys: Vec<String> = ids
        .iter()
        .map(|id| cache::key(state, &format!("video:{id}")))
        .collect();
    let cached: Vec<Option<VideoRecord>> = cache::many(state, &keys).await?;
    let mut found: HashMap<String, VideoRecord> = HashMap::new();
    let mut missing = Vec::new();
    for (id, record) in ids.iter().zip(cached) {
        match record {
            Some(record) => {
                found.insert(id.clone(), record);
            }
            None if !missing.contains(id) => missing.push(id.clone()),
            None => {}
        }
    }
    for chunk in missing.chunks(50) {
        let joined = chunk.join(",");
        let body = google::data(
            &session.token,
            Call::get(
                "videos",
                &[("part", VIDEO_PARTS), ("id", &joined), ("maxResults", "50")],
            ),
        )
        .await?;
        for record in remember(state, &body).await? {
            found.insert(record.video.id.clone(), record);
        }
    }
    Ok(ids.iter().filter_map(|id| found.get(id).cloned()).collect())
}

pub(super) async fn personalize(
    state: &AppState,
    session: &Session,
    videos: &mut [YoutubeVideo],
) -> ApiResult<()> {
    if videos.is_empty() {
        return Ok(());
    }
    let mut owners: Vec<String> = videos
        .iter()
        .map(|video| video.channel_id.clone())
        .collect();
    owners.sort();
    owners.dedup();
    let avatars: HashMap<String, Option<String>> = channels(state, session, &owners)
        .await?
        .into_iter()
        .map(|channel| (channel.id, channel.avatar))
        .collect();
    let ids: Vec<&str> = videos.iter().map(|video| video.id.as_str()).collect();
    let progress: Vec<(String, f64, bool)> = sqlx::query_as("SELECT video_id,position_seconds,watched FROM youtube_progress WHERE profile_id=$1 AND video_id=ANY($2)")
        .bind(session.profile_id)
        .bind(&ids)
        .fetch_all(&state.db)
        .await?;
    let progress: HashMap<String, (f64, bool)> = progress
        .into_iter()
        .map(|(id, position, watched)| (id, (position, watched)))
        .collect();
    for video in videos {
        video.channel_avatar = avatars.get(&video.channel_id).cloned().flatten();
        if let Some((position, watched)) = progress.get(&video.id) {
            video.progress_seconds = Some(position.round() as i64);
            video.watched = *watched;
        }
    }
    Ok(())
}

pub(super) async fn videos(
    state: &AppState,
    session: &Session,
    ids: &[String],
) -> ApiResult<Vec<YoutubeVideo>> {
    let mut videos: Vec<YoutubeVideo> = records(state, session, ids)
        .await?
        .into_iter()
        .map(|record| record.video)
        .collect();
    personalize(state, session, &mut videos).await?;
    Ok(videos)
}

pub(super) async fn cards(
    state: &AppState,
    session: &Session,
    records: Vec<VideoRecord>,
) -> ApiResult<Vec<YoutubeVideo>> {
    let mut videos: Vec<YoutubeVideo> = records.into_iter().map(|record| record.video).collect();
    personalize(state, session, &mut videos).await?;
    Ok(videos)
}

pub(super) async fn channels(
    state: &AppState,
    session: &Session,
    ids: &[String],
) -> ApiResult<Vec<YoutubeChannel>> {
    let keys: Vec<String> = ids
        .iter()
        .map(|id| cache::key(state, &format!("channel:{id}")))
        .collect();
    let cached: Vec<Option<YoutubeChannel>> = cache::many(state, &keys).await?;
    let mut found: HashMap<String, YoutubeChannel> = HashMap::new();
    let mut missing = Vec::new();
    for (id, channel) in ids.iter().zip(cached) {
        match channel {
            Some(channel) => {
                found.insert(id.clone(), channel);
            }
            None if !missing.contains(id) => missing.push(id.clone()),
            None => {}
        }
    }
    for chunk in missing.chunks(50) {
        let joined = chunk.join(",");
        let body = google::data(
            &session.token,
            Call::get(
                "channels",
                &[
                    ("part", "snippet,statistics,brandingSettings"),
                    ("id", &joined),
                    ("maxResults", "50"),
                ],
            ),
        )
        .await?;
        for channel in items(&body).iter().filter_map(convert::channel) {
            let key = cache::key(state, &format!("channel:{}", channel.id));
            cache::put(state, &key, &channel, RECORD_SECONDS).await?;
            found.insert(channel.id.clone(), channel);
        }
    }
    Ok(ids.iter().filter_map(|id| found.get(id).cloned()).collect())
}

pub(super) async fn channel(
    state: &AppState,
    session: &Session,
    reference: ChannelRef<'_>,
) -> ApiResult<YoutubeChannel> {
    let id = match reference {
        ChannelRef::Id(id) => id.to_owned(),
        ChannelRef::Handle(handle) => {
            let key = cache::key(state, &format!("handle:{}", handle.to_lowercase()));
            match cache::get::<String>(state, &key).await? {
                Some(id) => id,
                None => {
                    let body = google::data(
                        &session.token,
                        Call::get(
                            "channels",
                            &[
                                ("part", "snippet,statistics,brandingSettings"),
                                ("forHandle", handle),
                            ],
                        ),
                    )
                    .await?;
                    let channel = items(&body)
                        .iter()
                        .find_map(convert::channel)
                        .ok_or(ApiError(StatusCode::NOT_FOUND, "unavailable"))?;
                    cache::put(state, &key, &channel.id, RECORD_SECONDS).await?;
                    let record = cache::key(state, &format!("channel:{}", channel.id));
                    cache::put(state, &record, &channel, RECORD_SECONDS).await?;
                    return Ok(channel);
                }
            }
        }
    };
    channels(state, session, std::slice::from_ref(&id))
        .await?
        .into_iter()
        .next()
        .ok_or(ApiError(StatusCode::NOT_FOUND, "unavailable"))
}

#[derive(Clone, Deserialize, Serialize)]
pub(super) struct Entry {
    pub video_id: String,
    pub published_at: Option<DateTime<Utc>>,
}

#[derive(Clone, Deserialize, Serialize)]
pub(super) struct Entries {
    pub entries: Vec<Entry>,
    pub next: Option<String>,
}

pub(super) fn uploads(channel_id: &str, kind: YoutubeUploadKind) -> String {
    let prefix = match kind {
        YoutubeUploadKind::Videos => "UULF",
        YoutubeUploadKind::Shorts => "UUSH",
        YoutubeUploadKind::Live => "UULV",
    };
    format!("{prefix}{}", &channel_id[2..])
}

pub(super) enum Visibility {
    Public,
    Personal,
}

pub(super) async fn entries(
    state: &AppState,
    session: &Session,
    playlist: &str,
    page: Option<&str>,
    size: u8,
    visibility: Visibility,
) -> ApiResult<Entries> {
    let name = format!("entries:{playlist}:{size}:{}", page.unwrap_or_default());
    let (key, seconds) = match visibility {
        Visibility::Public => (cache::key(state, &name), 30 * MINUTE),
        Visibility::Personal => (cache::key(state, &session.personal(&name)), 5 * MINUTE),
    };
    if let Some(cached) = cache::get::<Entries>(state, &key).await? {
        return Ok(cached);
    }
    let size = size.to_string();
    let mut query = vec![
        ("part", "contentDetails"),
        ("playlistId", playlist),
        ("maxResults", size.as_str()),
    ];
    if let Some(page) = page {
        query.push(("pageToken", page));
    }
    let found = match google::data(&session.token, Call::get("playlistItems", &query)).await {
        Ok(body) => Entries {
            entries: items(&body)
                .iter()
                .filter_map(|item| {
                    let details = &item["contentDetails"];
                    Some(Entry {
                        video_id: convert::text(&details["videoId"])?,
                        published_at: convert::date(&details["videoPublishedAt"]),
                    })
                })
                .collect(),
            next: next_page(&body),
        },
        Err(ApiError(StatusCode::NOT_FOUND, _)) => Entries {
            entries: Vec::new(),
            next: None,
        },
        Err(error) => return Err(error),
    };
    cache::put(state, &key, &found, seconds).await?;
    Ok(found)
}

pub(super) async fn subscriptions(
    state: &AppState,
    session: &Session,
    order: &str,
    pages: usize,
) -> ApiResult<Vec<YoutubeChannel>> {
    let key = cache::key(state, &session.personal(&format!("subscriptions:{order}")));
    if let Some(cached) = cache::get::<Vec<YoutubeChannel>>(state, &key).await? {
        return Ok(cached);
    }
    let mut channels = Vec::new();
    let mut next: Option<String> = None;
    for _ in 0..pages {
        let mut query = vec![
            ("part", "snippet"),
            ("mine", "true"),
            ("order", order),
            ("maxResults", "50"),
        ];
        if let Some(page) = next.as_deref() {
            query.push(("pageToken", page));
        }
        let body = google::data(&session.token, Call::get("subscriptions", &query)).await?;
        channels.extend(items(&body).iter().filter_map(convert::subscribed_channel));
        next = next_page(&body);
        if next.is_none() {
            break;
        }
    }
    cache::put(state, &key, &channels, 30 * MINUTE).await?;
    Ok(channels)
}

pub(super) fn subscription_keys(state: &AppState, session: &Session, channel: &str) -> Vec<String> {
    ["subscriptions:alphabetical", "subscriptions:relevance"]
        .into_iter()
        .map(str::to_owned)
        .chain([format!("subscription:{channel}")])
        .map(|name| cache::key(state, &session.personal(&name)))
        .collect()
}

pub(super) async fn subscription(
    state: &AppState,
    session: &Session,
    channel: &str,
) -> ApiResult<Option<String>> {
    let key = cache::key(state, &session.personal(&format!("subscription:{channel}")));
    if let Some(cached) = cache::get::<Option<String>>(state, &key).await? {
        return Ok(cached);
    }
    let body = google::data(
        &session.token,
        Call::get(
            "subscriptions",
            &[("part", "id"), ("mine", "true"), ("forChannelId", channel)],
        ),
    )
    .await?;
    let id = items(&body)
        .iter()
        .find_map(|item| convert::text(&item["id"]));
    cache::put(state, &key, &id, 10 * MINUTE).await?;
    Ok(id)
}

pub(super) fn rating_key(state: &AppState, session: &Session, video: &str) -> String {
    cache::key(state, &session.personal(&format!("rating:{video}")))
}

pub(super) async fn rating(
    state: &AppState,
    session: &Session,
    video: &str,
) -> ApiResult<YoutubeRating> {
    let key = rating_key(state, session, video);
    if let Some(cached) = cache::get::<YoutubeRating>(state, &key).await? {
        return Ok(cached);
    }
    let body = google::data(
        &session.token,
        Call::get("videos/getRating", &[("id", video)]),
    )
    .await?;
    let rating = match items(&body)
        .first()
        .and_then(|item| item["rating"].as_str())
    {
        Some("like") => YoutubeRating::Like,
        Some("dislike") => YoutubeRating::Dislike,
        _ => YoutubeRating::None,
    };
    cache::put(state, &key, &rating, 10 * MINUTE).await?;
    Ok(rating)
}

pub(super) fn liked_key(state: &AppState, session: &Session, page: Option<&str>) -> String {
    cache::key(
        state,
        &session.personal(&format!("liked:{}", page.unwrap_or_default())),
    )
}

#[derive(Deserialize, Serialize)]
pub(super) struct Liked {
    pub ids: Vec<String>,
    pub next: Option<String>,
}

pub(super) async fn liked(
    state: &AppState,
    session: &Session,
    page: Option<&str>,
) -> ApiResult<(Vec<VideoRecord>, Option<String>)> {
    let key = liked_key(state, session, page);
    if let Some(cached) = cache::get::<Liked>(state, &key).await? {
        return Ok((records(state, session, &cached.ids).await?, cached.next));
    }
    let mut query = vec![
        ("part", VIDEO_PARTS),
        ("myRating", "like"),
        ("maxResults", "24"),
    ];
    if let Some(page) = page {
        query.push(("pageToken", page));
    }
    let body = google::data(&session.token, Call::get("videos", &query)).await?;
    let records = remember(state, &body).await?;
    let next = next_page(&body);
    let stored = Liked {
        ids: records
            .iter()
            .map(|record| record.video.id.clone())
            .collect(),
        next: next.clone(),
    };
    cache::put(state, &key, &stored, 10 * MINUTE).await?;
    Ok((records, next))
}
