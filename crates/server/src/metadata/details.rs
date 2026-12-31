mod age;
pub(crate) mod decode;
mod names;

use crate::{
    AppState,
    error::{ApiError, ApiResult},
    integrations::Integration,
};
use anyhow::Result;
use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::time::Duration;
use uuid::Uuid;

const BATCH: i64 = 25;
const REFRESH_DAYS: i32 = 30;
const REQUEST_REFRESH_DAYS: i32 = 3;

#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize, utoipa::ToSchema)]
#[schema(rename_all = "camelCase")]
pub struct Person {
    pub name: String,
    pub role: Option<String>,
    pub profile: Option<String>,
}

#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize, utoipa::ToSchema)]
#[schema(rename_all = "camelCase")]
#[serde(default)]
pub struct TitleDetails {
    #[schema(schema_with = crate::api::untrusted_optional_text_with_default)]
    pub overview: Option<String>,
    #[schema(schema_with = crate::api::untrusted_optional_text_with_default)]
    pub tagline: Option<String>,
    pub genres: Vec<String>,
    pub keywords: Vec<String>,
    pub release_date: Option<String>,
    pub home_release_date: Option<String>,
    pub runtime: Option<u32>,
    pub certification: Option<String>,
    pub minimum_age: Option<u8>,
    pub rating: Option<f64>,
    pub ratings: Vec<super::ratings::TitleRating>,
    pub votes: Option<u32>,
    pub status: Option<String>,
    pub original_title: Option<String>,
    pub original_language: Option<String>,
    pub studios: Vec<String>,
    pub networks: Vec<String>,
    pub countries: Vec<String>,
    pub collection: Option<String>,
    pub seasons: Option<u32>,
    pub episodes: Option<u32>,
    pub trailer: Option<String>,
    pub cast: Vec<Person>,
    pub crew: Vec<Person>,
}

impl TitleDetails {
    pub(crate) fn rated(mut self, ratings: Vec<super::ratings::TitleRating>) -> Self {
        self.ratings = self
            .rating
            .map(|value| super::ratings::TitleRating {
                source: "tmdb".into(),
                value,
                scale: 10,
                votes: self.votes,
            })
            .into_iter()
            .chain(ratings)
            .collect();
        self
    }
}

pub(crate) fn genres_sql(entity: &str, external_ids: &str) -> String {
    format!(
        "(SELECT jsonb_build_object('genres',d.details->'genres') FROM title_details d WHERE d.provider='tmdb' AND d.entity='{entity}' AND d.provider_id={external_ids}->'tmdb:{entity}'->>'id' AND d.details IS NOT NULL)"
    )
}

pub(crate) fn names_sql(entity: &str, title: &str, external_ids: &str) -> String {
    format!(
        "(search_text({title}) || coalesce((SELECT E'\\n' || d.search_names FROM title_details d WHERE d.provider='tmdb' AND d.entity='{entity}' AND d.provider_id={external_ids}->'tmdb:{entity}'->>'id'),''))"
    )
}

pub(crate) fn keywords_sql(entity: &str, external_ids: &str) -> String {
    format!(
        "(SELECT d.details->'keywords' FROM title_details d WHERE d.provider='tmdb' AND d.entity='{entity}' AND d.provider_id={external_ids}->'tmdb:{entity}'->>'id')"
    )
}

pub(crate) async fn load(
    state: &AppState,
    entity: &str,
    title: &Value,
) -> ApiResult<Option<TitleDetails>> {
    let id = title["external_ids"][format!("tmdb:{entity}")]["id"].as_str();
    let stored: Option<Option<sqlx::types::Json<TitleDetails>>> = sqlx::query_scalar(
        "SELECT details FROM title_details WHERE provider='tmdb' AND entity=$1 AND provider_id=$2",
    )
    .bind(entity)
    .bind(id)
    .fetch_optional(&state.db)
    .await?;
    let ratings = super::ratings::load(state, entity, title).await?;
    let stored = stored.flatten().map(|details| details.0);
    if stored.is_none() && ratings.is_empty() {
        return Ok(None);
    }
    Ok(Some(stored.unwrap_or_default().rated(ratings)))
}

async fn integration(state: &AppState) -> Result<Option<Integration>> {
    Ok(sqlx::query_as("SELECT id,kind,base_url,encrypted_secret,options FROM integrations WHERE kind='tmdb' AND enabled ORDER BY name,id LIMIT 1")
        .fetch_optional(&state.db)
        .await?)
}

#[derive(Default)]
struct Fetched {
    details: Option<TitleDetails>,
    collection: Option<String>,
    names: Vec<String>,
}

pub(crate) fn facts(entity: &str) -> &'static str {
    if entity == "movie" {
        "credits,keywords,release_dates,videos"
    } else {
        "aggregate_credits,keywords,content_ratings,videos"
    }
}

async fn fetch(
    state: &AppState,
    integration: &Integration,
    entity: &str,
    id: &str,
) -> ApiResult<Fetched> {
    let value = super::discover::tmdb_get(
        state,
        integration,
        &format!("/3/{entity}/{id}"),
        &[
            ("language", "en-US".to_owned()),
            (
                "append_to_response",
                format!("{},alternative_titles,translations", facts(entity)),
            ),
        ],
    )
    .await?;
    let details = (decode::matches(id, &value) && value["adult"] != true)
        .then(|| decode::decode(entity, &value));
    let collection = details
        .as_ref()
        .and(value["belongs_to_collection"]["id"].as_u64())
        .filter(|id| (1..=9_999_999_999).contains(id))
        .map(|id| id.to_string());
    let names = if details.is_some() {
        names::known(entity, &value)
    } else {
        Vec::new()
    };
    Ok(Fetched {
        details,
        collection,
        names,
    })
}

async fn store(state: &AppState, entity: &str, id: &str, fetched: Fetched) -> Result<()> {
    let mut tx = state.db.begin().await?;
    sqlx::query("INSERT INTO title_details(provider,entity,provider_id,details,collection_id,search_names,fetched_at) VALUES('tmdb',$1,$2,$3,$4,coalesce((SELECT string_agg(DISTINCT search_text(name),E'\\n') FROM unnest($5::text[]) AS name),''),now()) ON CONFLICT(provider,entity,provider_id) DO UPDATE SET details=excluded.details,collection_id=excluded.collection_id,search_names=excluded.search_names,fetched_at=excluded.fetched_at")
        .bind(entity)
        .bind(id)
        .bind(fetched.details.map(sqlx::types::Json))
        .bind(fetched.collection)
        .bind(fetched.names)
        .execute(&mut *tx)
        .await?;
    sqlx::query("DELETE FROM title_people WHERE entity=$1 AND provider_id=$2")
        .bind(entity)
        .bind(id)
        .execute(&mut *tx)
        .await?;
    sqlx::query("INSERT INTO title_people(entity,provider_id,position,name,search_name,role,profile) SELECT d.entity,d.provider_id,person.position,person.value->>'name',search_text(person.value->>'name'),person.value->>'role',person.value->>'profile' FROM title_details d CROSS JOIN LATERAL jsonb_array_elements((d.details->'cast') || (d.details->'crew')) WITH ORDINALITY AS person(value,position) WHERE d.provider='tmdb' AND d.entity=$1 AND d.provider_id=$2")
        .bind(entity)
        .bind(id)
        .execute(&mut *tx)
        .await?;
    tx.commit().await?;
    Ok(())
}

pub(crate) async fn refresh_request(state: &AppState, request: Uuid) -> Result<()> {
    let stale: Option<(String, String)> = sqlx::query_as(
        "SELECT split_part(r.provider,':',2),r.external_id FROM requests r WHERE r.id=$1 AND r.provider IN ('tmdb:movie','tmdb:tv') AND r.external_id ~ '^[1-9][0-9]{0,9}$' AND NOT EXISTS(SELECT 1 FROM title_details d WHERE d.provider='tmdb' AND d.entity=split_part(r.provider,':',2) AND d.provider_id=r.external_id AND d.fetched_at>now()-make_interval(days=>$2))",
    )
    .bind(request)
    .bind(REQUEST_REFRESH_DAYS)
    .fetch_optional(&state.db)
    .await?;
    let (Some((entity, id)), Some(integration)) = (stale, integration(state).await?) else {
        return Ok(());
    };
    match fetch(state, &integration, &entity, &id).await {
        Ok(fetched) => store(state, &entity, &id, fetched).await,
        Err(ApiError(_, "provider_entity_unavailable" | "invalid_provider_response")) => {
            store(state, &entity, &id, Fetched::default()).await
        }
        Err(error) => anyhow::bail!(error.1),
    }
}

pub(crate) async fn refresh_library(state: &AppState, library: Uuid) -> Result<Option<Duration>> {
    let available: Option<bool> = sqlx::query_scalar("SELECT available FROM libraries WHERE id=$1")
        .bind(library)
        .fetch_optional(&state.db)
        .await?;
    if available != Some(true) {
        return Ok(None);
    }
    let matching = super::matching::refresh_library(state, library).await?;
    let Some(integration) = integration(state).await? else {
        let ratings = super::ratings::refresh_library(state, library).await?;
        return Ok(matching.or(ratings).or(Some(Duration::from_secs(86400))));
    };
    let pending: Vec<(String, String)> = sqlx::query_as(
        "SELECT DISTINCT t.entity,t.provider_id FROM (
            SELECT 'movie' AS entity,w.external_ids->'tmdb:movie'->>'id' AS provider_id FROM movie_works w WHERE w.library_id=$1 AND EXISTS(SELECT 1 FROM movie_items m WHERE m.movie_id=w.id)
            UNION ALL
            SELECT 'tv',s.external_ids->'tmdb:tv'->>'id' FROM tv_series s WHERE s.library_id=$1
        ) t
        WHERE t.provider_id ~ '^[1-9][0-9]{0,9}$' AND NOT EXISTS(SELECT 1 FROM title_details d WHERE d.provider='tmdb' AND d.entity=t.entity AND d.provider_id=t.provider_id AND d.fetched_at>now()-make_interval(days=>$2))
        ORDER BY t.entity,t.provider_id LIMIT $3",
    )
    .bind(library)
    .bind(REFRESH_DAYS)
    .bind(BATCH)
    .fetch_all(&state.db)
    .await?;
    for (entity, id) in &pending {
        match fetch(state, &integration, entity, id).await {
            Ok(fetched) => store(state, entity, id, fetched).await?,
            Err(ApiError(_, "provider_entity_unavailable" | "invalid_provider_response")) => {
                store(state, entity, id, Fetched::default()).await?
            }
            Err(ApiError(_, "provider_rate_limited" | "provider_cooling_down")) => {
                return Ok(Some(Duration::from_secs(30)));
            }
            Err(error) => anyhow::bail!(error.1),
        }
    }
    let franchises =
        crate::franchises::refresh::refresh_library(state, &integration, library).await?;
    let ratings = super::ratings::refresh_library(state, library).await?;
    Ok((pending.len() as i64 == BATCH)
        .then_some(Duration::from_secs(1))
        .or(franchises)
        .or(matching)
        .or(ratings)
        .or(Some(Duration::from_secs(86400))))
}
