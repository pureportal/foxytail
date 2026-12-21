pub(crate) mod audit;
mod prompts;

use crate::{AppState, oauth::Authorization, security};
use pureportal_api::{
    api::Api,
    mcp::{EntityResource, McpEndpoint, McpOptions},
};
use std::sync::Arc;

const SLUG: &str = "foxytail";
const INSTRUCTIONS: &str = "Foxytail is a household media server with movies, series, music, books, comics and YouTube in one library. Look through what the household has with search_library and get_item. Find titles it does not have with discover_titles or find_titles and ask for them with request_title; the server then finds and downloads them. Follow requests with list_requests and downloads with get_download_queue. Play titles on a TV or phone with list_playback_devices and control_playback. Everything else is reachable through the catalog tools.";

const RESOURCES: [(&str, &str, &str, &str); 12] = [
    (
        "item",
        "Library title",
        "A movie, episode, track, book or comic in the library",
        "get_item",
    ),
    (
        "movie",
        "Movie",
        "A movie with its editions and versions",
        "get_movie",
    ),
    (
        "series",
        "Series",
        "A series with its seasons",
        "get_series",
    ),
    (
        "album",
        "Album",
        "A music album with its tracks",
        "get_album",
    ),
    (
        "artist",
        "Artist",
        "A music artist with their albums",
        "get_artist",
    ),
    (
        "book",
        "Book",
        "A book or comic with its reading progress",
        "get_book",
    ),
    (
        "franchise",
        "Franchise",
        "A franchise or collection of related movies and series",
        "get_franchise",
    ),
    (
        "playlist",
        "Playlist",
        "A playlist with its rules or titles",
        "get_playlist",
    ),
    (
        "request",
        "Request",
        "A request for a title with its download and import progress",
        "get_request",
    ),
    (
        "youtube_channel",
        "YouTube channel",
        "A YouTube channel",
        "get_youtube_channel",
    ),
    (
        "youtube_playlist",
        "YouTube playlist",
        "A YouTube playlist",
        "get_youtube_playlist",
    ),
    (
        "youtube_video",
        "YouTube video",
        "A YouTube video",
        "get_youtube_video",
    ),
];

pub(crate) fn endpoint(
    state: &AppState,
    api: Api,
    authorization: Arc<Authorization>,
) -> Result<McpEndpoint, String> {
    McpEndpoint::new(McpOptions {
        slug: SLUG.to_owned(),
        title: crate::api::TITLE.to_owned(),
        version: env!("CARGO_PKG_VERSION").to_owned(),
        origin: state.config.origin(),
        instructions: INSTRUCTIONS.to_owned(),
        api,
        authenticator: authorization,
        state_secret: security::digest(&format!("mcp:{}", hex::encode(state.config.master_key)))
            .into_bytes(),
        audit: Arc::new(audit::ToolCallAudit(state.db.clone())),
        tools: Vec::new(),
        resources: RESOURCES
            .iter()
            .map(
                |(entity_type, title, description, operation)| EntityResource {
                    entity_type: (*entity_type).to_owned(),
                    title: (*title).to_owned(),
                    description: (*description).to_owned(),
                    operation: (*operation).to_owned(),
                    complete: None,
                },
            )
            .collect(),
        prompts: prompts::all(),
        allowed_hostnames: Vec::new(),
        role_scopes: None,
        app_url: None,
    })
}
