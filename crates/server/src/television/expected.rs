mod storage;
use crate::{
    AppState, auth,
    error::{ApiError, ApiResult},
};
use anyhow::{Result, ensure};
use axum::{
    Json,
    extract::{Path, State},
    http::{HeaderMap, StatusCode},
};
use chrono::{Datelike, NaiveDate};
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};
pub use storage::apply;
use utoipa::ToSchema;
use uuid::Uuid;

#[derive(Clone, Deserialize, Serialize, ToSchema)]
#[schema(rename_all = "camelCase")]
#[serde(deny_unknown_fields)]
#[schema(as=TelevisionExpectedEpisode)]
pub struct ExpectedEpisode {
    pub season: Option<u32>,
    pub number: Option<u32>,
    pub absolute_number: Option<u32>,
    #[schema(max_length = 300)]
    pub title: Option<String>,
    pub air_date: Option<NaiveDate>,
}
#[derive(Deserialize, Serialize, ToSchema)]
#[schema(rename_all = "camelCase")]
#[serde(deny_unknown_fields)]
pub struct ExpectedCatalog {
    pub revision: i64,
    #[schema(max_items = 10000)]
    pub episodes: Vec<ExpectedEpisode>,
}

pub fn validate(episodes: &[ExpectedEpisode]) -> Result<()> {
    ensure!(episodes.len() <= 10000, "Too many expected episodes");
    let mut conventional = std::collections::HashSet::new();
    let mut absolute = std::collections::HashSet::new();
    for episode in episodes {
        ensure!(
            episode
                .air_date
                .is_none_or(|date| (1..=9999).contains(&date.year())),
            "Invalid episode date"
        );
        let metadata = json!({"season":episode.season,"episode_numbers":episode.number.map(|n|vec![n]),"absolute_episode_numbers":episode.absolute_number.map(|n|vec![n])});
        let numbering = super::numbering::parse(&metadata)?;
        ensure!(
            !numbering.episodes.is_empty() || !numbering.absolute.is_empty(),
            "Episode numbering required"
        );
        ensure!(
            episode.season.is_some() == episode.number.is_some(),
            "Invalid episode coordinates"
        );
        if let Some(number) = episode.number {
            ensure!(
                conventional.insert((episode.season, number)),
                "Duplicate expected episode"
            );
        }
        if let Some(number) = episode.absolute_number {
            ensure!(absolute.insert(number), "Duplicate absolute episode");
        }
        if let Some(title) = &episode.title {
            ensure!(
                !title.trim().is_empty()
                    && title.len() <= 300
                    && !title.chars().any(char::is_control),
                "Invalid episode title"
            );
        }
    }
    Ok(())
}

#[utoipa::path(
    get,
    path = "/series/{id}/expected",
    operation_id = "get_expected_episodes",
    tag = "series",
    summary = "Get a series' expected episodes",
    description = "Returns which seasons and episodes the library should have for a series, to spot missing ones.",
    params(("id"=Uuid,Path)),
    responses((status = 200, description = "OK", body = ExpectedCatalog)),
    extensions(("x-pureportal" = json!({"mcp": "catalog", "area": "library"})))
)]
pub async fn inspect(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(id): Path<Uuid>,
) -> ApiResult<Json<ExpectedCatalog>> {
    let identity = auth::authenticate(&state, &headers).await?;
    identity.require_admin()?;
    super::catalog::authorize(&state, &identity, id).await?;
    let catalog:Option<(i64,Value)>=sqlx::query_as("SELECT revision,payload FROM tv_expected_catalogs WHERE series_id=$1 AND source_key='user'").bind(id).fetch_optional(&state.db).await?;
    crate::api::response(
        catalog
            .map(|(revision, episodes)| json!({"revision":revision,"episodes":episodes}))
            .unwrap_or_else(|| json!({"revision":0,"episodes":[]})),
    )
}

#[utoipa::path(
    put,
    path = "/series/{id}/expected",
    operation_id = "update_expected_episodes",
    tag = "series",
    summary = "Change a series' expected episodes",
    description = "Sets which seasons and episodes the library should have for a series.",
    params(("id"=Uuid,Path)),
    request_body=ExpectedCatalog,
    responses((status = 200, description = "OK", body = ExpectedCatalog)),
    extensions(("x-pureportal" = json!({"mcp": "catalog", "area": "library"})))
)]
pub async fn update(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(id): Path<Uuid>,
    Json(input): Json<ExpectedCatalog>,
) -> ApiResult<Json<ExpectedCatalog>> {
    let identity = auth::authenticate(&state, &headers).await?;
    identity.require_admin()?;
    let series = super::catalog::authorize(&state, &identity, id).await?;
    validate(&input.episodes)
        .map_err(|_| ApiError(StatusCode::BAD_REQUEST, "invalid_expected_catalog"))?;
    let library = series["library_id"]
        .as_str()
        .unwrap()
        .parse::<Uuid>()
        .unwrap();
    let mut tx = state.db.begin().await?;
    sqlx::query("SELECT pg_advisory_xact_lock(hashtextextended(current_schema() || ':television:' || $1,0))").bind(library.to_string()).execute(&mut *tx).await?;
    let revision:i64=sqlx::query_scalar("SELECT COALESCE((SELECT revision FROM tv_expected_catalogs WHERE series_id=$1 AND source_key='user'),0)").bind(id).fetch_one(&mut *tx).await?;
    if revision != input.revision {
        return Err(ApiError(StatusCode::CONFLICT, "expected_catalog_changed"));
    }
    apply(&mut tx, id, library, "user", &input.episodes)
        .await
        .map_err(|_| ApiError(StatusCode::CONFLICT, "conflicting_expected_catalog"))?;
    tx.commit().await?;
    inspect(State(state), headers, Path(id)).await
}
