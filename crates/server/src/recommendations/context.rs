use super::{models::RecommendationKind, prompt::Viewer};
use crate::{AppState, catalog, movies, music, television};
use anyhow::Result;
use serde_json::{Map, Value, json};

const LIBRARY_LIMIT: i64 = 2000;
const HISTORY_LIMIT: i64 = 40;
const BOOK_PRESENT: &str = "EXISTS(SELECT 1 FROM media_files f WHERE f.item_id=b.item_id)";

async fn strings(state: &AppState, viewer: Viewer, sql: String) -> Result<Vec<String>> {
    Ok(sqlx::query_scalar(sqlx::AssertSqlSafe(sql))
        .bind(viewer.age_limit)
        .bind(viewer.profile)
        .bind(false)
        .bind(LIBRARY_LIMIT)
        .fetch_all(&state.db)
        .await?)
}

fn only(anime: String, kind: RecommendationKind) -> String {
    if kind.animated() {
        format!("({anime})")
    } else {
        "true".into()
    }
}

fn movies_sql(kind: RecommendationKind) -> String {
    format!(
        "SELECT w.title || ' (' || coalesce(w.year::text || ', ','') || CASE WHEN {anime} THEN 'anime movie' ELSE 'movie' END || ')' AS line,(SELECT max(i.created_at) FROM movie_items m JOIN items i ON i.id=m.item_id WHERE m.movie_id=w.id) AS added FROM movie_works w JOIN libraries l ON l.id=w.library_id WHERE {access} AND {movie_age} AND NOT l.protected AND {present} AND {only}",
        anime = movies::catalog::anime(),
        access = catalog::ACCESS,
        movie_age = catalog::MOVIE_AGE_ALLOWED,
        present = movies::catalog::PRESENT,
        only = only(movies::catalog::anime(), kind),
    )
}

fn series_sql(kind: RecommendationKind) -> String {
    format!(
        "SELECT s.title || CASE WHEN {anime} THEN ' (anime series)' ELSE ' (series)' END,(SELECT max(i.created_at) FROM tv_episodes e JOIN tv_episode_items m ON m.episode_id=e.id JOIN items i ON i.id=m.item_id WHERE e.series_id=s.id) FROM tv_series s JOIN libraries l ON l.id=s.library_id WHERE {filter} AND NOT l.protected AND {only}",
        anime = television::catalog::anime(),
        filter = television::catalog::series_filter(),
        only = only(television::catalog::anime(), kind),
    )
}

async fn videos(state: &AppState, viewer: Viewer, kind: RecommendationKind) -> Result<Vec<String>> {
    let parts = match kind {
        RecommendationKind::Movie | RecommendationKind::AnimeMovie => movies_sql(kind),
        RecommendationKind::Series | RecommendationKind::AnimeSeries => series_sql(kind),
        _ => format!("{} UNION ALL {}", movies_sql(kind), series_sql(kind)),
    };
    strings(
        state,
        viewer,
        format!(
            "SELECT line FROM ({parts}) t(line,added) ORDER BY added DESC NULLS LAST,line LIMIT $4"
        ),
    )
    .await
}

async fn books(state: &AppState, viewer: Viewer) -> Result<Vec<String>> {
    strings(
        state,
        viewer,
        format!(
            "SELECT b.title || coalesce(' by ' || b.authors[1],'') || ' (' || coalesce(b.year::text || ', ','') || b.category || ')' FROM book_entries b JOIN libraries l ON l.id=b.library_id WHERE {} AND {} AND NOT l.protected AND {BOOK_PRESENT} ORDER BY b.added_at DESC,b.item_id LIMIT $4",
            catalog::ACCESS,
            catalog::BOOK_AGE_ALLOWED
        ),
    )
    .await
}

async fn songs(state: &AppState, viewer: Viewer) -> Result<Vec<String>> {
    strings(
        state,
        viewer,
        format!(
            "SELECT line FROM (SELECT DISTINCT ON (rr.id) rr.title || coalesce(' — ' || (SELECT string_agg(c.credited_name,', ' ORDER BY c.position) FROM music_credits c WHERE c.item_id=i.id AND c.role='artist'),'') AS line FROM music_tracks t JOIN items i ON i.id=t.item_id JOIN libraries l ON l.id=t.library_id JOIN music_recordings rr ON rr.id=t.recording_id WHERE {} AND {} ORDER BY rr.id,i.id) found ORDER BY random() LIMIT $4",
            catalog::ACCESS,
            music::catalog::TRACK_VISIBLE
        ),
    )
    .await
}

async fn personal(state: &AppState, viewer: Viewer, source: &str) -> Result<Vec<String>> {
    let sql = format!(
        "SELECT title FROM (
            SELECT coalesce(w.title,s.title,b.title,rr.title) AS title,max(x.at) AS at FROM {source} x JOIN items i ON i.id=x.item_id JOIN libraries l ON l.id=i.library_id
            LEFT JOIN movie_items m ON m.item_id=i.id LEFT JOIN movie_works w ON w.id=m.movie_id
            LEFT JOIN tv_episode_items te ON te.item_id=i.id LEFT JOIN tv_episodes e ON e.id=te.episode_id LEFT JOIN tv_series s ON s.id=e.series_id
            LEFT JOIN book_entries b ON b.item_id=i.id
            LEFT JOIN music_tracks mt ON mt.item_id=i.id LEFT JOIN music_recordings rr ON rr.id=mt.recording_id
            WHERE x.profile_id=$1 AND NOT l.protected AND coalesce(w.title,s.title,b.title,rr.title) IS NOT NULL
            GROUP BY 1
        ) t ORDER BY at DESC LIMIT $2"
    );
    Ok(sqlx::query_scalar(sqlx::AssertSqlSafe(sql))
        .bind(viewer.profile)
        .bind(HISTORY_LIMIT)
        .fetch_all(&state.db)
        .await?)
}

pub(super) async fn viewer(
    state: &AppState,
    viewer: Viewer,
    kind: RecommendationKind,
) -> Result<Value> {
    let mut library = Map::new();
    if !matches!(
        kind,
        RecommendationKind::Book | RecommendationKind::Song | RecommendationKind::Playlist
    ) {
        library.insert(
            "movies_and_series".into(),
            json!(videos(state, viewer, kind).await?),
        );
    }
    if matches!(kind, RecommendationKind::Any | RecommendationKind::Book) {
        library.insert("books".into(), json!(books(state, viewer).await?));
    }
    if matches!(
        kind,
        RecommendationKind::Any | RecommendationKind::Song | RecommendationKind::Playlist
    ) {
        library.insert("songs".into(), json!(songs(state, viewer).await?));
    }
    Ok(json!({
        "library": library,
        "recent_history": personal(state, viewer, "(SELECT profile_id,item_id,updated_at AS at FROM progress WHERE watched OR position>0 UNION ALL SELECT profile_id,item_id,updated_at FROM book_progress)").await?,
        "favorites": personal(state, viewer, "(SELECT profile_id,item_id,now() AS at FROM favorites)").await?,
    }))
}
