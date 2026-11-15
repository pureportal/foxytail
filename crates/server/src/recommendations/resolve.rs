use super::{
    models::{RecommendedKind, RecommendedTitle},
    prompt::{Pick, Viewer},
};
use crate::{
    AppState, books, catalog,
    error::ApiError,
    integrations::Integration,
    metadata::discover::{DiscoverItem, DiscoverRequest, images::valid_image_file, tmdb_get},
    movies, music, television,
};
use anyhow::Result;
use serde_json::Value;
use uuid::Uuid;

fn image(value: &Value) -> Option<String> {
    value
        .as_str()?
        .strip_prefix('/')
        .filter(|file| valid_image_file(file))
        .map(str::to_owned)
}

fn text(value: &Value, limit: usize) -> Option<String> {
    value
        .as_str()
        .map(str::trim)
        .filter(|text| !text.is_empty())
        .map(|text| {
            text.chars()
                .filter(|c| !c.is_control())
                .take(limit)
                .collect()
        })
}

async fn search(
    state: &AppState,
    integration: &Integration,
    pick: &RecommendedTitle,
    movie: bool,
    language: &str,
) -> Result<Option<DiscoverItem>> {
    let (entity, path, year_field) = if movie {
        ("movie", "/3/search/movie", "primary_release_year")
    } else {
        ("tv", "/3/search/tv", "first_air_date_year")
    };
    let mut parameters = vec![
        ("query", pick.title.clone()),
        ("include_adult", "false".to_owned()),
        ("language", language.to_owned()),
    ];
    if let Some(year) = pick.year {
        parameters.push((year_field, year.to_string()));
    }
    let value = match tmdb_get(state, integration, path, &parameters).await {
        Ok(value) => value,
        Err(ApiError(_, "provider_rate_limited" | "provider_cooling_down")) => return Ok(None),
        Err(error) => anyhow::bail!(error.1),
    };
    let Some(result) = value["results"]
        .as_array()
        .and_then(|results| results.iter().find(|result| result["adult"] != true))
    else {
        return Ok(None);
    };
    let Some(id) = result["id"].as_u64().filter(|id| *id > 0) else {
        return Ok(None);
    };
    let title = text(&result[if movie { "title" } else { "name" }], 300)
        .unwrap_or_else(|| pick.title.clone());
    let release_date = text(
        &result[if movie {
            "release_date"
        } else {
            "first_air_date"
        }],
        10,
    )
    .filter(|date| chrono::NaiveDate::parse_from_str(date, "%Y-%m-%d").is_ok());
    let mut item = DiscoverItem::new(
        id.to_string(),
        entity,
        if movie { "movie" } else { "series" },
        title,
    );
    item.year = release_date
        .as_deref()
        .and_then(|date| date.get(..4))
        .and_then(|year| year.parse().ok());
    item.release_date = release_date;
    item.overview = text(&result["overview"], 2000);
    item.poster = image(&result["poster_path"]);
    item.backdrop = image(&result["backdrop_path"]);
    item.original_language = text(&result["original_language"], 16);
    item.genres = result["genre_ids"]
        .as_array()
        .map(|genres| {
            genres
                .iter()
                .filter_map(|genre| genre.as_u64().and_then(|genre| u32::try_from(genre).ok()))
                .collect()
        })
        .unwrap_or_default();
    item.rating = result["vote_average"]
        .as_f64()
        .filter(|rating| *rating > 0.0 && *rating <= 10.0)
        .map(|rating| rating as f32);
    item.votes = result["vote_count"]
        .as_u64()
        .and_then(|votes| u32::try_from(votes).ok())
        .unwrap_or(0);
    Ok(Some(item))
}

async fn owned(
    state: &AppState,
    viewer: Viewer,
    pick: &RecommendedTitle,
    movie: bool,
    provider_id: Option<&str>,
) -> Result<Option<Value>> {
    let query = if movie {
        sqlx::query_scalar(sqlx::AssertSqlSafe(format!(
            "SELECT {} FROM movie_works w JOIN libraries l ON l.id=w.library_id WHERE {} AND {} AND NOT l.protected AND {} AND ((lower(w.title)=lower($4) AND ($6::int IS NULL OR w.year IS NULL OR abs(w.year-$6)<=1)) OR w.external_ids->'tmdb:movie'->>'id'=$5) ORDER BY (w.external_ids->'tmdb:movie'->>'id'=$5) DESC NULLS LAST,w.id LIMIT 1",
            movies::catalog::movie_value(),
            catalog::ACCESS,
            catalog::MOVIE_AGE_ALLOWED,
            movies::catalog::PRESENT
        )))
    } else {
        sqlx::query_scalar(sqlx::AssertSqlSafe(format!(
            "SELECT {} FROM tv_series s JOIN libraries l ON l.id=s.library_id WHERE {} AND NOT l.protected AND (lower(s.title)=lower($4) OR s.external_ids->'tmdb:tv'->>'id'=$5) ORDER BY (s.external_ids->'tmdb:tv'->>'id'=$5) DESC NULLS LAST,s.id LIMIT 1",
            television::catalog::series_value(),
            television::catalog::series_filter()
        )))
    };
    let query = query
        .bind(viewer.age_limit)
        .bind(viewer.profile)
        .bind(false)
        .bind(&pick.title)
        .bind(provider_id);
    let query = if movie { query.bind(pick.year) } else { query };
    Ok(query.fetch_optional(&state.db).await?)
}

async fn request(state: &AppState, item: &DiscoverItem) -> Result<Option<DiscoverRequest>> {
    let row: Option<(Uuid, String)> = sqlx::query_as("SELECT id,status FROM requests WHERE provider=$1 AND external_id=$2 AND NOT protected AND resolution IS NULL AND upgrade_of IS NULL AND status NOT IN ('cancelled','rejected') ORDER BY created_at DESC LIMIT 1")
        .bind(format!("tmdb:{}", item.entity))
        .bind(&item.id)
        .fetch_optional(&state.db)
        .await?;
    Ok(row.map(|(id, status)| DiscoverRequest {
        id,
        status,
        languages: Vec::new(),
    }))
}

async fn book(state: &AppState, viewer: Viewer, pick: &RecommendedTitle) -> Result<Option<Value>> {
    Ok(sqlx::query_scalar(sqlx::AssertSqlSafe(format!(
        "SELECT {} {} WHERE {} AND NOT l.protected AND (lower(b.title)=lower($4) OR lower(b.series)=lower($4)) ORDER BY lower(b.title)=lower($4) DESC,EXISTS(SELECT 1 FROM unnest(b.authors) AS author(name) WHERE lower(author.name)=lower($5)) DESC,b.volume NULLS FIRST,b.item_id LIMIT 1",
        books::catalog::book_value(),
        books::catalog::FROM,
        books::catalog::scope()
    )))
    .bind(viewer.age_limit)
    .bind(viewer.profile)
    .bind(false)
    .bind(&pick.title)
    .bind(&pick.creator)
    .fetch_optional(&state.db)
    .await?)
}

async fn track(state: &AppState, viewer: Viewer, pick: &RecommendedTitle) -> Result<Option<Value>> {
    Ok(sqlx::query_scalar(sqlx::AssertSqlSafe(format!(
        "SELECT jsonb_build_object('id',i.id,'release_id',t.release_id,'artists',coalesce((SELECT jsonb_agg(c.credited_name ORDER BY c.position) FROM music_credits c WHERE c.item_id=i.id AND c.role='artist'),'[]'),'artwork',{artwork}) FROM music_tracks t JOIN items i ON i.id=t.item_id JOIN libraries l ON l.id=t.library_id JOIN music_recordings rr ON rr.id=t.recording_id LEFT JOIN music_releases r ON r.id=t.release_id WHERE {access} AND {visible} AND lower(rr.title)=lower($4) AND ($5::text IS NULL OR EXISTS(SELECT 1 FROM music_credits c WHERE c.item_id=i.id AND c.role IN ('artist','album_artist') AND (strpos(lower($5),lower(c.credited_name))>0 OR strpos(lower(c.credited_name),lower($5))>0))) ORDER BY t.release_id IS NULL,i.id LIMIT 1",
        artwork = crate::artwork::reference::sql(crate::artwork::models::ArtworkKind::Release),
        access = catalog::ACCESS,
        visible = music::catalog::TRACK_VISIBLE,
    )))
    .bind(viewer.age_limit)
    .bind(viewer.profile)
    .bind(false)
    .bind(&pick.title)
    .bind(&pick.creator)
    .fetch_optional(&state.db)
    .await?)
}

async fn video(
    state: &AppState,
    viewer: Viewer,
    integration: Option<&Integration>,
    language: &str,
    title: &mut RecommendedTitle,
) -> Result<()> {
    let movie = title.kind == RecommendedKind::Movie;
    let found = match integration {
        Some(integration) => search(state, integration, title, movie, language).await?,
        None => None,
    };
    let owned = owned(
        state,
        viewer,
        title,
        movie,
        found.as_ref().map(|item| item.id.as_str()),
    )
    .await?;
    match owned {
        Some(value) if movie => title.movie = Some(serde_json::from_value(value)?),
        Some(value) => title.series = Some(serde_json::from_value(value)?),
        None => {
            if let Some(mut item) = found {
                item.request = request(state, &item).await?;
                title.year = title.year.or(item.year.map(i32::from));
                title.discover = Some(item);
            }
        }
    }
    Ok(())
}

pub(super) async fn title(
    state: &AppState,
    viewer: Viewer,
    integration: Option<&Integration>,
    language: &str,
    pick: Pick,
) -> Result<RecommendedTitle> {
    let mut title = RecommendedTitle {
        title: pick.title,
        year: pick.year,
        kind: pick.kind,
        creator: pick.creator,
        reason: pick.reason,
        movie: None,
        series: None,
        book: None,
        track: None,
        discover: None,
    };
    match title.kind {
        RecommendedKind::Movie | RecommendedKind::Series => {
            video(state, viewer, integration, language, &mut title).await?
        }
        RecommendedKind::Book => {
            title.book = book(state, viewer, &title)
                .await?
                .map(serde_json::from_value)
                .transpose()?
        }
        RecommendedKind::Song => {
            title.track = track(state, viewer, &title)
                .await?
                .map(serde_json::from_value)
                .transpose()?
        }
    }
    Ok(title)
}
