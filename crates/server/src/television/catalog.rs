use super::models::*;
use crate::catalog::ITEM_VALUE;
use crate::catalog::ordering::{Ordering, SortOrder};
use crate::{
    AppState,
    auth::{self, Identity},
    catalog::{
        self,
        title_state::{self, TitleStateInput},
    },
    error::{ApiError, ApiResult},
};
use axum::{
    Json,
    extract::{Path, Query, State},
    http::{HeaderMap, StatusCode},
};
use serde::Deserialize;
use serde_json::{Value, json};
use uuid::Uuid;

pub(crate) fn anime() -> String {
    format!(
        "(s.kind='anime' OR {})",
        catalog::filters::category::anime("tv", "s.external_ids")
    )
}

#[derive(Clone, Copy, Default, Deserialize, serde::Serialize, utoipa::ToSchema)]
#[serde(rename_all = "snake_case")]
pub enum SeriesSort {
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
#[derive(Deserialize, utoipa::IntoParams)]
#[into_params(rename_all = "camelCase", parameter_in=Query)]
pub struct SeriesQuery {
    #[serde(default)]
    #[param(max_length = 200)]
    pub query: String,
    pub library_id: Option<Uuid>,
    pub cursor: Option<Uuid>,
    pub limit: Option<u32>,
    #[param(inline)]
    pub sort: Option<SeriesSort>,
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
    pub category: Option<catalog::filters::category::TitleCategory>,
    #[param(inline)]
    pub status: Option<catalog::filters::WatchStatus>,
    #[serde(default)]
    pub available: bool,
    pub resolution: Option<i16>,
    #[serde(default, deserialize_with = "catalog::filters::refinement")]
    #[param(value_type = String)]
    #[param(max_length = 200)]
    pub refine: Option<catalog::filters::Refinement>,
}
#[derive(Deserialize, utoipa::IntoParams)]
#[serde(deny_unknown_fields)]
#[into_params(rename_all = "camelCase", parameter_in=Query)]
pub struct SeriesFacetQuery {
    pub library_id: Option<Uuid>,
}
#[derive(Clone, Copy, Default, Deserialize, serde::Serialize, utoipa::ToSchema)]
#[serde(rename_all = "snake_case")]
pub enum EpisodeOrder {
    #[default]
    Aired,
    Absolute,
}
impl EpisodeOrder {
    pub(super) fn value(self) -> &'static str {
        match self {
            Self::Aired => "aired",
            Self::Absolute => "absolute",
        }
    }
}
#[derive(Deserialize, utoipa::IntoParams)]
#[into_params(rename_all = "camelCase", parameter_in=Query)]
pub struct EpisodeQuery {
    pub season: Option<u32>,
    pub order: Option<EpisodeOrder>,
    pub order_id: Option<Uuid>,
    pub order_revision: Option<i64>,
    pub cursor: Option<Uuid>,
    pub limit: Option<u32>,
}
#[derive(Deserialize, utoipa::IntoParams)]
#[serde(deny_unknown_fields)]
#[into_params(rename_all = "camelCase", parameter_in=Query)]
pub struct NextQuery {
    pub order: Option<EpisodeOrder>,
    pub order_id: Option<Uuid>,
    pub order_revision: Option<i64>,
}

pub(crate) const PRESENT: &str = "(EXISTS(SELECT 1 FROM tv_episode_items m WHERE m.episode_id=e.id) OR EXISTS(SELECT 1 FROM tv_episode_expectations x WHERE x.episode_id=e.id) OR EXISTS(SELECT 1 FROM tv_order_members m WHERE m.episode_id=e.id))";
pub(crate) const WATCHED: &str = "EXISTS(SELECT 1 FROM tv_episode_items m JOIN progress p ON p.item_id=m.item_id AND p.profile_id=$2 WHERE m.episode_id=e.id AND p.watched)";
const HAS_ITEMS: &str = "EXISTS(SELECT 1 FROM tv_episode_items m WHERE m.episode_id=e.id)";
const AVAILABLE: &str = "l.available AND EXISTS(SELECT 1 FROM tv_episode_items m JOIN media_files f ON f.item_id=m.item_id WHERE m.episode_id=e.id AND f.available)";

const RESOLUTION: &str = "($10::smallint IS NULL OR (l.available AND EXISTS(SELECT 1 FROM tv_episodes e JOIN tv_episode_items m ON m.episode_id=e.id JOIN media_files f ON f.item_id=m.item_id WHERE e.series_id=s.id AND f.available AND f.video_resolution=$10)))";

const SERIES_ITEMS: &str = "(SELECT item_id FROM catalog_imports WHERE series_id=s.id UNION SELECT m.item_id FROM tv_episode_items m JOIN tv_episodes e ON e.id=m.episode_id WHERE e.series_id=s.id)";
pub(crate) const STARTED: &str = "EXISTS(SELECT 1 FROM tv_episodes e JOIN tv_episode_items m ON m.episode_id=e.id JOIN progress p ON p.item_id=m.item_id AND p.profile_id=$2 WHERE e.series_id=s.id AND (p.watched OR p.position>0))";
fn added() -> String {
    format!("(SELECT max(i.created_at) FROM items i WHERE i.id IN {SERIES_ITEMS})")
}
fn last_watched() -> String {
    format!(
        "(SELECT max(p.updated_at) FROM progress p WHERE p.profile_id=$2 AND p.item_id IN {SERIES_ITEMS} AND (p.watched OR p.position>0))"
    )
}
fn favorite() -> String {
    format!(
        "EXISTS(SELECT 1 FROM favorites f WHERE f.profile_id=$2 AND f.item_id IN {SERIES_ITEMS})"
    )
}
fn runtime() -> String {
    format!(
        "(coalesce((SELECT (d.details->>'runtime')::float8 FROM title_details d WHERE d.provider='tmdb' AND d.entity='tv' AND d.provider_id=s.external_ids->'tmdb:tv'->>'id'),(SELECT avg(CASE WHEN f.probe->'format'->>'duration' ~ '^[0-9]+([.][0-9]+)?$' THEN nullif((f.probe->'format'->>'duration')::float8,0) END)/60 FROM media_files f WHERE f.item_id IN {SERIES_ITEMS})))"
    )
}

fn series_metadata() -> String {
    format!(
        "(coalesce({},'{{}}') || coalesce((SELECT i.metadata FROM items i WHERE i.id IN {SERIES_ITEMS} ORDER BY i.updated_at DESC,i.id LIMIT 1),'{{}}'))",
        crate::metadata::details::genres_sql("tv", "s.external_ids")
    )
}
impl SeriesSort {
    fn ordering(self, order: Option<SortOrder>) -> Ordering {
        let order = order.unwrap_or(match self {
            Self::Title | Self::Runtime => SortOrder::Asc,
            _ => SortOrder::Desc,
        });
        let value = match self {
            Self::Title => return Ordering::by_text(order, "s.sort_title"),
            Self::Added => format!("extract(epoch FROM {})::float8", added()),
            Self::Watched => format!("extract(epoch FROM {})::float8", last_watched()),
            Self::Year => "(SELECT substring(d.details->>'release_date' FROM '^[0-9]{4}')::float8 FROM title_details d WHERE d.provider='tmdb' AND d.entity='tv' AND d.provider_id=s.external_ids->'tmdb:tv'->>'id')".into(),
            Self::Runtime => runtime(),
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
                crate::metadata::ratings::score_sql("tv", "s.external_ids", "s.id", source)
            }
        };
        Ordering::by_value(&value, order, "s.sort_title")
    }
}
fn names() -> String {
    crate::metadata::details::names_sql("tv", "s.title", "s.external_ids")
}
pub(crate) fn series_value() -> String {
    let artwork = crate::artwork::reference::sql(crate::artwork::models::ArtworkKind::Series);
    let genres = catalog::filters::genre_values(&series_metadata());
    let favorite = favorite();
    let ratings = crate::metadata::ratings::ratings_sql("tv", "s.external_ids", "s.id");
    format!(
        "jsonb_build_object('id',s.id,'library_id',s.library_id,'title',s.title,'kind',s.kind,'protected',l.protected,'external_ids',s.external_ids,'episode_count',(SELECT count(*) FROM tv_episodes e WHERE e.series_id=s.id AND {PRESENT}),'available_count',(SELECT count(*) FROM tv_episodes e WHERE e.series_id=s.id AND {PRESENT} AND {AVAILABLE}),'watched_count',(SELECT count(*) FROM tv_episodes e WHERE e.series_id=s.id AND {PRESENT} AND {WATCHED}),'favorite',{favorite},'watchlisted',EXISTS(SELECT 1 FROM watchlist x WHERE x.profile_id=$2 AND x.series_id=s.id),'followed',EXISTS(SELECT 1 FROM followed_series f WHERE f.profile_id=$2 AND f.tmdb_id=s.external_ids->'tmdb:tv'->>'id')) || jsonb_build_object('artwork',{artwork},'genres',(SELECT coalesce(jsonb_agg(genre),'[]') FROM {genres} AS g(genre)),'ratings',{ratings})"
    )
}
pub(crate) fn series_filter() -> String {
    format!(
        "{} AND {} AND (EXISTS(SELECT 1 FROM tv_episodes e WHERE e.series_id=s.id AND {PRESENT}) OR EXISTS(SELECT 1 FROM catalog_imports c WHERE c.series_id=s.id))",
        catalog::ACCESS,
        catalog::SERIES_AGE_ALLOWED
    )
}
fn limit(value: Option<u32>) -> ApiResult<i64> {
    let value = value.unwrap_or(50);
    if !(1..=200).contains(&value) {
        return Err(ApiError(StatusCode::BAD_REQUEST, "invalid_catalog_query"));
    }
    Ok(value.into())
}
pub(crate) async fn authorize(state: &AppState, identity: &Identity, id: Uuid) -> ApiResult<Value> {
    let sql = format!(
        "SELECT {} FROM tv_series s JOIN libraries l ON l.id=s.library_id WHERE {} AND s.id=$4",
        series_value(),
        series_filter()
    );
    Ok(sqlx::query_scalar(sqlx::AssertSqlSafe(sql))
        .bind(identity.age_limit)
        .bind(identity.profile_id)
        .bind(identity.unlocked)
        .bind(id)
        .fetch_one(&state.db)
        .await?)
}

pub(super) struct Selection {
    pub basis: EpisodeOrder,
    pub order_id: Option<Uuid>,
    pub revision: Option<i64>,
}
pub(super) async fn confirm_revision(state: &AppState, selected: &Selection) -> ApiResult<()> {
    if let Some(id) = selected.order_id {
        let current: Option<i64> = sqlx::query_scalar("SELECT revision FROM tv_orders WHERE id=$1")
            .bind(id)
            .fetch_optional(&state.db)
            .await?;
        if current != selected.revision {
            return Err(ApiError(StatusCode::CONFLICT, "episode_order_changed"));
        }
    }
    Ok(())
}
pub(super) async fn selection(
    state: &AppState,
    identity: &Identity,
    series: &Value,
    basis: Option<EpisodeOrder>,
    order_id: Option<Uuid>,
    revision: Option<i64>,
) -> ApiResult<Selection> {
    if basis.is_some() && order_id.is_some() {
        return Err(ApiError(StatusCode::BAD_REQUEST, "invalid_episode_order"));
    }
    let id = series["id"].as_str().unwrap().parse::<Uuid>().unwrap();
    let preference: Option<(Option<String>, Option<Uuid>)> =
        if basis.is_none() && order_id.is_none() {
            sqlx::query_as(
            "SELECT basis,order_id FROM tv_order_preferences WHERE profile_id=$1 AND series_id=$2",
        )
        .bind(identity.profile_id)
        .bind(id)
        .fetch_optional(&state.db)
        .await?
        } else {
            None
        };
    let order_id = order_id.or_else(|| preference.as_ref().and_then(|(_, id)| *id));
    let default_absolute = if basis.is_none() && preference.is_none() && order_id.is_none() {
        let sql = format!(
            "SELECT count(*) FILTER (WHERE e.number IS NOT NULL),count(*) FILTER (WHERE e.absolute_number IS NOT NULL) FROM tv_episodes e WHERE e.series_id=$1 AND {PRESENT}"
        );
        let (aired, absolute): (i64, i64) = sqlx::query_as(sqlx::AssertSqlSafe(sql))
            .bind(id)
            .fetch_one(&state.db)
            .await?;
        absolute > aired || (absolute > 0 && absolute == aired && series["kind"] == "anime")
    } else {
        false
    };
    let basis = basis.unwrap_or_else(|| {
        if preference
            .as_ref()
            .and_then(|(basis, _)| basis.as_deref())
            .is_some_and(|basis| basis == "absolute")
            || default_absolute
        {
            EpisodeOrder::Absolute
        } else {
            EpisodeOrder::Aired
        }
    });
    let current = if let Some(order) = order_id {
        let row = super::orders::authorize(state, identity, order).await?;
        if row.0 != id {
            return Err(ApiError(StatusCode::NOT_FOUND, "unavailable"));
        }
        Some(row.2)
    } else {
        None
    };
    if revision.is_some() && revision != current {
        return Err(ApiError(StatusCode::CONFLICT, "episode_order_changed"));
    }
    Ok(Selection {
        basis,
        order_id,
        revision: current,
    })
}

#[utoipa::path(
    get,
    path = "/series",
    operation_id = "list_series",
    tag = "series",
    summary = "List series",
    description = "Lists the library's TV series and anime with filters for genre, year, watch state and more. `query` matches every known title, tolerates typos and puts the best match first unless `sort` is set. For a free-text search across all media use `search_library`.",
    params(SeriesQuery),
    responses((status = 200, description = "OK", body = TelevisionSeriesPage)),
    extensions(("x-pureportal" = json!({"mcp": "catalog", "area": "library", "synonyms": ["shows", "tv", "anime"]})))
)]
pub async fn series(
    State(state): State<AppState>,
    headers: HeaderMap,
    Query(input): Query<SeriesQuery>,
) -> ApiResult<Json<TelevisionSeriesPage>> {
    let identity = auth::authenticate(&state, &headers).await?;
    let limit = limit(input.limit)?;
    catalog::filters::validate(&input.query, input.resolution)?;
    let finished = format!(
        "(EXISTS(SELECT 1 FROM tv_episodes e WHERE e.series_id=s.id AND {PRESENT}) AND NOT EXISTS(SELECT 1 FROM tv_episodes e WHERE e.series_id=s.id AND {PRESENT} AND NOT {WATCHED}))"
    );
    let filter = format!(
        "{} AND {} AND ($5::uuid IS NULL OR s.library_id=$5) AND {} AND {} AND {} AND (NOT $9 OR EXISTS(SELECT 1 FROM tv_episodes e WHERE e.series_id=s.id AND {PRESENT} AND {AVAILABLE})) AND {RESOLUTION} AND {} AND {}",
        series_filter(),
        catalog::filters::title_condition(
            &names(),
            &crate::metadata::details::keywords_sql("tv", "s.external_ids"),
            "$4",
            "$11"
        ),
        catalog::filters::genre_condition(&series_metadata(), "$6", "$13::jsonb"),
        catalog::filters::category::condition(&anime(), "$7"),
        catalog::filters::status_condition("$8", STARTED, &finished),
        catalog::filters::related::condition("tv", "s.external_ids", "$12"),
        catalog::filters::refinement_condition(
            "$13::jsonb",
            catalog::filters::RefinementColumns {
                metadata: &series_metadata(),
                rating: &crate::metadata::ratings::filter_sql(
                    "tv",
                    "s.external_ids",
                    "s.id",
                    "$13::jsonb"
                ),
                runtime: &runtime(),
                added: &added(),
                favorite: &favorite(),
            },
        ),
    );
    let ordering = match input.sort {
        None if !input.query.is_empty() => Ordering::by_match(&names(), "$4", "s.sort_title"),
        sort => sort.unwrap_or_default().ordering(input.order),
    };
    let (number, text) = (&ordering.number, ordering.text);
    let status = input.status.map(|status| status.value());
    let category = input.category.map(|category| category.value());
    let anchor = if let Some(cursor) = input.cursor {
        let sql = format!(
            "SELECT {number},{text},s.id FROM tv_series s JOIN libraries l ON l.id=s.library_id WHERE {filter} AND s.id=$14"
        );
        Some(
            sqlx::query_as::<_, (f64, String, Uuid)>(sqlx::AssertSqlSafe(sql))
                .bind(identity.age_limit)
                .bind(identity.profile_id)
                .bind(identity.unlocked)
                .bind(&input.query)
                .bind(input.library_id)
                .bind(&input.genres)
                .bind(category)
                .bind(status)
                .bind(input.available)
                .bind(input.resolution)
                .bind(&input.tags)
                .bind(input.related.as_ref().map(sqlx::types::Json))
                .bind(input.refine.as_ref().map(sqlx::types::Json))
                .bind(cursor)
                .fetch_optional(&state.db)
                .await?
                .ok_or(ApiError(StatusCode::NOT_FOUND, "invalid_cursor"))?,
        )
    } else {
        None
    };
    let sql = format!(
        "SELECT {} FROM tv_series s JOIN libraries l ON l.id=s.library_id WHERE {filter} AND ($16::uuid IS NULL OR {}) ORDER BY {} LIMIT $17",
        series_value(),
        ordering.after("s.id", "$14", "$15", "$16"),
        ordering.order_by("s.id")
    );
    let mut rows: Vec<Value> = sqlx::query_scalar(sqlx::AssertSqlSafe(sql))
        .bind(identity.age_limit)
        .bind(identity.profile_id)
        .bind(identity.unlocked)
        .bind(&input.query)
        .bind(input.library_id)
        .bind(&input.genres)
        .bind(category)
        .bind(status)
        .bind(input.available)
        .bind(input.resolution)
        .bind(&input.tags)
        .bind(input.related.as_ref().map(sqlx::types::Json))
        .bind(input.refine.as_ref().map(sqlx::types::Json))
        .bind(anchor.as_ref().map(|a| a.0))
        .bind(anchor.as_ref().map(|a| &a.1))
        .bind(anchor.as_ref().map(|a| a.2))
        .bind(limit + 1)
        .fetch_all(&state.db)
        .await?;
    let more = rows.len() as i64 > limit;
    rows.truncate(limit as usize);
    crate::api::response(
        json!({"next_cursor":more.then(|| &rows.last().unwrap()["id"]),"items":rows}),
    )
}

#[utoipa::path(
    get,
    path = "/series/facets",
    operation_id = "get_series_facets",
    tag = "series",
    summary = "Get series filter values",
    description = "Returns the genres, years and other values the filters of `list_series` can take, with counts.",
    params(SeriesFacetQuery),
    responses((status = 200, description = "OK", body = TelevisionFacets)),
    extensions(("x-pureportal" = json!({"mcp": "catalog", "area": "library"})))
)]
pub async fn facets(
    State(state): State<AppState>,
    headers: HeaderMap,
    Query(input): Query<SeriesFacetQuery>,
) -> ApiResult<Json<TelevisionFacets>> {
    let identity = auth::authenticate(&state, &headers).await?;
    let scope = format!(
        "{} AND ($4::uuid IS NULL OR s.library_id=$4)",
        series_filter()
    );
    let tags: Vec<String> = sqlx::query_scalar(sqlx::AssertSqlSafe(format!(
        "SELECT DISTINCT tag FROM tv_series s JOIN libraries l ON l.id=s.library_id CROSS JOIN LATERAL jsonb_array_elements_text(coalesce({},'[]')) AS t(tag) WHERE {scope} ORDER BY tag LIMIT 2000",
        crate::metadata::details::keywords_sql("tv", "s.external_ids")
    )))
    .bind(identity.age_limit).bind(identity.profile_id).bind(identity.unlocked).bind(input.library_id)
    .fetch_all(&state.db).await?;
    let genres: Vec<String> = sqlx::query_scalar(sqlx::AssertSqlSafe(format!(
        "SELECT DISTINCT genre FROM tv_series s JOIN libraries l ON l.id=s.library_id CROSS JOIN LATERAL {} AS g(genre) WHERE {scope} AND length(genre) BETWEEN 1 AND 200 ORDER BY genre LIMIT 500",
        catalog::filters::genre_values(&series_metadata())
    )))
    .bind(identity.age_limit)
    .bind(identity.profile_id)
    .bind(identity.unlocked)
    .bind(input.library_id)
    .fetch_all(&state.db)
    .await?;
    let categories: Vec<String> = sqlx::query_scalar(sqlx::AssertSqlSafe(format!(
        "SELECT DISTINCT {} FROM tv_series s JOIN libraries l ON l.id=s.library_id WHERE {scope}",
        catalog::filters::category::facet(&anime())
    )))
    .bind(identity.age_limit)
    .bind(identity.profile_id)
    .bind(identity.unlocked)
    .bind(input.library_id)
    .fetch_all(&state.db)
    .await?;
    let unavailable: bool = sqlx::query_scalar(sqlx::AssertSqlSafe(format!(
        "SELECT EXISTS(SELECT 1 FROM tv_series s JOIN libraries l ON l.id=s.library_id WHERE {scope} AND NOT EXISTS(SELECT 1 FROM tv_episodes e WHERE e.series_id=s.id AND {PRESENT} AND {AVAILABLE}))"
    )))
    .bind(identity.age_limit)
    .bind(identity.profile_id)
    .bind(identity.unlocked)
    .bind(input.library_id)
    .fetch_one(&state.db)
    .await?;
    let resolutions: Vec<i16> = sqlx::query_scalar(sqlx::AssertSqlSafe(format!(
        "SELECT DISTINCT f.video_resolution FROM tv_series s JOIN libraries l ON l.id=s.library_id JOIN tv_episodes e ON e.series_id=s.id JOIN tv_episode_items m ON m.episode_id=e.id JOIN media_files f ON f.item_id=m.item_id WHERE {scope} AND l.available AND f.available AND f.video_resolution IS NOT NULL ORDER BY f.video_resolution DESC"
    )))
    .bind(identity.age_limit)
    .bind(identity.profile_id)
    .bind(identity.unlocked)
    .bind(input.library_id)
    .fetch_all(&state.db)
    .await?;
    Ok(Json(TelevisionFacets {
        tags,
        genres,
        categories: catalog::filters::category::present(&categories),
        unavailable,
        resolutions,
    }))
}

#[utoipa::path(
    get,
    path = "/series/{id}",
    operation_id = "get_series",
    tag = "series",
    summary = "Get a series",
    description = "Returns a series with its seasons, metadata and the caller's progress.",
    params(("id"=Uuid,Path)),
    responses((status = 200, description = "OK", body = TelevisionSeriesDetail)),
    extensions(("x-pureportal" = json!({"mcp": "catalog", "area": "library", "synonyms": ["show", "seasons"]})))
)]
pub async fn detail(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(id): Path<Uuid>,
) -> ApiResult<Json<TelevisionSeriesDetail>> {
    let identity = auth::authenticate(&state, &headers).await?;
    let series = authorize(&state, &identity, id).await?;
    let selected = selection(&state, &identity, &series, None, None, None).await?;
    let watched = format!("coalesce(bool_and({WATCHED}) FILTER (WHERE {HAS_ITEMS}),false)");
    let sql = if selected.order_id.is_some() {
        format!(
            "SELECT jsonb_build_object('id',(SELECT x.id FROM tv_order_entries x WHERE x.order_id=$1 AND x.season=n.season ORDER BY x.position LIMIT 1),'number',n.season,'episode_count',count(DISTINCT n.id),'watched',{watched}) FROM tv_order_entries n LEFT JOIN tv_order_members o ON o.entry_id=n.id LEFT JOIN tv_episodes e ON e.id=o.episode_id WHERE n.order_id=$1 AND n.season IS NOT NULL GROUP BY n.season ORDER BY n.season"
        )
    } else {
        format!(
            "SELECT jsonb_build_object('id',n.id,'number',n.number,'episode_count',count(e.id),'watched',{watched}) FROM tv_seasons n JOIN tv_episodes e ON e.season_id=n.id WHERE n.series_id=$1 AND {PRESENT} GROUP BY n.id ORDER BY n.number"
        )
    };
    let seasons: Vec<Value> = sqlx::query_scalar(sqlx::AssertSqlSafe(sql))
        .bind(selected.order_id.unwrap_or(id))
        .bind(identity.profile_id)
        .fetch_all(&state.db)
        .await?;
    let metadata: Option<Value> = sqlx::query_scalar("SELECT i.metadata FROM items i WHERE i.id IN (SELECT item_id FROM catalog_imports WHERE series_id=$1 UNION SELECT m.item_id FROM tv_episode_items m JOIN tv_episodes e ON e.id=m.episode_id WHERE e.series_id=$1) ORDER BY i.updated_at DESC,i.id LIMIT 1")
        .bind(id).fetch_optional(&state.db).await?;
    let details = crate::metadata::details::load(&state, "tv", &series).await?;
    crate::api::response(
        json!({"series":series,"metadata":metadata.unwrap_or(json!({})),"details":details,"seasons":seasons,"selected_order":{"basis":selected.order_id.is_none().then_some(selected.basis),"order_id":selected.order_id}}),
    )
}

pub(super) fn ordered() -> String {
    let versions = format!(
        "COALESCE((SELECT jsonb_agg(v.value ORDER BY v.resume_at DESC NULLS LAST,v.title,v.id) FROM (SELECT {ITEM_VALUE} || jsonb_build_object('resolution',(SELECT max(f.video_resolution) FROM media_files f WHERE f.item_id=i.id AND f.available)) AS value,i.title,i.id,CASE WHEN p.position>0 AND NOT p.watched THEN p.updated_at END AS resume_at FROM tv_episode_items m JOIN items i ON i.id=m.item_id LEFT JOIN progress p ON p.item_id=i.id AND p.profile_id=$2 WHERE m.episode_id=e.id AND l.available AND EXISTS(SELECT 1 FROM media_files f WHERE f.item_id=i.id AND f.available) ORDER BY resume_at DESC NULLS LAST,i.title,i.id LIMIT 32) v),'[]'::jsonb)"
    );
    format!(
        "WITH members AS (
          SELECT e.id AS occurrence_id,e.id AS episode_id,NULL::uuid AS entry_id,n.number AS display_season,CASE WHEN $6='absolute' THEN e.absolute_number ELSE e.number END AS display_number,NULL::text AS display_title,COALESCE(n.number=0,false) AS special,row_number() OVER(ORDER BY CASE WHEN $6='absolute' THEN e.absolute_number END,CASE WHEN $6='aired' THEN n.number END,CASE WHEN $6='aired' THEN e.number END,e.id) AS position,0 AS member_position
          FROM tv_episodes e LEFT JOIN tv_seasons n ON n.id=e.season_id WHERE e.series_id=$4 AND $7::uuid IS NULL AND {PRESENT} AND (($6='aired' AND e.number IS NOT NULL) OR ($6='absolute' AND e.absolute_number IS NOT NULL))
          UNION ALL
          SELECT m.id,m.episode_id,n.id,n.season,n.number,n.title,n.special,n.position,m.position FROM tv_order_entries n JOIN tv_order_members m ON m.entry_id=n.id JOIN tv_orders o ON o.id=n.order_id WHERE n.series_id=$4 AND n.order_id=$7 AND o.revision=$8::bigint
        ),ordered AS (
          SELECT e.id,m.occurrence_id,m.special,({WATCHED}) AS watched,(SELECT max(p.updated_at) FROM tv_episode_items m JOIN progress p ON p.item_id=m.item_id AND p.profile_id=$2 WHERE m.episode_id=e.id AND p.position>0 AND NOT p.watched AND l.available AND EXISTS(SELECT 1 FROM media_files f WHERE f.item_id=m.item_id AND f.available)) AS resume_at,row_number() OVER(ORDER BY m.position,m.member_position,m.occurrence_id) AS ordinal,
          jsonb_build_object('id',e.id,'occurrence_id',m.occurrence_id,'order_entry_id',m.entry_id,'display_season',m.display_season,'display_number',m.display_number,'display_title',m.display_title,'series_id',e.series_id,'season',n.number,'number',e.number,'absolute_number',e.absolute_number,'watched',{WATCHED},'available',{AVAILABLE},'versions',{versions},'title',x.title,'air_date',x.air_date,'release_pending',COALESCE(x.air_date>(now() AT TIME ZONE 'UTC')::date,false),'metadata_provenance',x.provenance) AS value
          FROM members m JOIN tv_episodes e ON e.id=m.episode_id JOIN libraries l ON l.id=e.library_id LEFT JOIN tv_seasons n ON n.id=e.season_id LEFT JOIN LATERAL({metadata}) x ON true WHERE {} AND {} AND ($5::integer IS NULL OR m.display_season=$5)
        )",
        catalog::ACCESS,
        catalog::EPISODE_AGE_ALLOWED,
        metadata=super::episode_metadata::PROJECTION
    )
}

#[utoipa::path(
    get,
    path = "/series/{id}/episodes",
    operation_id = "list_episodes",
    tag = "series",
    summary = "List a series' episodes",
    description = "Lists the episodes of a series in the chosen episode order, with availability and watch state.",
    params(("id"=Uuid,Path),EpisodeQuery),
    responses((status = 200, description = "OK", body = TelevisionEpisodePage)),
    extensions(("x-pureportal" = json!({"mcp": "catalog", "area": "library", "synonyms": ["season", "episodes"]})))
)]
pub async fn episodes(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(id): Path<Uuid>,
    Query(input): Query<EpisodeQuery>,
) -> ApiResult<Json<TelevisionEpisodePage>> {
    let identity = auth::authenticate(&state, &headers).await?;
    let series = authorize(&state, &identity, id).await?;
    let selected = selection(
        &state,
        &identity,
        &series,
        input.order,
        input.order_id,
        input.order_revision,
    )
    .await?;
    let limit = limit(input.limit)?;
    if input.season.is_some_and(|n| n > 10000) {
        return Err(ApiError(StatusCode::BAD_REQUEST, "invalid_catalog_query"));
    }
    if input.cursor.is_some() && selected.order_id.is_some() && input.order_revision.is_none() {
        return Err(ApiError(StatusCode::BAD_REQUEST, "order_revision_required"));
    }
    let prefix = ordered();
    let anchor = if let Some(cursor) = input.cursor {
        let sql = format!("{prefix} SELECT ordinal FROM ordered WHERE occurrence_id=$9");
        let anchor = sqlx::query_scalar::<_, i64>(sqlx::AssertSqlSafe(sql))
            .bind(identity.age_limit)
            .bind(identity.profile_id)
            .bind(identity.unlocked)
            .bind(id)
            .bind(input.season.map(|n| n as i32))
            .bind(selected.basis.value())
            .bind(selected.order_id)
            .bind(selected.revision)
            .bind(cursor)
            .fetch_optional(&state.db)
            .await?;
        if anchor.is_none() {
            confirm_revision(&state, &selected).await?;
        }
        Some(anchor.ok_or(ApiError(StatusCode::NOT_FOUND, "invalid_cursor"))?)
    } else {
        None
    };
    let sql = format!(
        "{prefix} SELECT value FROM ordered WHERE ordinal>COALESCE($9::bigint,0) ORDER BY ordinal LIMIT $10"
    );
    let mut rows: Vec<Value> = sqlx::query_scalar(sqlx::AssertSqlSafe(sql))
        .bind(identity.age_limit)
        .bind(identity.profile_id)
        .bind(identity.unlocked)
        .bind(id)
        .bind(input.season.map(|n| n as i32))
        .bind(selected.basis.value())
        .bind(selected.order_id)
        .bind(selected.revision)
        .bind(anchor)
        .bind(limit + 1)
        .fetch_all(&state.db)
        .await?;
    if rows.is_empty() {
        confirm_revision(&state, &selected).await?;
    }
    let more = rows.len() as i64 > limit;
    rows.truncate(limit as usize);
    crate::api::response(
        json!({"next_cursor":more.then(|| &rows.last().unwrap()["occurrence_id"]),"items":rows,"order_revision":selected.revision}),
    )
}

#[utoipa::path(
    get,
    path = "/series/{id}/next",
    operation_id = "get_next_episode",
    tag = "series",
    summary = "Get the next episode",
    description = "Returns the episode the caller would watch next in a series.",
    params(("id"=Uuid,Path),NextQuery),
    responses((status = 200, description = "OK", body = TelevisionNext)),
    extensions(("x-pureportal" = json!({"mcp": "catalog", "area": "library", "synonyms": ["up next", "continue series"]})))
)]
pub async fn next(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(id): Path<Uuid>,
    Query(input): Query<NextQuery>,
) -> ApiResult<Json<TelevisionNext>> {
    let identity = auth::authenticate(&state, &headers).await?;
    let series = authorize(&state, &identity, id).await?;
    let selected = selection(
        &state,
        &identity,
        &series,
        input.order,
        input.order_id,
        input.order_revision,
    )
    .await?;
    let sql = format!(
        "{} SELECT value FROM ordered WHERE NOT watched AND NOT special ORDER BY resume_at DESC NULLS LAST,ordinal LIMIT 1",
        ordered()
    );
    let episode: Option<Value> = sqlx::query_scalar(sqlx::AssertSqlSafe(sql))
        .bind(identity.age_limit)
        .bind(identity.profile_id)
        .bind(identity.unlocked)
        .bind(id)
        .bind(None::<i32>)
        .bind(selected.basis.value())
        .bind(selected.order_id)
        .bind(selected.revision)
        .fetch_optional(&state.db)
        .await?;
    if episode.is_none() {
        confirm_revision(&state, &selected).await?;
    }
    let item_id = episode
        .as_ref()
        .and_then(|episode| episode["versions"].as_array())
        .and_then(|versions| versions.first())
        .map(|v| v["id"].clone());
    crate::api::response(json!({"episode":episode,"item_id":item_id}))
}

pub(crate) async fn next_item(
    state: &AppState,
    identity: &Identity,
    series: Uuid,
) -> ApiResult<Option<Uuid>> {
    let value = authorize(state, identity, series).await?;
    let selected = selection(state, identity, &value, None, None, None).await?;
    let sql = format!(
        "{} SELECT id FROM ordered WHERE NOT watched AND NOT special ORDER BY resume_at DESC NULLS LAST,ordinal LIMIT 1",
        ordered()
    );
    let episode: Option<Uuid> = sqlx::query_scalar(sqlx::AssertSqlSafe(sql))
        .bind(identity.age_limit)
        .bind(identity.profile_id)
        .bind(identity.unlocked)
        .bind(series)
        .bind(None::<i32>)
        .bind(selected.basis.value())
        .bind(selected.order_id)
        .bind(selected.revision)
        .fetch_optional(&state.db)
        .await?;
    let Some(episode) = episode else {
        return Ok(None);
    };
    Ok(sqlx::query_scalar("SELECT m.item_id FROM tv_episode_items m JOIN items i ON i.id=m.item_id LEFT JOIN progress p ON p.item_id=i.id AND p.profile_id=$2 WHERE m.episode_id=$1 AND EXISTS(SELECT 1 FROM media_files f WHERE f.item_id=i.id AND f.available) ORDER BY CASE WHEN p.position>0 AND NOT p.watched THEN p.updated_at END DESC NULLS LAST,i.title,i.id LIMIT 1")
        .bind(episode)
        .bind(identity.profile_id)
        .fetch_optional(&state.db)
        .await?)
}

#[utoipa::path(
    put,
    path = "/episodes/{id}/watched",
    operation_id = "mark_episode_watched",
    tag = "series",
    summary = "Mark an episode watched or unwatched",
    description = "Sets whether the caller has watched an episode.",
    params(("id"=Uuid,Path)),
    request_body=TelevisionWatched,
    responses((status = 200, description = "OK", body = TelevisionWatched)),
    extensions(("x-pureportal" = json!({"mcp": "catalog", "area": "library", "synonyms": ["seen", "unseen"]})))
)]
pub async fn watched(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(id): Path<Uuid>,
    Json(input): Json<TelevisionWatched>,
) -> ApiResult<Json<TelevisionWatched>> {
    let identity = auth::authenticate(&state, &headers).await?;
    let sql = format!(
        "SELECT e.id FROM tv_episodes e JOIN libraries l ON l.id=e.library_id WHERE {} AND e.id=$4 AND {PRESENT}",
        catalog::ACCESS
    );
    sqlx::query_scalar::<_, Uuid>(sqlx::AssertSqlSafe(sql))
        .bind(identity.age_limit)
        .bind(identity.profile_id)
        .bind(identity.unlocked)
        .bind(id)
        .fetch_one(&state.db)
        .await?;
    let changed=sqlx::query("INSERT INTO progress(profile_id,item_id,watched) SELECT $1,m.item_id,$3 FROM tv_episode_items m WHERE m.episode_id=$2 ON CONFLICT(profile_id,item_id) DO UPDATE SET watched=$3,revision=progress.revision+1,updated_at=now()").bind(identity.profile_id).bind(id).bind(input.watched).execute(&state.db).await?.rows_affected();
    if changed == 0 {
        return Err(ApiError(StatusCode::CONFLICT, "episode_unavailable"));
    }
    Ok(Json(input))
}

#[utoipa::path(
    put,
    path = "/series/{id}/season-state",
    operation_id = "mark_season_watched",
    tag = "series",
    summary = "Mark a season watched or unwatched",
    description = "Sets whether the caller has watched every episode of a season in the chosen episode order. Season 0 holds the specials.",
    params(("id"=Uuid,Path),NextQuery),
    request_body=SeasonWatched,
    responses((status = 200, description = "OK", body = SeasonWatched)),
    extensions(("x-pureportal" = json!({"mcp": "catalog", "area": "library", "synonyms": ["seen", "unseen"]})))
)]
pub async fn season_watched(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(id): Path<Uuid>,
    Query(order): Query<NextQuery>,
    Json(input): Json<SeasonWatched>,
) -> ApiResult<Json<SeasonWatched>> {
    let identity = auth::authenticate(&state, &headers).await?;
    let season = i32::try_from(input.season)
        .map_err(|_| ApiError(StatusCode::BAD_REQUEST, "invalid_catalog_query"))?;
    let series = authorize(&state, &identity, id).await?;
    let selected = selection(
        &state,
        &identity,
        &series,
        order.order,
        order.order_id,
        order.order_revision,
    )
    .await?;
    let sql = format!("{} SELECT DISTINCT id FROM ordered", ordered());
    let episodes: Vec<Uuid> = sqlx::query_scalar(sqlx::AssertSqlSafe(sql))
        .bind(identity.age_limit)
        .bind(identity.profile_id)
        .bind(identity.unlocked)
        .bind(id)
        .bind(season)
        .bind(selected.basis.value())
        .bind(selected.order_id)
        .bind(selected.revision)
        .fetch_all(&state.db)
        .await?;
    if episodes.is_empty() {
        confirm_revision(&state, &selected).await?;
        return Err(ApiError(StatusCode::NOT_FOUND, "unavailable"));
    }
    title_state::apply(
        &state,
        identity.profile_id,
        &episodes,
        (title_state::EPISODE_ITEMS, title_state::EPISODE_ITEMS),
        TitleStateInput {
            favorite: None,
            watched: Some(input.watched),
        },
    )
    .await?;
    Ok(Json(input))
}
