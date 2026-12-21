use crate::{
    AppState,
    error::{ApiError, ApiResult},
};
use axum::{
    extract::{Path, State},
    http::StatusCode,
    response::Redirect,
};
use percent_encoding::{NON_ALPHANUMERIC, utf8_percent_encode};
use url::form_urlencoded::Serializer;
use uuid::Uuid;

fn detail(screen: &str, id: &str) -> String {
    format!("/{screen}/{}", utf8_percent_encode(id, NON_ALPHANUMERIC))
}

fn youtube(view: &str, key: &str, id: &str) -> String {
    let query = Serializer::new(String::new()).append_pair(key, id).finish();
    format!("/youtube/{view}?{query}")
}

async fn item_page(state: &AppState, id: &str) -> sqlx::Result<String> {
    let Ok(id) = Uuid::parse_str(id) else {
        return Ok("/".to_owned());
    };
    let page: Option<String> = sqlx::query_scalar("SELECT coalesce((SELECT '/movies/'||movie_id FROM movie_items WHERE item_id=$1 LIMIT 1),(SELECT '/series/'||e.series_id FROM tv_episode_items t JOIN tv_episodes e ON e.id=t.episode_id WHERE t.item_id=$1 LIMIT 1),(SELECT '/books/'||item_id FROM book_entries WHERE item_id=$1),(SELECT '/music' FROM items WHERE id=$1 AND kind='music'))")
        .bind(id)
        .fetch_one(&state.db)
        .await?;
    Ok(page.unwrap_or_else(|| "/".to_owned()))
}

pub(crate) async fn open(
    State(state): State<AppState>,
    Path((entity_type, id)): Path<(String, String)>,
) -> ApiResult<Redirect> {
    let page = match entity_type.as_str() {
        "item" => item_page(&state, &id).await?,
        "movie" => detail("movies", &id),
        "series" => detail("series", &id),
        "franchise" => detail("franchises", &id),
        "book" => detail("books", &id),
        "album" | "artist" => "/music".to_owned(),
        "playlist" => "/collections".to_owned(),
        "request" => "/requests".to_owned(),
        "youtube_channel" => youtube("channel", "id", &id),
        "youtube_playlist" => youtube("playlist", "list", &id),
        "youtube_video" => youtube("watch", "v", &id),
        _ => return Err(ApiError(StatusCode::NOT_FOUND, "not_found")),
    };
    Ok(Redirect::to(&page))
}
