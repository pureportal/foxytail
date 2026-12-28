use super::models::*;
use crate::{
    AppState,
    auth::{self, Identity},
    catalog::{self, filters},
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

pub(crate) const FROM: &str = "FROM book_entries b JOIN items i ON i.id=b.item_id JOIN libraries l ON l.id=b.library_id LEFT JOIN book_progress r ON r.item_id=b.item_id AND r.profile_id=$2";
const PRESENT: &str = "EXISTS(SELECT 1 FROM media_files f WHERE f.item_id=b.item_id)";
const AVAILABLE: &str = "(l.available AND EXISTS(SELECT 1 FROM media_files f WHERE f.item_id=b.item_id AND f.available))";
const STARTED: &str = "coalesce(r.fraction>0 OR r.finished,false)";
const FINISHED: &str = "coalesce(r.finished,false)";

#[derive(Deserialize, utoipa::IntoParams)]
#[serde(deny_unknown_fields)]
#[into_params(rename_all = "camelCase", parameter_in = Query)]
pub struct BookQuery {
    #[serde(default)]
    #[param(max_length = 200)]
    pub query: String,
    pub library_id: Option<Uuid>,
    pub category: Option<BookCategory>,
    #[param(max_length = 200)]
    pub author: Option<String>,
    #[param(max_length = 200)]
    pub series: Option<String>,
    #[serde(default, deserialize_with = "filters::selection")]
    #[param(value_type = String)]
    #[param(max_length = 500)]
    pub genres: Vec<String>,
    #[param(max_length = 35)]
    pub language: Option<String>,
    pub year: Option<i32>,
    #[param(max_length = 200)]
    pub publisher: Option<String>,
    #[param(inline)]
    pub status: Option<filters::WatchStatus>,
    #[serde(default)]
    pub available: bool,
    #[param(inline)]
    pub sort: Option<BookSort>,
    pub cursor: Option<Uuid>,
    pub limit: Option<u32>,
}

#[derive(Deserialize, utoipa::IntoParams)]
#[serde(deny_unknown_fields)]
#[into_params(rename_all = "camelCase", parameter_in = Query)]
pub struct SeriesQuery {
    #[serde(default)]
    #[param(max_length = 200)]
    pub query: String,
    pub library_id: Option<Uuid>,
    pub category: Option<BookCategory>,
    #[param(max_length = 500)]
    pub cursor: Option<String>,
    pub limit: Option<u32>,
}

#[derive(Deserialize, utoipa::IntoParams)]
#[serde(deny_unknown_fields)]
#[into_params(rename_all = "camelCase", parameter_in = Query)]
pub struct BookFacetQuery {
    pub library_id: Option<Uuid>,
    pub category: Option<BookCategory>,
}

impl BookSort {
    fn keys(self) -> (&'static str, &'static str) {
        match self {
            Self::Title => ("''::text", "0::float8"),
            Self::Author => ("b.sort_author", "0::float8"),
            Self::Series => (
                "coalesce(lower(b.series),b.sort_title)",
                "coalesce(b.volume,0)",
            ),
            Self::Added => ("''::text", "(-extract(epoch FROM b.added_at))::float8"),
            Self::Recent => (
                "''::text",
                "coalesce((-extract(epoch FROM r.updated_at))::float8,'Infinity'::float8)",
            ),
            Self::YearDesc => ("''::text", "coalesce(-b.year::float8,'Infinity'::float8)"),
        }
    }
}

fn limit(value: Option<u32>) -> ApiResult<i64> {
    let limit = value.unwrap_or(60);
    if !(1..=200).contains(&limit) {
        return Err(ApiError(StatusCode::BAD_REQUEST, "invalid_catalog_query"));
    }
    Ok(limit.into())
}

fn text(value: Option<&str>) -> ApiResult<()> {
    if value.is_some_and(|value| value.chars().count() > 200 || value.chars().any(char::is_control))
    {
        return Err(ApiError(StatusCode::BAD_REQUEST, "invalid_catalog_query"));
    }
    Ok(())
}

pub(crate) fn book_value() -> String {
    format!(
        "jsonb_build_object('id',b.item_id,'library_id',b.library_id,'title',b.title,'category',b.category,'authors',to_jsonb(b.authors),'series',b.series,'volume',b.volume,'year',b.year,'languages',to_jsonb(b.languages),'genres',to_jsonb(b.genres),'protected',l.protected,'available',{AVAILABLE},'favorite',EXISTS(SELECT 1 FROM favorites f WHERE f.item_id=b.item_id AND f.profile_id=$2),'formats',(SELECT coalesce(jsonb_agg(DISTINCT f.probe->'book'->>'format'),'[]') FROM media_files f WHERE f.item_id=b.item_id AND f.available AND f.probe->'book' ? 'format'),'progress',CASE WHEN r.item_id IS NULL THEN NULL ELSE jsonb_build_object('locator',r.locator,'fraction',r.fraction,'finished',r.finished,'updated_at',r.updated_at,'file_id',r.file_id) END,'artwork',{})",
        crate::artwork::reference::sql(crate::artwork::models::ArtworkKind::Item)
    )
}

const NAMES: &str = "(search_text(b.title) || E'\\n' || search_text(coalesce(b.series,'')) || E'\\n' || search_text(array_to_string(b.authors,' ')))";

fn search(parameter: &str) -> String {
    format!(
        "({parameter}='' OR {}>0 OR coalesce(i.metadata->>'isbn','')={parameter})",
        filters::title_match(NAMES, parameter)
    )
}

pub(crate) fn scope() -> String {
    format!(
        "{} AND {} AND {PRESENT}",
        catalog::ACCESS,
        catalog::BOOK_AGE_ALLOWED
    )
}

#[utoipa::path(
    get,
    path = "/books",
    operation_id = "list_books",
    tag = "books",
    summary = "List books",
    description = "Lists the library's books, comics and manga with filters for author, series, language and reading state.",
    params(BookQuery),
    responses((status = 200, description = "OK", body = BookPage)),
    extensions(("x-pureportal" = json!({"mcp": "catalog", "area": "library", "synonyms": ["reading", "comics", "manga", "ebooks"]})))
)]
pub async fn list(
    State(state): State<AppState>,
    headers: HeaderMap,
    Query(input): Query<BookQuery>,
) -> ApiResult<Json<BookPage>> {
    let identity = auth::authenticate(&state, &headers).await?;
    let limit = limit(input.limit)?;
    filters::validate(&input.query, None)?;
    text(input.author.as_deref())?;
    text(input.series.as_deref())?;
    text(input.language.as_deref())?;
    text(input.publisher.as_deref())?;
    if input.year.is_some_and(|year| !(1..=9999).contains(&year)) {
        return Err(ApiError(StatusCode::BAD_REQUEST, "invalid_catalog_query"));
    }
    let filter = format!(
        "{} AND ($4::uuid IS NULL OR b.library_id=$4) AND {} AND ($6::text IS NULL OR b.category=$6) AND ($7::text IS NULL OR EXISTS(SELECT 1 FROM unnest(b.authors) AS author(name) WHERE lower(author.name)=lower($7))) AND ($8::text IS NULL OR lower(b.series)=lower($8)) AND NOT EXISTS(SELECT 1 FROM unnest($9::text[]) AS wanted(value) WHERE NOT EXISTS(SELECT 1 FROM unnest(b.genres) AS genre(value) WHERE lower(genre.value)=lower(wanted.value))) AND {} AND ($11::text IS NULL OR lower($11)=ANY(b.languages)) AND (NOT $12 OR {AVAILABLE}) AND ($13::integer IS NULL OR b.year=$13) AND ($14::text IS NULL OR lower(i.metadata->>'publisher')=lower($14))",
        scope(),
        search("$5"),
        filters::status_condition("$10", STARTED, FINISHED),
    );
    let matched = format!("(-{})::float8", filters::title_match(NAMES, "$5"));
    let (primary, number) = match input.sort {
        None if !input.query.is_empty() => ("''::text", matched.as_str()),
        sort => sort.unwrap_or_default().keys(),
    };
    let category = input.category.map(BookCategory::value);
    let status = input.status.map(|status| status.value());
    let anchor: Option<(String, f64, String, Uuid)> = match input.cursor {
        Some(cursor) => Some(
            sqlx::query_as(sqlx::AssertSqlSafe(format!(
                "SELECT {primary},{number},b.sort_title,b.item_id {FROM} WHERE {filter} AND b.item_id=$15"
            )))
            .bind(identity.age_limit)
            .bind(identity.profile_id)
            .bind(identity.unlocked)
            .bind(input.library_id)
            .bind(&input.query)
            .bind(category)
            .bind(&input.author)
            .bind(&input.series)
            .bind(&input.genres)
            .bind(status)
            .bind(&input.language)
            .bind(input.available)
            .bind(input.year)
            .bind(&input.publisher)
            .bind(cursor)
            .fetch_optional(&state.db)
            .await?
            .ok_or(ApiError(StatusCode::NOT_FOUND, "invalid_cursor"))?,
        ),
        None => None,
    };
    let sql = format!(
        "SELECT {} {FROM} WHERE {filter} AND ($18::uuid IS NULL OR ({primary},{number},b.sort_title,b.item_id)>($15::text,$16::float8,$17::text,$18::uuid)) ORDER BY {primary},{number},b.sort_title,b.item_id LIMIT $19",
        book_value()
    );
    let mut rows: Vec<Value> = sqlx::query_scalar(sqlx::AssertSqlSafe(sql))
        .bind(identity.age_limit)
        .bind(identity.profile_id)
        .bind(identity.unlocked)
        .bind(input.library_id)
        .bind(&input.query)
        .bind(category)
        .bind(&input.author)
        .bind(&input.series)
        .bind(&input.genres)
        .bind(status)
        .bind(&input.language)
        .bind(input.available)
        .bind(input.year)
        .bind(&input.publisher)
        .bind(anchor.as_ref().map(|row| &row.0))
        .bind(anchor.as_ref().map(|row| row.1))
        .bind(anchor.as_ref().map(|row| &row.2))
        .bind(anchor.as_ref().map(|row| row.3))
        .bind(limit + 1)
        .fetch_all(&state.db)
        .await?;
    let more = rows.len() as i64 > limit;
    rows.truncate(limit as usize);
    crate::api::response(
        json!({"items":rows,"next_cursor":more.then(|| &rows.last().unwrap()["id"])}),
    )
}

#[utoipa::path(
    get,
    path = "/book-series",
    operation_id = "list_book_series",
    tag = "books",
    summary = "List book series",
    description = "Lists the series of the library's books, comics and manga.",
    params(SeriesQuery),
    responses((status = 200, description = "OK", body = BookSeriesPage)),
    extensions(("x-pureportal" = json!({"mcp": "catalog", "area": "library"})))
)]
pub async fn series(
    State(state): State<AppState>,
    headers: HeaderMap,
    Query(input): Query<SeriesQuery>,
) -> ApiResult<Json<BookSeriesPage>> {
    let identity = auth::authenticate(&state, &headers).await?;
    let limit = limit(input.limit)?;
    filters::validate(&input.query, None)?;
    text(input.cursor.as_deref())?;
    let sql = format!(
        "WITH scoped AS (SELECT b.item_id,b.series,b.category,b.authors,b.volume,b.sort_title,{FINISHED} AS finished {FROM} WHERE {} AND b.series IS NOT NULL AND ($4::uuid IS NULL OR b.library_id=$4) AND {} AND ($6::text IS NULL OR b.category=$6)),
        grouped AS (SELECT lower(series) AS key,min(series) AS name,count(*) AS volumes,count(*) FILTER (WHERE finished) AS finished,(array_agg(item_id ORDER BY volume NULLS LAST,sort_title,item_id))[1] AS first_id,(array_agg(item_id ORDER BY volume NULLS LAST,sort_title,item_id) FILTER (WHERE NOT finished))[1] AS next_id FROM scoped GROUP BY lower(series))
        SELECT g.key,jsonb_build_object('name',g.name,'category',b.category,'authors',to_jsonb(b.authors),'volumes',g.volumes,'finished',g.finished,'first_id',g.first_id,'next_id',g.next_id,'artwork',{}) FROM grouped g JOIN book_entries b ON b.item_id=g.first_id JOIN items i ON i.id=b.item_id JOIN libraries l ON l.id=b.library_id WHERE ($7::text IS NULL OR g.key>$7) ORDER BY g.key LIMIT $8",
        scope(),
        search("$5"),
        crate::artwork::reference::sql(crate::artwork::models::ArtworkKind::Item)
    );
    let mut rows: Vec<(String, Value)> = sqlx::query_as(sqlx::AssertSqlSafe(sql))
        .bind(identity.age_limit)
        .bind(identity.profile_id)
        .bind(identity.unlocked)
        .bind(input.library_id)
        .bind(&input.query)
        .bind(input.category.map(BookCategory::value))
        .bind(&input.cursor)
        .bind(limit + 1)
        .fetch_all(&state.db)
        .await?;
    let more = rows.len() as i64 > limit;
    rows.truncate(limit as usize);
    let next_cursor = rows.last().filter(|_| more).map(|row| row.0.clone());
    crate::api::response(json!({
        "items": rows.into_iter().map(|row| row.1).collect::<Vec<_>>(),
        "next_cursor": next_cursor,
    }))
}

#[utoipa::path(
    get,
    path = "/books/facets",
    operation_id = "get_book_facets",
    tag = "books",
    summary = "Get book filter values",
    description = "Returns the authors, languages and other values the filters of `list_books` can take, with counts.",
    params(BookFacetQuery),
    responses((status = 200, description = "OK", body = BookFacets)),
    extensions(("x-pureportal" = json!({"mcp": "catalog", "area": "library"})))
)]
pub async fn facets(
    State(state): State<AppState>,
    headers: HeaderMap,
    Query(input): Query<BookFacetQuery>,
) -> ApiResult<Json<BookFacets>> {
    let identity = auth::authenticate(&state, &headers).await?;
    let scoped = format!("{} AND ($4::uuid IS NULL OR b.library_id=$4)", scope());
    let categories: Vec<Value> = sqlx::query_scalar(sqlx::AssertSqlSafe(format!(
        "SELECT jsonb_build_object('category',b.category,'count',count(*)) {FROM} WHERE {scoped} GROUP BY b.category ORDER BY array_position(ARRAY['book','children','comic','manga'],b.category)"
    )))
    .bind(identity.age_limit)
    .bind(identity.profile_id)
    .bind(identity.unlocked)
    .bind(input.library_id)
    .fetch_all(&state.db)
    .await?;
    let filtered = format!("{scoped} AND ($5::text IS NULL OR b.category=$5)");
    let category = input.category.map(BookCategory::value);
    let values = |selection: &str, order: &str| {
        format!(
            "SELECT value FROM (SELECT DISTINCT {selection} AS value {FROM} WHERE {filtered}) found WHERE value IS NOT NULL AND length(value::text) BETWEEN 1 AND 200 ORDER BY {order} LIMIT 1000"
        )
    };
    let mut lists = Vec::with_capacity(3);
    for selection in [
        "unnest(b.authors)",
        "unnest(b.genres)",
        "unnest(b.languages)",
    ] {
        let found: Vec<String> =
            sqlx::query_scalar(sqlx::AssertSqlSafe(values(selection, "lower(value)")))
                .bind(identity.age_limit)
                .bind(identity.profile_id)
                .bind(identity.unlocked)
                .bind(input.library_id)
                .bind(category)
                .fetch_all(&state.db)
                .await?;
        lists.push(found);
    }
    let years: Vec<i32> = sqlx::query_scalar(sqlx::AssertSqlSafe(values("b.year", "value DESC")))
        .bind(identity.age_limit)
        .bind(identity.profile_id)
        .bind(identity.unlocked)
        .bind(input.library_id)
        .bind(category)
        .fetch_all(&state.db)
        .await?;
    let languages = lists.pop().unwrap_or_default();
    let genres = lists.pop().unwrap_or_default();
    let authors = lists.pop().unwrap_or_default();
    crate::api::response(json!({
        "categories": categories,
        "authors": authors,
        "genres": genres,
        "languages": languages,
        "years": years,
    }))
}

pub(super) async fn authorize(state: &AppState, identity: &Identity, id: Uuid) -> ApiResult<Value> {
    sqlx::query_scalar(sqlx::AssertSqlSafe(format!(
        "SELECT {} {FROM} WHERE {} AND b.item_id=$4",
        book_value(),
        scope()
    )))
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
    path = "/books/{id}",
    operation_id = "get_book",
    tag = "books",
    summary = "Get a book",
    description = "Returns a book with its metadata, files and the caller's reading progress.",
    params(("id" = Uuid, Path)),
    responses((status = 200, description = "OK", body = BookDetail)),
    extensions(("x-pureportal" = json!({"mcp": "catalog", "area": "library"})))
)]
pub async fn detail(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(id): Path<Uuid>,
) -> ApiResult<Json<BookDetail>> {
    let identity = auth::authenticate(&state, &headers).await?;
    let book = authorize(&state, &identity, id).await?;
    let metadata: Value = sqlx::query_scalar("SELECT metadata FROM items WHERE id=$1")
        .bind(id)
        .fetch_one(&state.db)
        .await?;
    let mut files: Vec<(Uuid, Value, i64, bool)> = sqlx::query_as("SELECT f.id,f.probe->'book',f.size,f.available AND l.available FROM media_files f JOIN items i ON i.id=f.item_id JOIN libraries l ON l.id=i.library_id WHERE f.item_id=$1 AND f.probe->'book' ? 'format' ORDER BY f.path")
        .bind(id)
        .fetch_all(&state.db)
        .await?;
    files.sort_by_key(|(_, probe, _, available)| {
        (
            !available,
            super::rank(probe["format"].as_str().unwrap_or_default()),
        )
    });
    let files: Vec<Value> = files
        .into_iter()
        .map(|(file, probe, size, available)| {
            let format = probe["format"].as_str().unwrap_or_default();
            json!({
                "id": file,
                "format": format,
                "reader": BookReader::from(super::reader(format)),
                "size": size,
                "pages": probe["pages"].as_i64(),
                "language": probe["language"],
                "available": available,
            })
        })
        .collect();
    let volumes: Vec<Value> = match book["series"].as_str() {
        Some(series) => sqlx::query_scalar(sqlx::AssertSqlSafe(format!(
            "SELECT {} {FROM} WHERE {} AND lower(b.series)=lower($4) ORDER BY b.volume NULLS LAST,b.sort_title,b.item_id LIMIT 500",
            book_value(),
            scope()
        )))
        .bind(identity.age_limit)
        .bind(identity.profile_id)
        .bind(identity.unlocked)
        .bind(series)
        .fetch_all(&state.db)
        .await?,
        None => Vec::new(),
    };
    let pages = metadata["pages"].as_i64().or_else(|| {
        files
            .iter()
            .find(|file| file["available"] == true)
            .and_then(|file| file["pages"].as_i64())
    });
    crate::api::response(json!({
        "book": book,
        "overview": metadata["overview"],
        "publisher": metadata["publisher"],
        "isbn": metadata["isbn"],
        "pages": pages,
        "right_to_left": metadata["reading_direction"] == "rtl" || book["category"] == "manga",
        "files": files,
        "volumes": volumes,
    }))
}
