use super::models::*;
use crate::catalog::ordering::{Ordering, SortOrder};
use crate::media::chapters;
use crate::{
    AppState,
    auth::{self, Identity},
    catalog,
    error::{ApiError, ApiResult},
};
use axum::{
    Json,
    extract::{Path, Query, State},
    http::{HeaderMap, StatusCode},
};
use serde::Deserialize;
use serde_json::{Value, json};
use std::path::Path as FilePath;
use uuid::Uuid;

#[derive(Clone, Copy, Default, Deserialize, serde::Serialize, utoipa::ToSchema)]
#[serde(rename_all = "snake_case")]
pub enum MovieSort {
    #[default]
    Title,
    Added,
    Watched,
    Year,
    Runtime,
    RatingTmdb,
    RatingImdb,
    RatingRottenTomatoes,
    RatingMetacritic,
    RatingMedian,
    RatingCritics,
    RatingAudience,
}
const ADDED: &str = "(SELECT max(i.created_at) FROM movie_items m JOIN items i ON i.id=m.item_id WHERE m.movie_id=w.id)";
const LAST_WATCHED: &str = "(SELECT max(p.updated_at) FROM movie_items m JOIN progress p ON p.item_id=m.item_id AND p.profile_id=$2 WHERE m.movie_id=w.id AND (p.watched OR p.position>0))";
const FAVORITE: &str = "EXISTS(SELECT 1 FROM movie_items m JOIN favorites f ON f.item_id=m.item_id AND f.profile_id=$2 WHERE m.movie_id=w.id)";
const RUNTIME: &str = "(coalesce((SELECT (d.details->>'runtime')::float8 FROM title_details d WHERE d.provider='tmdb' AND d.entity='movie' AND d.provider_id=w.external_ids->'tmdb:movie'->>'id'),(SELECT min(CASE WHEN f.probe->'format'->>'duration' ~ '^[0-9]+([.][0-9]+)?$' THEN nullif((f.probe->'format'->>'duration')::float8,0) END)/60 FROM movie_items m JOIN media_files f ON f.item_id=m.item_id WHERE m.movie_id=w.id AND m.edition_id IS NOT NULL)))";
impl MovieSort {
    fn ordering(self, order: Option<SortOrder>) -> Ordering {
        let order = order.unwrap_or(match self {
            Self::Title | Self::Runtime => SortOrder::Asc,
            _ => SortOrder::Desc,
        });
        let value = match self {
            Self::Title => return Ordering::by_text(order, "w.sort_title"),
            Self::Added => format!("extract(epoch FROM {ADDED})::float8"),
            Self::Watched => format!("extract(epoch FROM {LAST_WATCHED})::float8"),
            Self::Year => "w.year::float8".into(),
            Self::Runtime => RUNTIME.into(),
            Self::RatingTmdb
            | Self::RatingImdb
            | Self::RatingRottenTomatoes
            | Self::RatingMetacritic
            | Self::RatingMedian
            | Self::RatingCritics
            | Self::RatingAudience => {
                let source = match self {
                    Self::RatingTmdb => "tmdb",
                    Self::RatingImdb => "imdb",
                    Self::RatingRottenTomatoes => "rotten_tomatoes",
                    Self::RatingMetacritic => "metacritic",
                    Self::RatingMedian => "median",
                    Self::RatingCritics => "critics",
                    Self::RatingAudience => "audience",
                    _ => unreachable!(),
                };
                crate::metadata::ratings::score_sql("movie", "w.external_ids", "w.id", source)
            }
        };
        Ordering::by_value(&value, order, "w.sort_title")
    }
}
#[derive(Deserialize, utoipa::IntoParams)]
#[serde(deny_unknown_fields)]
#[into_params(rename_all = "camelCase", parameter_in=Query)]
pub struct MovieQuery {
    #[serde(default)]
    #[param(max_length = 200)]
    pub query: String,
    pub library_id: Option<Uuid>,
    pub cursor: Option<Uuid>,
    pub limit: Option<u32>,
    #[param(inline)]
    pub sort: Option<MovieSort>,
    #[param(inline)]
    pub order: Option<SortOrder>,
    #[serde(default, deserialize_with = "catalog::filters::selection")]
    #[param(value_type = String)]
    #[param(max_length = 500)]
    pub genres: Vec<String>,
    #[serde(default, deserialize_with = "catalog::filters::selection")]
    #[param(value_type = String)]
    #[param(max_length = 500)]
    pub tags: Vec<String>,
    #[serde(default, deserialize_with = "catalog::filters::related::selection")]
    #[param(value_type = String)]
    #[param(max_length = 200)]
    pub related: Option<catalog::filters::related::RelatedFilter>,
    pub year_min: Option<i32>,
    pub year_max: Option<i32>,
    #[param(inline)]
    pub status: Option<catalog::filters::WatchStatus>,
    #[serde(default)]
    pub available: bool,
    pub resolution: Option<i16>,
    #[serde(default, deserialize_with = "catalog::filters::refinement")]
    #[param(value_type = String)]
    #[param(max_length = 200)]
    pub refine: Option<catalog::filters::Refinement>,
    pub category: Option<catalog::filters::category::TitleCategory>,
}
#[derive(Deserialize, utoipa::IntoParams)]
#[serde(deny_unknown_fields)]
#[into_params(rename_all = "camelCase", parameter_in=Query)]
pub struct FacetQuery {
    pub library_id: Option<Uuid>,
}
#[derive(Deserialize, utoipa::IntoParams)]
#[serde(deny_unknown_fields)]
#[into_params(rename_all = "camelCase", parameter_in=Query)]
pub struct VersionQuery {
    pub edition_id: Option<Uuid>,
    #[serde(default)]
    pub extras: bool,
    pub cursor: Option<Uuid>,
    pub limit: Option<u32>,
}
#[derive(Deserialize, utoipa::ToSchema, serde::Serialize)]
#[schema(rename_all = "camelCase")]
#[serde(deny_unknown_fields)]
pub struct EditionPreference {
    pub edition_id: Option<Uuid>,
}

pub(super) fn limit(value: Option<u32>) -> ApiResult<i64> {
    let limit = value.unwrap_or(50);
    if !(1..=200).contains(&limit) {
        return Err(ApiError(StatusCode::BAD_REQUEST, "invalid_catalog_query"));
    }
    Ok(limit.into())
}
pub(crate) const PRESENT: &str = "EXISTS(SELECT 1 FROM movie_items m WHERE m.movie_id=w.id)";
fn metadata() -> String {
    format!(
        "(coalesce({},'{{}}') || coalesce((SELECT i.metadata FROM movie_items m JOIN items i ON i.id=m.item_id WHERE m.movie_id=w.id ORDER BY i.updated_at DESC,i.id LIMIT 1),'{{}}'))",
        crate::metadata::details::genres_sql("movie", "w.external_ids")
    )
}
fn names() -> String {
    crate::metadata::details::names_sql("movie", "w.title", "w.external_ids")
}
pub(crate) const WATCHED: &str = "EXISTS(SELECT 1 FROM movie_items m JOIN progress p ON p.item_id=m.item_id AND p.profile_id=$2 WHERE m.movie_id=w.id AND m.edition_id IS NOT NULL AND p.watched)";
pub(crate) const STARTED: &str = "EXISTS(SELECT 1 FROM movie_items m JOIN progress p ON p.item_id=m.item_id AND p.profile_id=$2 WHERE m.movie_id=w.id AND m.edition_id IS NOT NULL AND (p.watched OR p.position>0))";
const AVAILABLE: &str = "(l.available AND EXISTS(SELECT 1 FROM movie_items m JOIN media_files f ON f.item_id=m.item_id WHERE m.movie_id=w.id AND m.edition_id IS NOT NULL AND f.available))";
pub(crate) fn anime() -> String {
    catalog::filters::category::anime("movie", "w.external_ids")
}
const RESOLUTION: &str = "($11::smallint IS NULL OR (l.available AND EXISTS(SELECT 1 FROM movie_items m JOIN media_files f ON f.item_id=m.item_id WHERE m.movie_id=w.id AND m.edition_id IS NOT NULL AND f.available AND f.video_resolution=$11)))";
pub(crate) fn movie_value() -> String {
    format!(
        "jsonb_build_object('id',w.id,'library_id',w.library_id,'title',w.title,'year',w.year,'external_ids',w.external_ids,'protected',l.protected,'edition_count',(SELECT count(*) FROM movie_editions e WHERE e.movie_id=w.id AND EXISTS(SELECT 1 FROM movie_items m WHERE m.edition_id=e.id)),'version_count',(SELECT count(*) FROM movie_items m JOIN media_files f ON f.item_id=m.item_id WHERE m.movie_id=w.id AND m.edition_id IS NOT NULL),'available_count',(SELECT count(*) FROM movie_items m JOIN media_files f ON f.item_id=m.item_id WHERE m.movie_id=w.id AND m.edition_id IS NOT NULL AND f.available AND l.available),'watched',EXISTS(SELECT 1 FROM movie_items m JOIN progress p ON p.item_id=m.item_id AND p.profile_id=$2 WHERE m.movie_id=w.id AND m.edition_id IS NOT NULL AND p.watched),'favorite',{FAVORITE},'watchlisted',EXISTS(SELECT 1 FROM watchlist x WHERE x.profile_id=$2 AND x.movie_id=w.id)) || jsonb_build_object('artwork',{artwork},'genres',(SELECT coalesce(jsonb_agg(genre),'[]') FROM {genres} AS g(genre)),'ratings',{ratings})",
        artwork = crate::artwork::reference::sql(crate::artwork::models::ArtworkKind::Movie),
        genres = catalog::filters::genre_values(&metadata()),
        ratings = crate::metadata::ratings::ratings_sql("movie", "w.external_ids", "w.id")
    )
}
pub(crate) async fn authorize(state: &AppState, identity: &Identity, id: Uuid) -> ApiResult<Value> {
    let sql = format!(
        "SELECT {} FROM movie_works w JOIN libraries l ON l.id=w.library_id WHERE {} AND {} AND {PRESENT} AND w.id=$4",
        movie_value(),
        catalog::ACCESS,
        catalog::MOVIE_AGE_ALLOWED
    );
    sqlx::query_scalar(sqlx::AssertSqlSafe(sql))
        .bind(identity.age_limit)
        .bind(identity.profile_id)
        .bind(identity.unlocked)
        .bind(id)
        .fetch_optional(&state.db)
        .await?
        .ok_or(ApiError(StatusCode::NOT_FOUND, "unavailable"))
}

#[utoipa::path(
    get,
    path = "/movies",
    operation_id = "list_movies",
    tag = "movies",
    summary = "List movies",
    description = "Lists the library's movies with filters for genre, year, rating, watch state and more, sorted as asked. `query` matches every known title, tolerates typos and puts the best match first unless `sort` is set. For a free-text search across all media use `search_library`.",
    params(MovieQuery),
    responses((status = 200, description = "OK", body = MoviePage)),
    extensions(("x-pureportal" = json!({"mcp": "catalog", "area": "library", "synonyms": ["films", "cinema"]})))
)]
pub async fn list(
    State(state): State<AppState>,
    headers: HeaderMap,
    Query(input): Query<MovieQuery>,
) -> ApiResult<Json<MoviePage>> {
    let identity = auth::authenticate(&state, &headers).await?;
    let limit = limit(input.limit)?;
    catalog::filters::validate(&input.query, input.resolution)?;
    let year = |value: Option<i32>| value.is_none_or(|year| (1..=9999).contains(&year));
    if !year(input.year_min)
        || !year(input.year_max)
        || input
            .year_min
            .zip(input.year_max)
            .is_some_and(|(minimum, maximum)| minimum > maximum)
    {
        return Err(ApiError(StatusCode::BAD_REQUEST, "invalid_catalog_query"));
    }
    let filter = format!(
        "{} AND {} AND {PRESENT} AND ($4::uuid IS NULL OR w.library_id=$4) AND {} AND {} AND ($7::int IS NULL OR w.year>=$7) AND ($8::int IS NULL OR w.year<=$8) AND {} AND (NOT $10 OR {AVAILABLE}) AND {RESOLUTION} AND {} AND {} AND {}",
        catalog::ACCESS,
        catalog::MOVIE_AGE_ALLOWED,
        catalog::filters::title_condition(
            &names(),
            &crate::metadata::details::keywords_sql("movie", "w.external_ids"),
            "$5",
            "$12"
        ),
        catalog::filters::genre_condition(&metadata(), "$6", "$14::jsonb"),
        catalog::filters::status_condition("$9", STARTED, WATCHED),
        catalog::filters::related::condition("movie", "w.external_ids", "$13"),
        catalog::filters::refinement_condition(
            "$14::jsonb",
            catalog::filters::RefinementColumns {
                metadata: &metadata(),
                rating: &crate::metadata::ratings::filter_sql(
                    "movie",
                    "w.external_ids",
                    "w.id",
                    "$14::jsonb"
                ),
                runtime: RUNTIME,
                added: ADDED,
                favorite: FAVORITE,
            },
        ),
        catalog::filters::category::condition(&anime(), "$15"),
    );
    let ordering = match input.sort {
        None if !input.query.is_empty() => Ordering::by_match(&names(), "$5", "w.sort_title"),
        sort => sort.unwrap_or_default().ordering(input.order),
    };
    let (number, text) = (&ordering.number, ordering.text);
    let status = input.status.map(|status| status.value());
    let category = input.category.map(|category| category.value());
    let anchor: Option<(f64, String, Uuid)> = if let Some(cursor) = input.cursor {
        let sql = format!(
            "SELECT {number},{text},w.id FROM movie_works w JOIN libraries l ON l.id=w.library_id WHERE {filter} AND w.id=$16"
        );
        Some(
            sqlx::query_as(sqlx::AssertSqlSafe(sql))
                .bind(identity.age_limit)
                .bind(identity.profile_id)
                .bind(identity.unlocked)
                .bind(input.library_id)
                .bind(&input.query)
                .bind(&input.genres)
                .bind(input.year_min)
                .bind(input.year_max)
                .bind(status)
                .bind(input.available)
                .bind(input.resolution)
                .bind(&input.tags)
                .bind(input.related.as_ref().map(sqlx::types::Json))
                .bind(input.refine.as_ref().map(sqlx::types::Json))
                .bind(category)
                .bind(cursor)
                .fetch_optional(&state.db)
                .await?
                .ok_or(ApiError(StatusCode::NOT_FOUND, "invalid_cursor"))?,
        )
    } else {
        None
    };
    let sql = format!(
        "SELECT {} FROM movie_works w JOIN libraries l ON l.id=w.library_id WHERE {filter} AND ($18::uuid IS NULL OR {}) ORDER BY {} LIMIT $19",
        movie_value(),
        ordering.after("w.id", "$16", "$17", "$18"),
        ordering.order_by("w.id")
    );
    let mut rows: Vec<Value> = sqlx::query_scalar(sqlx::AssertSqlSafe(sql))
        .bind(identity.age_limit)
        .bind(identity.profile_id)
        .bind(identity.unlocked)
        .bind(input.library_id)
        .bind(&input.query)
        .bind(&input.genres)
        .bind(input.year_min)
        .bind(input.year_max)
        .bind(status)
        .bind(input.available)
        .bind(input.resolution)
        .bind(&input.tags)
        .bind(input.related.as_ref().map(sqlx::types::Json))
        .bind(input.refine.as_ref().map(sqlx::types::Json))
        .bind(category)
        .bind(anchor.as_ref().map(|row| row.0))
        .bind(anchor.as_ref().map(|row| &row.1))
        .bind(anchor.as_ref().map(|row| row.2))
        .bind(limit + 1)
        .fetch_all(&state.db)
        .await?;
    let more = rows.len() as i64 > limit;
    rows.truncate(limit as usize);
    crate::api::response(
        json!({"items":rows,"next_cursor":more.then(||&rows.last().unwrap()["id"])}),
    )
}

#[utoipa::path(
    get,
    path = "/movies/facets",
    operation_id = "get_movie_facets",
    tag = "movies",
    summary = "Get movie filter values",
    description = "Returns the genres, years, ratings and other values the movie filters of `list_movies` can take, with counts.",
    params(FacetQuery),
    responses((status = 200, description = "OK", body = MovieFacets)),
    extensions(("x-pureportal" = json!({"mcp": "catalog", "area": "library"})))
)]
pub async fn facets(
    State(state): State<AppState>,
    headers: HeaderMap,
    Query(input): Query<FacetQuery>,
) -> ApiResult<Json<MovieFacets>> {
    let identity = auth::authenticate(&state, &headers).await?;
    let scope = format!(
        "{} AND {} AND {PRESENT} AND ($4::uuid IS NULL OR w.library_id=$4)",
        catalog::ACCESS,
        catalog::MOVIE_AGE_ALLOWED
    );
    let tags: Vec<String> = sqlx::query_scalar(sqlx::AssertSqlSafe(format!(
        "SELECT DISTINCT tag FROM movie_works w JOIN libraries l ON l.id=w.library_id CROSS JOIN LATERAL jsonb_array_elements_text(coalesce({},'[]')) AS t(tag) WHERE {scope} ORDER BY tag LIMIT 2000",
        crate::metadata::details::keywords_sql("movie", "w.external_ids")
    )))
    .bind(identity.age_limit).bind(identity.profile_id).bind(identity.unlocked).bind(input.library_id)
    .fetch_all(&state.db).await?;
    let genres: Vec<String> = sqlx::query_scalar(sqlx::AssertSqlSafe(format!(
        "SELECT DISTINCT genre FROM movie_works w JOIN libraries l ON l.id=w.library_id CROSS JOIN LATERAL {} AS g(genre) WHERE {scope} AND length(genre) BETWEEN 1 AND 200 ORDER BY genre LIMIT 500",
        catalog::filters::genre_values(&metadata())
    )))
    .bind(identity.age_limit)
    .bind(identity.profile_id)
    .bind(identity.unlocked)
    .bind(input.library_id)
    .fetch_all(&state.db)
    .await?;
    let categories: Vec<String> = sqlx::query_scalar(sqlx::AssertSqlSafe(format!(
        "SELECT DISTINCT {} FROM movie_works w JOIN libraries l ON l.id=w.library_id WHERE {scope}",
        catalog::filters::category::facet(&anime())
    )))
    .bind(identity.age_limit)
    .bind(identity.profile_id)
    .bind(identity.unlocked)
    .bind(input.library_id)
    .fetch_all(&state.db)
    .await?;
    let years: Vec<i32> = sqlx::query_scalar(sqlx::AssertSqlSafe(format!(
        "SELECT DISTINCT w.year FROM movie_works w JOIN libraries l ON l.id=w.library_id WHERE {scope} AND w.year IS NOT NULL ORDER BY w.year"
    )))
    .bind(identity.age_limit)
    .bind(identity.profile_id)
    .bind(identity.unlocked)
    .bind(input.library_id)
    .fetch_all(&state.db)
    .await?;
    let unavailable: bool = sqlx::query_scalar(sqlx::AssertSqlSafe(format!(
        "SELECT EXISTS(SELECT 1 FROM movie_works w JOIN libraries l ON l.id=w.library_id WHERE {scope} AND NOT {AVAILABLE})"
    )))
    .bind(identity.age_limit)
    .bind(identity.profile_id)
    .bind(identity.unlocked)
    .bind(input.library_id)
    .fetch_one(&state.db)
    .await?;
    let resolutions: Vec<i16> = sqlx::query_scalar(sqlx::AssertSqlSafe(format!(
        "SELECT DISTINCT f.video_resolution FROM movie_works w JOIN libraries l ON l.id=w.library_id JOIN movie_items m ON m.movie_id=w.id JOIN media_files f ON f.item_id=m.item_id WHERE {scope} AND l.available AND m.edition_id IS NOT NULL AND f.available AND f.video_resolution IS NOT NULL ORDER BY f.video_resolution DESC"
    )))
    .bind(identity.age_limit)
    .bind(identity.profile_id)
    .bind(identity.unlocked)
    .bind(input.library_id)
    .fetch_all(&state.db)
    .await?;
    Ok(Json(MovieFacets {
        tags,
        genres,
        categories: catalog::filters::category::present(&categories),
        years,
        unavailable,
        resolutions,
    }))
}

pub(super) async fn selected_edition(
    state: &AppState,
    identity: &Identity,
    movie: Uuid,
) -> ApiResult<Option<Uuid>> {
    Ok(sqlx::query_scalar("SELECT e.id FROM movie_editions e WHERE e.movie_id=$1 AND EXISTS(SELECT 1 FROM movie_items m WHERE m.edition_id=e.id) ORDER BY EXISTS(SELECT 1 FROM movie_preferences v WHERE v.profile_id=$2 AND v.movie_id=$1 AND v.edition_id=e.id) DESC,(SELECT max(p.updated_at) FROM movie_items m JOIN progress p ON p.item_id=m.item_id AND p.profile_id=$2 WHERE m.edition_id=e.id) DESC NULLS LAST,(e.name IS NULL) DESC,e.name,e.id LIMIT 1").bind(movie).bind(identity.profile_id).fetch_optional(&state.db).await?)
}

#[utoipa::path(
    get,
    path = "/movies/{id}",
    operation_id = "get_movie",
    tag = "movies",
    summary = "Get a movie",
    description = "Returns a movie with its metadata, cast, editions, files and the caller's progress.",
    params(("id"=Uuid,Path)),
    responses((status = 200, description = "OK", body = MovieDetail)),
    extensions(("x-pureportal" = json!({"mcp": "catalog", "area": "library", "synonyms": ["film"]})))
)]
pub async fn detail(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(id): Path<Uuid>,
) -> ApiResult<Json<MovieDetail>> {
    let identity = auth::authenticate(&state, &headers).await?;
    let movie = authorize(&state, &identity, id).await?;
    let editions:Vec<Value>=sqlx::query_scalar("SELECT jsonb_build_object('id',e.id,'name',e.name,'version_count',(SELECT count(*) FROM movie_items m JOIN media_files f ON f.item_id=m.item_id WHERE m.edition_id=e.id),'available_count',(SELECT count(*) FROM movie_items m JOIN media_files f ON f.item_id=m.item_id WHERE m.edition_id=e.id AND f.available AND $3),'resolutions',(SELECT coalesce(jsonb_agg(DISTINCT f.video_resolution ORDER BY f.video_resolution DESC),'[]') FROM movie_items m JOIN media_files f ON f.item_id=m.item_id WHERE m.edition_id=e.id AND f.available AND $3 AND f.video_resolution IS NOT NULL),'watched',EXISTS(SELECT 1 FROM movie_items m JOIN progress p ON p.item_id=m.item_id AND p.profile_id=$2 WHERE m.edition_id=e.id AND p.watched),'resume',(SELECT jsonb_build_object('item_id',p.item_id,'position',CASE WHEN p.watched THEN 0 ELSE p.position END,'duration',p.duration,'updated_at',p.updated_at) FROM movie_items m JOIN progress p ON p.item_id=m.item_id AND p.profile_id=$2 WHERE m.edition_id=e.id ORDER BY p.updated_at DESC,p.item_id LIMIT 1)) FROM movie_editions e WHERE e.movie_id=$1 AND EXISTS(SELECT 1 FROM movie_items m WHERE m.edition_id=e.id) ORDER BY (e.name IS NULL) DESC,e.name,e.id LIMIT 200").bind(id).bind(identity.profile_id).bind(movie["available_count"].as_i64().unwrap()>0).fetch_all(&state.db).await?;
    let extras:i64=sqlx::query_scalar("SELECT count(*) FROM movie_items m JOIN media_files f ON f.item_id=m.item_id WHERE m.movie_id=$1 AND m.extra_type IS NOT NULL").bind(id).fetch_one(&state.db).await?;
    let selected = selected_edition(&state, &identity, id).await?;
    let metadata: Value = sqlx::query_scalar("SELECT i.metadata FROM movie_items m JOIN items i ON i.id=m.item_id WHERE m.movie_id=$1 ORDER BY i.updated_at DESC,i.id LIMIT 1")
        .bind(id).fetch_one(&state.db).await?;
    let details = crate::metadata::details::load(&state, "movie", &movie).await?;
    crate::api::response(
        json!({"movie":movie,"metadata":metadata,"details":details,"editions":editions,"selected_edition_id":selected,"extra_count":extras}),
    )
}

#[derive(sqlx::FromRow)]
pub(super) struct FileRow {
    pub file_id: Uuid,
    pub fingerprint: String,
    pub edition_id: Option<Uuid>,
    pub extra_type: Option<String>,
    pub item: Value,
    pub available: bool,
    pub path: String,
    pub probe: Value,
    pub resolution: Option<i16>,
    pub size: i64,
}
pub(super) fn file_columns() -> String {
    format!(
        "f.id AS file_id,f.fingerprint,m.edition_id,m.extra_type,{} AS item,(f.available AND l.available) AS available,f.path,f.probe,f.video_resolution AS resolution,f.size",
        catalog::ITEM_VALUE
    )
}
pub(super) const FILE_JOINS: &str = "movie_items m JOIN items i ON i.id=m.item_id JOIN libraries l ON l.id=m.library_id JOIN media_files f ON f.item_id=i.id LEFT JOIN progress p ON p.item_id=i.id AND p.profile_id=$2";
pub(super) fn version(row: FileRow) -> ApiResult<MovieVersion> {
    let (chapters, chapter_error) = match chapters::inspect(&row.probe) {
        Ok(chapters) => (chapters, None),
        Err(_) => (Vec::new(), Some("chapter_metadata_invalid".into())),
    };
    let video = row.probe["streams"]
        .as_array()
        .into_iter()
        .flatten()
        .find(|stream| {
            stream["codec_type"] == "video" && stream["disposition"]["attached_pic"] != 1
        });
    let dimension = |name: &str| {
        video
            .and_then(|stream| stream[name].as_u64())
            .and_then(|value| u32::try_from(value).ok())
    };
    Ok(MovieVersion {
        file_id: row.file_id,
        fingerprint: row.fingerprint,
        edition_id: row.edition_id,
        extra_type: row
            .extra_type
            .map(|kind| serde_json::from_value(json!(kind)))
            .transpose()
            .map_err(|_| ApiError(StatusCode::INTERNAL_SERVER_ERROR, "invalid_movie_data"))?,
        item: serde_json::from_value(row.item)
            .map_err(|_| ApiError(StatusCode::INTERNAL_SERVER_ERROR, "invalid_movie_data"))?,
        available: row.available,
        filename: FilePath::new(&row.path)
            .file_name()
            .and_then(|name| name.to_str())
            .ok_or(ApiError(
                StatusCode::INTERNAL_SERVER_ERROR,
                "invalid_movie_data",
            ))?
            .into(),
        container: row.probe["format"]["format_name"]
            .as_str()
            .unwrap_or("")
            .into(),
        video_codec: video
            .and_then(|stream| stream["codec_name"].as_str())
            .map(str::to_owned),
        width: dimension("width"),
        height: dimension("height"),
        resolution: row.resolution,
        size: row.size,
        bitrate: row.probe["format"]["bit_rate"]
            .as_str()
            .and_then(|rate| rate.parse().ok())
            .unwrap_or(0),
        tracks: crate::playback::tracks::inspect(&row.probe),
        duration: row.probe["format"]["duration"]
            .as_str()
            .and_then(|value| value.parse::<f64>().ok())
            .filter(|value| value.is_finite() && *value > 0.)
            .unwrap_or(0.),
        chapters,
        chapter_error,
    })
}

#[utoipa::path(
    get,
    path = "/movies/{id}/versions",
    operation_id = "list_movie_versions",
    tag = "movies",
    summary = "List a movie's versions",
    description = "Lists the files and editions of a movie, such as 4K and HD copies or a director's cut.",
    params(("id"=Uuid,Path),VersionQuery),
    responses((status = 200, description = "OK", body = MovieVersionPage)),
    extensions(("x-pureportal" = json!({"mcp": "catalog", "area": "library"})))
)]
pub async fn versions(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(id): Path<Uuid>,
    Query(input): Query<VersionQuery>,
) -> ApiResult<Json<MovieVersionPage>> {
    let identity = auth::authenticate(&state, &headers).await?;
    authorize(&state, &identity, id).await?;
    let limit = limit(input.limit)?;
    if input.extras && input.edition_id.is_some() {
        return Err(ApiError(StatusCode::BAD_REQUEST, "invalid_catalog_query"));
    }
    let filter = format!(
        "{} AND {} AND m.movie_id=$4 AND (m.extra_type IS NOT NULL)=$5 AND ($6::uuid IS NULL OR m.edition_id=$6)",
        catalog::ACCESS,
        catalog::AGE_ALLOWED
    );
    if let Some(cursor) = input.cursor {
        let sql = format!("SELECT EXISTS(SELECT 1 FROM {FILE_JOINS} WHERE {filter} AND f.id=$7)");
        if !sqlx::query_scalar::<_, bool>(sqlx::AssertSqlSafe(sql))
            .bind(identity.age_limit)
            .bind(identity.profile_id)
            .bind(identity.unlocked)
            .bind(id)
            .bind(input.extras)
            .bind(input.edition_id)
            .bind(cursor)
            .fetch_one(&state.db)
            .await?
        {
            return Err(ApiError(StatusCode::NOT_FOUND, "invalid_cursor"));
        }
    }
    let sql = format!(
        "SELECT {} FROM {FILE_JOINS} WHERE {filter} AND ($7::uuid IS NULL OR f.id>$7) ORDER BY f.id LIMIT $8",
        file_columns()
    );
    let mut rows: Vec<FileRow> = sqlx::query_as(sqlx::AssertSqlSafe(sql))
        .bind(identity.age_limit)
        .bind(identity.profile_id)
        .bind(identity.unlocked)
        .bind(id)
        .bind(input.extras)
        .bind(input.edition_id)
        .bind(input.cursor)
        .bind(limit + 1)
        .fetch_all(&state.db)
        .await?;
    let more = rows.len() as i64 > limit;
    rows.truncate(limit as usize);
    let cursor = more.then(|| rows.last().unwrap().file_id);
    Ok(Json(MovieVersionPage {
        items: rows.into_iter().map(version).collect::<ApiResult<_>>()?,
        next_cursor: cursor,
    }))
}

#[utoipa::path(
    put,
    path = "/movies/{id}/edition",
    operation_id = "select_movie_edition",
    tag = "movies",
    summary = "Choose a movie edition",
    description = "Sets which edition of a movie the caller plays by default.",
    params(("id"=Uuid,Path)),
    request_body=EditionPreference,
    responses((status = 200, description = "OK", body = EditionPreference)),
    extensions(("x-pureportal" = json!({"mcp": "catalog", "area": "library"})))
)]
pub async fn select_edition(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(id): Path<Uuid>,
    Json(input): Json<EditionPreference>,
) -> ApiResult<Json<EditionPreference>> {
    let identity = auth::authenticate(&state, &headers).await?;
    let mut tx = state.db.begin().await?;
    let identity =
        auth::session_identity(&mut tx, identity.session_id, identity.profile_id).await?;
    let sql = format!(
        "SELECT l.id FROM movie_works w JOIN libraries l ON l.id=w.library_id WHERE {} AND w.id=$4 FOR SHARE OF l",
        catalog::ACCESS
    );
    let library: Uuid = sqlx::query_scalar(sqlx::AssertSqlSafe(sql))
        .bind(identity.age_limit)
        .bind(identity.profile_id)
        .bind(identity.unlocked)
        .bind(id)
        .fetch_optional(&mut *tx)
        .await?
        .ok_or(ApiError(StatusCode::NOT_FOUND, "unavailable"))?;
    if let Some(edition) = input.edition_id {
        let exists:Option<Uuid>=sqlx::query_scalar("SELECT id FROM movie_editions WHERE id=$1 AND movie_id=$2 AND library_id=$3 FOR KEY SHARE").bind(edition).bind(id).bind(library).fetch_optional(&mut *tx).await?;
        if exists.is_none() {
            return Err(ApiError(StatusCode::NOT_FOUND, "unavailable"));
        }
        sqlx::query("INSERT INTO movie_preferences(profile_id,movie_id,library_id,edition_id) VALUES($1,$2,$3,$4) ON CONFLICT(profile_id,movie_id) DO UPDATE SET edition_id=$4").bind(identity.profile_id).bind(id).bind(library).bind(edition).execute(&mut *tx).await?;
    } else {
        sqlx::query("DELETE FROM movie_preferences WHERE profile_id=$1 AND movie_id=$2")
            .bind(identity.profile_id)
            .bind(id)
            .execute(&mut *tx)
            .await?;
    }
    tx.commit().await?;
    Ok(Json(input))
}
