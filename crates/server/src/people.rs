use crate::{
    AppState, auth,
    catalog::{self, filters::title_match},
    error::{ApiError, ApiResult},
    movies::catalog::{PRESENT, WATCHED},
    television::catalog::series_filter,
};
use axum::{
    Json,
    extract::{Path, Query, State},
    http::{HeaderMap, StatusCode},
};
use pureportal_api::cursor::Page;
use serde::{Deserialize, Serialize};
use serde_json::json;
use utoipa::ToSchema;

const FOUND_LIMIT: i64 = 100;
const TYPO_SIMILARITY: &str = "0.4";

#[derive(Deserialize, utoipa::IntoParams)]
#[into_params(rename_all = "camelCase", parameter_in = Query)]
pub struct PersonQuery {
    #[param(max_length = 200)]
    query: String,
}

#[derive(Deserialize, Serialize, ToSchema, sqlx::FromRow)]
#[schema(rename_all = "camelCase")]
pub struct PersonSummary {
    name: String,
    profile: Option<String>,
    title_count: i64,
}

#[derive(Clone, Copy, Deserialize, Serialize, ToSchema)]
#[serde(rename_all = "snake_case")]
pub enum PersonTitleType {
    Movie,
    Series,
}

#[derive(Deserialize, Serialize, ToSchema)]
#[schema(rename_all = "camelCase")]
pub struct PersonTitle {
    #[serde(rename = "type")]
    kind: PersonTitleType,
    id: uuid::Uuid,
    title: String,
    year: Option<i32>,
    role: Option<String>,
    watched: bool,
    artwork: Option<crate::artwork::models::ArtworkRef>,
}

#[derive(Deserialize, Serialize, ToSchema)]
#[schema(rename_all = "camelCase")]
pub struct PersonDetail {
    name: String,
    profile: Option<String>,
    titles: Vec<PersonTitle>,
}

fn credited(people: &str) -> String {
    format!(
        "SELECT p.*,w.id AS title_id FROM {people} p JOIN movie_works w ON p.entity='movie' AND w.external_ids->'tmdb:movie'->>'id'=p.provider_id JOIN libraries l ON l.id=w.library_id WHERE {} AND {} AND {PRESENT}
        UNION ALL
        SELECT p.*,s.id FROM {people} p JOIN tv_series s ON p.entity='tv' AND s.external_ids->'tmdb:tv'->>'id'=p.provider_id JOIN libraries l ON l.id=s.library_id WHERE {}",
        catalog::ACCESS,
        catalog::MOVIE_AGE_ALLOWED,
        series_filter()
    )
}

fn validate(name: &str) -> ApiResult<()> {
    if name.trim().is_empty() || name.chars().count() > 200 || name.chars().any(char::is_control) {
        return Err(ApiError(StatusCode::BAD_REQUEST, "invalid_catalog_query"));
    }
    Ok(())
}

#[utoipa::path(
    get,
    path = "/people",
    operation_id = "search_people",
    tag = "people",
    summary = "Search people",
    description = "Finds actors, directors and other people credited in the library's movies and series by name, best match first. Use `get_person` for their titles.",
    params(PersonQuery, crate::api::Pagination),
    responses((status = 200, description = "OK", body = Page<PersonSummary>)),
    extensions(("x-pureportal" = json!({"mcp": "tool", "area": "library", "synonyms": ["actor", "actress", "director", "cast", "crew", "who is"]})))
)]
pub async fn search(
    State(state): State<AppState>,
    headers: HeaderMap,
    Query(input): Query<PersonQuery>,
    Query(page): Query<crate::api::Pagination>,
) -> ApiResult<Json<Page<PersonSummary>>> {
    let identity = auth::authenticate(&state, &headers).await?;
    validate(&input.query)?;
    let sql = format!(
        "WITH wanted AS (SELECT search_text($4) AS name), found AS (
            SELECT p.entity,p.provider_id,p.name,p.search_name,p.profile FROM title_people p,wanted
            WHERE wanted.name<>'' AND (p.search_name LIKE '%' || wanted.name || '%' OR wanted.name OPERATOR(public.<%) p.search_name) AND title_match(p.search_name,wanted.name)>0
        ), titles AS ({})
        SELECT min(name) AS name,min(profile) AS profile,count(DISTINCT title_id) AS title_count
        FROM titles GROUP BY search_name
        ORDER BY {} DESC,count(DISTINCT title_id) DESC,search_name LIMIT $5",
        credited("found"),
        title_match("search_name", "$4"),
    );
    let mut tx = state.db.begin().await?;
    sqlx::query("SELECT set_config('pg_trgm.word_similarity_threshold',$1,true)")
        .bind(TYPO_SIMILARITY)
        .execute(&mut *tx)
        .await?;
    let people: Vec<PersonSummary> = sqlx::query_as(sqlx::AssertSqlSafe(sql))
        .bind(identity.age_limit)
        .bind(identity.profile_id)
        .bind(identity.unlocked)
        .bind(&input.query)
        .bind(FOUND_LIMIT)
        .fetch_all(&mut *tx)
        .await?;
    tx.commit().await?;
    Ok(Json(page.apply(people, |person| person.name.clone())?))
}

#[utoipa::path(
    get,
    path = "/people/{name}",
    operation_id = "get_person",
    tag = "people",
    summary = "Get a person's titles",
    description = "Returns a person credited in the library with the movies and series they worked on and their roles, newest first.",
    params(("name" = String, Path, max_length = 200)),
    responses((status = 200, description = "OK", body = PersonDetail)),
    extensions(("x-pureportal" = json!({"mcp": "tool", "area": "library", "synonyms": ["actor", "actress", "director", "filmography", "what is he in", "what is she in"]})))
)]
pub async fn get(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(name): Path<String>,
) -> ApiResult<Json<PersonDetail>> {
    let identity = auth::authenticate(&state, &headers).await?;
    validate(&name)?;
    let sql = format!(
        "WITH found AS (SELECT * FROM title_people WHERE search_name=search_text($4)),
        titles AS ({}),
        credits AS (SELECT entity,provider_id,title_id,min(name) AS name,min(profile) AS profile,string_agg(role,', ' ORDER BY position) AS role FROM titles GROUP BY entity,provider_id,title_id)
        SELECT c.name,c.profile,CASE WHEN c.entity='movie' THEN
                (SELECT jsonb_build_object('type','movie','id',w.id,'title',w.title,'year',w.year,'role',c.role,'watched',{WATCHED},'artwork',{}) FROM movie_works w WHERE w.id=c.title_id)
            ELSE
                (SELECT jsonb_build_object('type','series','id',s.id,'title',s.title,'year',left(d.details->>'release_date',4)::integer,'role',c.role,'watched',false,'artwork',{}) FROM tv_series s WHERE s.id=c.title_id)
            END
        FROM credits c JOIN title_details d ON d.provider='tmdb' AND d.entity=c.entity AND d.provider_id=c.provider_id
        ORDER BY d.details->>'release_date' DESC NULLS LAST,c.title_id",
        credited("found"),
        crate::artwork::reference::sql(crate::artwork::models::ArtworkKind::Movie),
        crate::artwork::reference::sql(crate::artwork::models::ArtworkKind::Series),
    );
    let rows: Vec<(String, Option<String>, serde_json::Value)> =
        sqlx::query_as(sqlx::AssertSqlSafe(sql))
            .bind(identity.age_limit)
            .bind(identity.profile_id)
            .bind(identity.unlocked)
            .bind(&name)
            .fetch_all(&state.db)
            .await?;
    let Some((name, _, _)) = rows.first() else {
        return Err(ApiError(StatusCode::NOT_FOUND, "unavailable"));
    };
    let name = name.clone();
    let profile = rows.iter().find_map(|(_, profile, _)| profile.clone());
    let titles: Vec<serde_json::Value> = rows.into_iter().map(|(_, _, title)| title).collect();
    crate::api::response(json!({"name": name, "profile": profile, "titles": titles}))
}
