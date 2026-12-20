use super::{
    cache::{self, HOUR},
    catalog::{self, Visibility},
    convert,
    google::{self, Bucket, Call},
    models::{
        YoutubeChannel, YoutubeHome, YoutubeHomeQuery, YoutubeLibrary, YoutubePageQuery,
        YoutubePlaylist, YoutubePlaylistPage, YoutubePlaylists, YoutubeSearchQuery,
        YoutubeSearchResults, YoutubeUploadKind, YoutubeVideo, YoutubeVideoPage,
    },
    session::{self, Session},
};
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
use futures_util::{StreamExt, TryStreamExt, stream};
use pureportal_api::cursor::Page;
use serde::{Deserialize, Serialize};
use serde_json::Value;

const FEED_CHANNELS: usize = 100;
const FEED_SIZE: usize = 60;
const LIKED_PLAYLIST: &str = "liked";

async fn progress_ids(
    state: &AppState,
    session: &Session,
    unfinished: bool,
    limit: i64,
) -> ApiResult<Vec<String>> {
    Ok(sqlx::query_scalar("SELECT video_id FROM youtube_progress WHERE profile_id=$1 AND (NOT $2 OR (NOT watched AND NOT dismissed AND position_seconds>=15)) ORDER BY updated_at DESC LIMIT $3")
        .bind(session.profile_id)
        .bind(unfinished)
        .bind(limit)
        .fetch_all(&state.db)
        .await?)
}

#[derive(Deserialize, Serialize)]
struct Popular {
    ids: Vec<String>,
}

async fn popular(
    state: &AppState,
    session: &Session,
    region: Option<&str>,
) -> ApiResult<Vec<YoutubeVideo>> {
    let region = region
        .filter(|region| region.len() == 2 && region.bytes().all(|byte| byte.is_ascii_uppercase()));
    let key = cache::key(state, &format!("popular:{}", region.unwrap_or_default()));
    if let Some(cached) = cache::get::<Popular>(state, &key).await? {
        return catalog::videos(state, session, &cached.ids).await;
    }
    let mut query = vec![
        ("part", catalog::VIDEO_PARTS),
        ("chart", "mostPopular"),
        ("maxResults", "24"),
    ];
    if let Some(region) = region {
        query.push(("regionCode", region));
    }
    let body = google::data(&session.token, Call::get("videos", &query)).await?;
    let records = catalog::remember(state, &body).await?;
    let ids = records
        .iter()
        .map(|record| record.video.id.clone())
        .collect();
    cache::put(state, &key, &Popular { ids }, HOUR).await?;
    catalog::cards(state, session, records).await
}

#[utoipa::path(
    get,
    path = "/youtube-videos/home",
    operation_id = "get_youtube_home",
    tag = "youtube",
    summary = "Get YouTube's start page",
    description = "Returns recommended, trending and continue-watching YouTube videos for the caller.",
    params(YoutubeHomeQuery),
    responses((status = 200, description = "OK", body = YoutubeHome)),
    extensions(("x-pureportal" = json!({"mcp": "catalog", "area": "youtube", "openWorld": true})))
)]
pub async fn home(
    State(state): State<AppState>,
    headers: HeaderMap,
    Query(query): Query<YoutubeHomeQuery>,
) -> ApiResult<Json<YoutubeHome>> {
    let identity = auth::authenticate(&state, &headers).await?;
    let session = session::open(&state, &identity).await?;
    let started = progress_ids(&state, &session, true, 20).await?;
    Ok(Json(YoutubeHome {
        continue_watching: catalog::videos(&state, &session, &started).await?,
        popular: popular(&state, &session, query.region.as_deref()).await?,
    }))
}

#[utoipa::path(
    get,
    path = "/youtube-videos/feed",
    operation_id = "list_youtube_feed",
    tag = "youtube",
    summary = "List new videos from subscriptions",
    description = "Lists the newest videos of the YouTube channels the caller subscribes to, newest first.",
    params(crate::api::Pagination),
    responses((status = 200, description = "OK", body = Page<YoutubeVideo>)),
    extensions(("x-pureportal" = json!({"mcp": "catalog", "area": "youtube", "openWorld": true})))
)]
pub async fn feed(
    State(state): State<AppState>,
    headers: HeaderMap,
    Query(page): Query<crate::api::Pagination>,
) -> ApiResult<Json<Page<YoutubeVideo>>> {
    let identity = auth::authenticate(&state, &headers).await?;
    let session = session::open(&state, &identity).await?;
    let channels = catalog::subscriptions(&state, &session, "relevance", 2).await?;
    let state_ref = &state;
    let session_ref = &session;
    let mut entries: Vec<catalog::Entry> = stream::iter(channels.into_iter().take(FEED_CHANNELS))
        .map(|channel| async move {
            let playlist = catalog::uploads(&channel.id, YoutubeUploadKind::Videos);
            catalog::entries(
                state_ref,
                session_ref,
                &playlist,
                None,
                6,
                Visibility::Public,
            )
            .await
            .map(|found| found.entries)
        })
        .buffer_unordered(8)
        .try_concat()
        .await?;
    entries.sort_by_key(|entry| std::cmp::Reverse(entry.published_at));
    let ids: Vec<String> = entries
        .into_iter()
        .take(FEED_SIZE)
        .map(|entry| entry.video_id)
        .collect();
    Ok(Json(page.apply(
        catalog::videos(&state, &session, &ids).await?,
        |video| video.id.clone(),
    )?))
}

#[utoipa::path(
    get,
    path = "/youtube-subscriptions",
    operation_id = "list_youtube_subscriptions",
    tag = "youtube",
    summary = "List subscribed YouTube channels",
    description = "Lists the YouTube channels the caller subscribes to.",
    params(crate::api::Pagination),
    responses((status = 200, description = "OK", body = Page<YoutubeChannel>)),
    extensions(("x-pureportal" = json!({"mcp": "catalog", "area": "youtube", "openWorld": true})))
)]
pub async fn subscriptions(
    State(state): State<AppState>,
    headers: HeaderMap,
    Query(page): Query<crate::api::Pagination>,
) -> ApiResult<Json<Page<YoutubeChannel>>> {
    let identity = auth::authenticate(&state, &headers).await?;
    let session = session::open(&state, &identity).await?;
    Ok(Json(page.apply(
        catalog::subscriptions(&state, &session, "alphabetical", 10).await?,
        |channel| channel.id.clone(),
    )?))
}

async fn own_playlists(state: &AppState, session: &Session) -> ApiResult<Vec<YoutubePlaylist>> {
    let key = cache::key(state, &session.personal("playlists"));
    if let Some(cached) = cache::get::<Vec<YoutubePlaylist>>(state, &key).await? {
        return Ok(cached);
    }
    let body = google::data(
        &session.token,
        Call::get(
            "playlists",
            &[
                ("part", "snippet,contentDetails"),
                ("mine", "true"),
                ("maxResults", "50"),
            ],
        ),
    )
    .await?;
    let playlists = playlist_items(&body);
    cache::put(state, &key, &playlists, 10 * cache::MINUTE).await?;
    Ok(playlists)
}

#[derive(Deserialize, Serialize)]
struct StoredPlaylists {
    items: Vec<YoutubePlaylist>,
    next: Option<String>,
}

fn playlist_items(body: &Value) -> Vec<YoutubePlaylist> {
    body["items"]
        .as_array()
        .map(|items| items.iter().filter_map(convert::playlist).collect())
        .unwrap_or_default()
}

#[utoipa::path(
    get,
    path = "/youtube-videos/library",
    operation_id = "get_youtube_library",
    tag = "youtube",
    summary = "Get the caller's YouTube library",
    description = "Returns the caller's YouTube playlists, liked videos and watch-later list.",
    responses((status = 200, description = "OK", body = YoutubeLibrary)),
    extensions(("x-pureportal" = json!({"mcp": "catalog", "area": "youtube", "openWorld": true})))
)]
pub async fn library(
    State(state): State<AppState>,
    headers: HeaderMap,
) -> ApiResult<Json<YoutubeLibrary>> {
    let identity = auth::authenticate(&state, &headers).await?;
    let session = session::open(&state, &identity).await?;
    let watched = progress_ids(&state, &session, false, 24).await?;
    let (liked, _) = catalog::liked(&state, &session, None).await?;
    Ok(Json(YoutubeLibrary {
        history: catalog::videos(&state, &session, &watched).await?,
        liked: catalog::cards(&state, &session, liked).await?,
        playlists: own_playlists(&state, &session).await?,
    }))
}

#[utoipa::path(
    get,
    path = "/youtube-videos/history",
    operation_id = "list_youtube_history",
    tag = "youtube",
    summary = "List watched YouTube videos",
    description = "Lists the YouTube videos the caller watched on this server, most recent first.",
    params(crate::api::Pagination),
    responses((status = 200, description = "OK", body = Page<YoutubeVideo>)),
    extensions(("x-pureportal" = json!({"mcp": "catalog", "area": "youtube"})))
)]
pub async fn history(
    State(state): State<AppState>,
    headers: HeaderMap,
    Query(page): Query<crate::api::Pagination>,
) -> ApiResult<Json<Page<YoutubeVideo>>> {
    let identity = auth::authenticate(&state, &headers).await?;
    let session = session::open(&state, &identity).await?;
    let watched = progress_ids(&state, &session, false, 200).await?;
    Ok(Json(page.apply(
        catalog::videos(&state, &session, &watched).await?,
        |video| video.id.clone(),
    )?))
}

async fn playlist_details(
    state: &AppState,
    session: &Session,
    id: &str,
) -> ApiResult<YoutubePlaylist> {
    let key = cache::key(state, &session.personal(&format!("playlist:{id}")));
    if let Some(cached) = cache::get::<YoutubePlaylist>(state, &key).await? {
        return Ok(cached);
    }
    let body = google::data(
        &session.token,
        Call::get(
            "playlists",
            &[("part", "snippet,contentDetails"), ("id", id)],
        ),
    )
    .await?;
    let playlist = playlist_items(&body)
        .into_iter()
        .next()
        .ok_or(ApiError(StatusCode::NOT_FOUND, "unavailable"))?;
    cache::put(state, &key, &playlist, HOUR).await?;
    Ok(playlist)
}

#[utoipa::path(
    get,
    path = "/youtube-playlists/{id}",
    operation_id = "get_youtube_playlist",
    tag = "youtube",
    summary = "Get a YouTube playlist",
    description = "Returns a YouTube playlist with its videos. Pass `nextCursor` from a previous result as `cursor` for more videos.",
    params(("id" = String, Path, max_length = 100, description = "YouTube playlist ID"), YoutubePageQuery),
    responses((status = 200, description = "OK", body = YoutubePlaylistPage)),
    extensions(("x-pureportal" = json!({"mcp": "catalog", "area": "youtube", "openWorld": true})))
)]
pub async fn playlist(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(id): Path<String>,
    Query(query): Query<YoutubePageQuery>,
) -> ApiResult<Json<YoutubePlaylistPage>> {
    let identity = auth::authenticate(&state, &headers).await?;
    let page = catalog::page(query.cursor.as_deref())?;
    let session = session::open(&state, &identity).await?;
    if id == LIKED_PLAYLIST {
        let (records, next) = catalog::liked(&state, &session, page).await?;
        return Ok(Json(YoutubePlaylistPage {
            playlist: None,
            items: catalog::cards(&state, &session, records).await?,
            next_cursor: next,
        }));
    }
    let id = catalog::playlist_id(&id)?;
    let playlist = playlist_details(&state, &session, id).await?;
    let entries = catalog::entries(&state, &session, id, page, 50, Visibility::Personal).await?;
    let ids: Vec<String> = entries
        .entries
        .into_iter()
        .map(|entry| entry.video_id)
        .collect();
    Ok(Json(YoutubePlaylistPage {
        playlist: Some(playlist),
        items: catalog::videos(&state, &session, &ids).await?,
        next_cursor: entries.next,
    }))
}

#[derive(Deserialize, Serialize)]
struct Found {
    channels: Vec<String>,
    playlists: Vec<String>,
    videos: Vec<String>,
    next: Option<String>,
}

fn search_query(value: &str) -> ApiResult<&str> {
    let value = value.trim();
    if value.is_empty() || value.chars().count() > 200 || value.chars().any(char::is_control) {
        return Err(ApiError(StatusCode::BAD_REQUEST, "invalid_request"));
    }
    Ok(value)
}

async fn found(
    state: &AppState,
    session: &Session,
    text: &str,
    page: Option<&str>,
) -> ApiResult<Found> {
    let key = cache::key(
        state,
        &format!(
            "search:{}",
            security::digest(&format!(
                "{}\n{}",
                text.to_lowercase(),
                page.unwrap_or_default()
            ))
        ),
    );
    if let Some(cached) = cache::get::<Found>(state, &key).await? {
        return Ok(cached);
    }
    let mut query = vec![
        ("part", "snippet"),
        ("q", text),
        ("type", "video,channel,playlist"),
        ("maxResults", "25"),
    ];
    if let Some(page) = page {
        query.push(("pageToken", page));
    }
    let body = google::data(
        &session.token,
        Call {
            bucket: Bucket::Search,
            ..Call::get("search", &query)
        },
    )
    .await?;
    let mut found = Found {
        channels: Vec::new(),
        playlists: Vec::new(),
        videos: Vec::new(),
        next: catalog::next_page(&body),
    };
    for item in body["items"]
        .as_array()
        .map(Vec::as_slice)
        .unwrap_or_default()
    {
        let id = &item["id"];
        match id["kind"].as_str() {
            Some("youtube#video") => found.videos.extend(convert::text(&id["videoId"])),
            Some("youtube#channel") => found.channels.extend(convert::text(&id["channelId"])),
            Some("youtube#playlist") => found.playlists.extend(convert::text(&id["playlistId"])),
            _ => {}
        }
    }
    cache::put(state, &key, &found, 12 * HOUR).await?;
    Ok(found)
}

async fn public_playlists(
    state: &AppState,
    session: &Session,
    ids: &[String],
) -> ApiResult<Vec<YoutubePlaylist>> {
    if ids.is_empty() {
        return Ok(Vec::new());
    }
    let joined = ids.join(",");
    let key = cache::key(state, &format!("playlists:{}", security::digest(&joined)));
    if let Some(cached) = cache::get::<Vec<YoutubePlaylist>>(state, &key).await? {
        return Ok(cached);
    }
    let body = google::data(
        &session.token,
        Call::get(
            "playlists",
            &[
                ("part", "snippet,contentDetails"),
                ("id", &joined),
                ("maxResults", "50"),
            ],
        ),
    )
    .await?;
    let playlists = playlist_items(&body);
    cache::put(state, &key, &playlists, HOUR).await?;
    Ok(playlists)
}

#[utoipa::path(
    get,
    path = "/youtube-videos/search",
    operation_id = "find_youtube_videos",
    tag = "youtube",
    summary = "Search YouTube",
    description = "Searches YouTube for videos, channels and playlists. Pass `nextCursor` from a previous result as `cursor` for more.",
    params(YoutubeSearchQuery),
    responses((status = 200, description = "OK", body = YoutubeSearchResults)),
    extensions(("x-pureportal" = json!({"mcp": "catalog", "area": "youtube", "openWorld": true})))
)]
pub async fn search(
    State(state): State<AppState>,
    headers: HeaderMap,
    Query(query): Query<YoutubeSearchQuery>,
) -> ApiResult<Json<YoutubeSearchResults>> {
    let identity = auth::authenticate(&state, &headers).await?;
    let text = search_query(&query.q)?;
    let page = catalog::page(query.cursor.as_deref())?;
    let session = session::open(&state, &identity).await?;
    let found = found(&state, &session, text, page).await?;
    Ok(Json(YoutubeSearchResults {
        channels: catalog::channels(&state, &session, &found.channels).await?,
        playlists: public_playlists(&state, &session, &found.playlists).await?,
        videos: catalog::videos(&state, &session, &found.videos).await?,
        next_cursor: found.next,
    }))
}

pub(super) async fn channel_playlists(
    state: &AppState,
    session: &Session,
    channel: &str,
    page: Option<&str>,
) -> ApiResult<YoutubePlaylists> {
    let key = cache::key(
        state,
        &format!("channel-playlists:{channel}:{}", page.unwrap_or_default()),
    );
    if let Some(cached) = cache::get::<StoredPlaylists>(state, &key).await? {
        return Ok(YoutubePlaylists {
            items: cached.items,
            next_cursor: cached.next,
        });
    }
    let mut query = vec![
        ("part", "snippet,contentDetails"),
        ("channelId", channel),
        ("maxResults", "24"),
    ];
    if let Some(page) = page {
        query.push(("pageToken", page));
    }
    let body = google::data(&session.token, Call::get("playlists", &query)).await?;
    let stored = StoredPlaylists {
        items: playlist_items(&body),
        next: catalog::next_page(&body),
    };
    cache::put(state, &key, &stored, HOUR).await?;
    Ok(YoutubePlaylists {
        items: stored.items,
        next_cursor: stored.next,
    })
}

pub(super) async fn uploads_page(
    state: &AppState,
    session: &Session,
    channel: &str,
    kind: YoutubeUploadKind,
    page: Option<&str>,
) -> ApiResult<YoutubeVideoPage> {
    let playlist = catalog::uploads(channel, kind);
    let entries = catalog::entries(state, session, &playlist, page, 24, Visibility::Public).await?;
    let ids: Vec<String> = entries
        .entries
        .into_iter()
        .map(|entry| entry.video_id)
        .collect();
    Ok(YoutubeVideoPage {
        items: catalog::videos(state, session, &ids).await?,
        next_cursor: entries.next,
    })
}
