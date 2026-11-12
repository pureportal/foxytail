use super::{curated::split_key, resolve::touched_universes};
use crate::{
    AppState, error::ApiError, integrations::Integration,
    metadata::discover::images::valid_image_file,
};
use anyhow::Result;
use chrono::NaiveDate;
use serde_json::Value;
use std::{collections::HashSet, time::Duration};
use uuid::Uuid;

const BATCH: usize = 25;
const REFRESH_DAYS: i32 = 30;
const PART_LIMIT: usize = 100;

struct Title {
    entity: &'static str,
    id: String,
    title: Option<String>,
    release_date: Option<NaiveDate>,
    overview: Option<String>,
    poster: Option<String>,
    backdrop: Option<String>,
}

fn text(value: &Value, limit: usize) -> Option<String> {
    let text = value.as_str()?.trim();
    (!text.is_empty()
        && text.len() <= limit
        && !text
            .chars()
            .any(|c| c.is_control() && c != '\n' && c != '\r'))
    .then(|| text.to_owned())
}

fn image(value: &Value) -> Option<String> {
    value
        .as_str()?
        .strip_prefix('/')
        .filter(|file| valid_image_file(file))
        .map(str::to_owned)
}

fn provider_id(value: &Value) -> Option<String> {
    value
        .as_u64()
        .filter(|id| (1..=9_999_999_999).contains(id))
        .map(|id| id.to_string())
}

fn title(entity: &'static str, value: &Value) -> Option<Title> {
    if value["adult"] == true {
        return None;
    }
    let movie = entity == "movie";
    Some(Title {
        entity,
        id: provider_id(&value["id"])?,
        title: Some(text(&value[if movie { "title" } else { "name" }], 300)?),
        release_date: value[if movie {
            "release_date"
        } else {
            "first_air_date"
        }]
        .as_str()
        .and_then(|date| NaiveDate::parse_from_str(date, "%Y-%m-%d").ok()),
        overview: text(&value["overview"], 4000),
        poster: image(&value["poster_path"]),
        backdrop: image(&value["backdrop_path"]),
    })
}

async fn store_title(state: &AppState, title: &Title) -> Result<()> {
    sqlx::query("INSERT INTO tmdb_titles(entity,provider_id,title,release_date,overview,poster,backdrop,fetched_at) VALUES($1,$2,$3,$4,$5,$6,$7,now()) ON CONFLICT(entity,provider_id) DO UPDATE SET title=excluded.title,release_date=excluded.release_date,overview=excluded.overview,poster=excluded.poster,backdrop=excluded.backdrop,fetched_at=excluded.fetched_at")
        .bind(title.entity)
        .bind(&title.id)
        .bind(&title.title)
        .bind(title.release_date)
        .bind(&title.overview)
        .bind(&title.poster)
        .bind(&title.backdrop)
        .execute(&state.db)
        .await?;
    Ok(())
}

async fn store_collection(state: &AppState, id: &str, value: Option<&Value>) -> Result<()> {
    let value = value.filter(|value| provider_id(&value["id"]).as_deref() == Some(id));
    let parts: Vec<Title> = value
        .and_then(|value| value["parts"].as_array())
        .into_iter()
        .flatten()
        .filter_map(|part| title("movie", part))
        .take(PART_LIMIT)
        .collect();
    let name = value.and_then(|value| text(&value["name"], 300));
    let field = |name: &str| value.map_or(&Value::Null, |value| &value[name]);
    sqlx::query("INSERT INTO tmdb_collections(provider_id,name,overview,poster,backdrop,parts,fetched_at) VALUES($1,$2,$3,$4,$5,$6,now()) ON CONFLICT(provider_id) DO UPDATE SET name=excluded.name,overview=excluded.overview,poster=excluded.poster,backdrop=excluded.backdrop,parts=excluded.parts,fetched_at=excluded.fetched_at")
        .bind(id)
        .bind(&name)
        .bind(text(field("overview"), 4000))
        .bind(image(field("poster_path")))
        .bind(image(field("backdrop_path")))
        .bind(parts.iter().map(|part| format!("movie:{}", part.id)).collect::<Vec<_>>())
        .execute(&state.db)
        .await?;
    for part in &parts {
        store_title(state, part).await?;
    }
    Ok(())
}

enum Fetched {
    Value(Value),
    Missing,
    Later,
}

async fn fetch(state: &AppState, integration: &Integration, path: &str) -> Result<Fetched> {
    match crate::metadata::discover::tmdb_get(
        state,
        integration,
        path,
        &[("language", "en-US".to_owned())],
    )
    .await
    {
        Ok(value) => Ok(Fetched::Value(value)),
        Err(ApiError(_, "provider_entity_unavailable" | "invalid_provider_response")) => {
            Ok(Fetched::Missing)
        }
        Err(ApiError(_, "provider_rate_limited" | "provider_cooling_down")) => Ok(Fetched::Later),
        Err(error) => anyhow::bail!(error.1),
    }
}

pub(crate) async fn refresh_library(
    state: &AppState,
    integration: &Integration,
    library: Uuid,
) -> Result<Option<Duration>> {
    let keys: HashSet<String> = sqlx::query_scalar(
        "SELECT 'movie:'||(w.external_ids->'tmdb:movie'->>'id') FROM movie_works w WHERE w.library_id=$1 AND w.external_ids->'tmdb:movie'->>'id' IS NOT NULL AND EXISTS(SELECT 1 FROM movie_items m WHERE m.movie_id=w.id)
         UNION SELECT 'tv:'||(s.external_ids->'tmdb:tv'->>'id') FROM tv_series s WHERE s.library_id=$1 AND s.external_ids->'tmdb:tv'->>'id' IS NOT NULL",
    )
    .bind(library)
    .fetch_all(&state.db)
    .await?
    .into_iter()
    .collect();
    let movies: Vec<&str> = keys
        .iter()
        .filter_map(|key| key.strip_prefix("movie:"))
        .collect();
    let collections: HashSet<String> = sqlx::query_scalar("SELECT DISTINCT collection_id FROM title_details WHERE provider='tmdb' AND entity='movie' AND collection_id IS NOT NULL AND provider_id=ANY($1)")
        .bind(&movies)
        .fetch_all(&state.db)
        .await?
        .into_iter()
        .collect();
    let universes = touched_universes(|key| keys.contains(key), &collections);
    let wanted_collections: Vec<&str> = collections
        .iter()
        .map(String::as_str)
        .chain(
            universes
                .iter()
                .flat_map(|universe| universe.collections.iter().map(String::as_str)),
        )
        .collect();
    let stale_collections: Vec<String> = sqlx::query_scalar("SELECT DISTINCT id FROM unnest($1::text[]) id WHERE NOT EXISTS(SELECT 1 FROM tmdb_collections c WHERE c.provider_id=id AND c.fetched_at>now()-make_interval(days=>$2)) ORDER BY id LIMIT $3")
        .bind(&wanted_collections)
        .bind(REFRESH_DAYS)
        .bind(BATCH as i64)
        .fetch_all(&state.db)
        .await?;
    for id in &stale_collections {
        match fetch(state, integration, &format!("/3/collection/{id}")).await? {
            Fetched::Value(value) => store_collection(state, id, Some(&value)).await?,
            Fetched::Missing => store_collection(state, id, None).await?,
            Fetched::Later => return Ok(Some(Duration::from_secs(30))),
        }
    }
    let wanted_titles: Vec<&str> = universes
        .iter()
        .flat_map(|universe| universe.titles())
        .collect();
    let stale_titles: Vec<String> = sqlx::query_scalar("SELECT DISTINCT key FROM unnest($1::text[]) key WHERE NOT EXISTS(SELECT 1 FROM tmdb_titles t WHERE t.entity||':'||t.provider_id=key AND t.fetched_at>now()-make_interval(days=>$2)) ORDER BY key LIMIT $3")
        .bind(&wanted_titles)
        .bind(REFRESH_DAYS)
        .bind((BATCH - stale_collections.len()) as i64)
        .fetch_all(&state.db)
        .await?;
    for key in &stale_titles {
        let Some((entity, id)) = split_key(key) else {
            continue;
        };
        let entity = if entity == "movie" { "movie" } else { "tv" };
        let stored = match fetch(state, integration, &format!("/3/{entity}/{id}")).await? {
            Fetched::Value(value) => title(entity, &value).filter(|title| title.id == id),
            Fetched::Missing => None,
            Fetched::Later => return Ok(Some(Duration::from_secs(30))),
        };
        store_title(
            state,
            &stored.unwrap_or(Title {
                entity,
                id: id.to_owned(),
                title: None,
                release_date: None,
                overview: None,
                poster: None,
                backdrop: None,
            }),
        )
        .await?;
    }
    Ok((stale_collections.len() + stale_titles.len() == BATCH).then_some(Duration::from_secs(1)))
}
