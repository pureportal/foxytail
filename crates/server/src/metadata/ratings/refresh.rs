use super::{TitleRating, decode, decode_mdblist, imdb_sql, merge, valid_imdb};
use crate::{
    AppState,
    error::{ApiError, ApiResult},
    integrations::{self, Integration},
    metadata::{adapters, providers::Reference, transport},
};
use axum::http::StatusCode;
use serde_json::{Value, json};
use std::time::Duration;
use uuid::Uuid;

pub(super) async fn integration(
    state: &AppState,
    kind: &str,
) -> Result<Option<Integration>, sqlx::Error> {
    sqlx::query_as("SELECT id,kind,base_url,encrypted_secret,options FROM integrations WHERE kind=$1 AND enabled ORDER BY name,id LIMIT 1")
        .bind(kind).fetch_optional(&state.db).await
}

async fn request(
    state: &AppState,
    integration: &Integration,
    entity: &str,
    id: &str,
) -> ApiResult<reqwest::Response> {
    transport::wait_for_slot(state, integration).await?;
    let (client, url) = integrations::client(&integration.base_url, false)
        .await
        .map_err(|_| ApiError(StatusCode::BAD_GATEWAY, "provider_unavailable"))?;
    let provider = adapters::resolve(&integration.kind)
        .ok_or(ApiError(StatusCode::BAD_REQUEST, "invalid_integration"))?;
    let credential = adapters::credential(state, integration, provider)?;
    let request = provider.fetch(
        adapters::RequestContext {
            client: &client,
            url,
            credential: &credential,
            options: &integration.options,
        },
        &Reference {
            entity: entity.into(),
            id: id.into(),
            locale: "en".into(),
        },
    )?;
    request
        .send()
        .await
        .map_err(|_| ApiError(StatusCode::BAD_GATEWAY, "provider_unavailable"))
}

async fn fetch_mdblist(
    state: &AppState,
    integration: &Integration,
    entity: &str,
    id: &str,
) -> ApiResult<Option<Vec<TitleRating>>> {
    let response = request(state, integration, entity, id).await?;
    match response.status() {
        reqwest::StatusCode::UNAUTHORIZED | reqwest::StatusCode::FORBIDDEN => {
            return Err(ApiError(
                StatusCode::BAD_GATEWAY,
                "provider_credentials_rejected",
            ));
        }
        reqwest::StatusCode::NOT_FOUND => return Ok(None),
        _ => {}
    }
    transport::check_response(state, integration, &response).await?;
    let value = integrations::response_json(response)
        .await
        .map_err(|_| ApiError(StatusCode::BAD_GATEWAY, "invalid_provider_response"))?;
    if !value["ratings"].is_array() {
        return Err(ApiError(
            StatusCode::BAD_GATEWAY,
            "invalid_provider_response",
        ));
    }
    transport::success(state, integration).await?;
    Ok(Some(decode_mdblist(&value)))
}

async fn fetch_omdb(
    state: &AppState,
    integration: &Integration,
    entity: &str,
    id: &str,
) -> ApiResult<Option<Vec<TitleRating>>> {
    let response = request(state, integration, entity, id).await?;
    transport::check_response(state, integration, &response).await?;
    let value = integrations::response_json(response)
        .await
        .map_err(|_| ApiError(StatusCode::BAD_GATEWAY, "invalid_provider_response"))?;
    if value["Response"] == "False" {
        return match value["Error"].as_str() {
            Some("Movie not found!" | "Series not found!") => Ok(None),
            Some("Invalid API key!" | "No API key provided.") => Err(ApiError(
                StatusCode::BAD_GATEWAY,
                "provider_credentials_rejected",
            )),
            Some("Request limit reached!") => Err(ApiError(
                StatusCode::TOO_MANY_REQUESTS,
                "provider_rate_limited",
            )),
            _ => Err(ApiError(StatusCode::BAD_GATEWAY, "provider_unavailable")),
        };
    }
    if value["Response"] != "True"
        || value["imdbID"] != id
        || value["Type"] != if entity == "movie" { "movie" } else { "series" }
    {
        return Err(ApiError(
            StatusCode::BAD_GATEWAY,
            "invalid_provider_response",
        ));
    }
    transport::success(state, integration).await?;
    Ok(Some(decode(&value)))
}

async fn lookup_imdb(
    state: &AppState,
    tmdb: &Integration,
    entity: &str,
    id: &str,
) -> ApiResult<Option<String>> {
    let value = match crate::metadata::discover::tmdb_get(
        state,
        tmdb,
        &format!("/3/{entity}/{id}/external_ids"),
        &[],
    )
    .await
    {
        Ok(value) => value,
        Err(ApiError(_, "provider_entity_unavailable")) => Value::Null,
        Err(error) => return Err(error),
    };
    let imdb = value["imdb_id"]
        .as_str()
        .filter(|id| valid_imdb(id))
        .map(str::to_owned);
    sqlx::query("INSERT INTO title_imdb_ids(entity,tmdb_id,imdb_id) VALUES($1,$2,$3) ON CONFLICT(entity,tmdb_id) DO UPDATE SET imdb_id=excluded.imdb_id,fetched_at=now()")
        .bind(entity).bind(id).bind(&imdb).execute(&state.db).await?;
    Ok(imdb)
}

async fn fetch(
    state: &AppState,
    omdb: Option<&Integration>,
    mdblist: Option<&Integration>,
    entity: &str,
    id: &str,
) -> ApiResult<Vec<TitleRating>> {
    let primary = match omdb {
        Some(omdb) => fetch_omdb(state, omdb, entity, id)
            .await?
            .unwrap_or_default(),
        None => Vec::new(),
    };
    let extra = match mdblist {
        Some(mdblist) => fetch_mdblist(state, mdblist, entity, id)
            .await?
            .unwrap_or_default(),
        None => Vec::new(),
    };
    let ratings = merge(primary, extra);
    store(state, entity, id, &ratings).await?;
    Ok(ratings)
}

pub(crate) async fn provider_ratings(
    state: &AppState,
    entity: &str,
    tmdb_id: &str,
) -> ApiResult<Vec<TitleRating>> {
    let omdb = integration(state, "omdb").await?;
    let mdblist = integration(state, "mdblist").await?;
    if omdb.is_none() && mdblist.is_none() {
        return Ok(Vec::new());
    }
    let known: Option<Option<String>> = sqlx::query_scalar("SELECT imdb_id FROM title_imdb_ids WHERE entity=$1 AND tmdb_id=$2 AND fetched_at>now()-interval '30 days'")
        .bind(entity)
        .bind(tmdb_id)
        .fetch_optional(&state.db)
        .await?;
    let imdb = match known {
        Some(imdb) => imdb,
        None => match integration(state, "tmdb").await? {
            Some(tmdb) => lookup_imdb(state, &tmdb, entity, tmdb_id).await?,
            None => None,
        },
    };
    let Some(imdb) = imdb.filter(|id| valid_imdb(id)) else {
        return Ok(Vec::new());
    };
    let cached: Option<sqlx::types::Json<Vec<TitleRating>>> = sqlx::query_scalar("SELECT ratings FROM title_ratings WHERE entity=$1 AND imdb_id=$2 AND fetched_at>now()-interval '30 days'")
        .bind(entity)
        .bind(&imdb)
        .fetch_optional(&state.db)
        .await?;
    match cached {
        Some(ratings) => Ok(ratings.0),
        None => fetch(state, omdb.as_ref(), mdblist.as_ref(), entity, &imdb).await,
    }
}

pub(super) async fn store(
    state: &AppState,
    entity: &str,
    id: &str,
    ratings: &[TitleRating],
) -> ApiResult<()> {
    sqlx::query("INSERT INTO title_ratings(entity,imdb_id,ratings) VALUES($1,$2,$3) ON CONFLICT(entity,imdb_id) DO UPDATE SET ratings=excluded.ratings,fetched_at=now()")
        .bind(entity).bind(id).bind(json!(ratings)).execute(&state.db).await?;
    Ok(())
}

pub(crate) async fn refresh_library(
    state: &AppState,
    library: Uuid,
) -> anyhow::Result<Option<Duration>> {
    let omdb = integration(state, "omdb").await?;
    let mdblist = integration(state, "mdblist").await?;
    if omdb.is_none() && mdblist.is_none() {
        return Ok(None);
    }
    let tmdb = integration(state, "tmdb").await?;
    let movie_imdb = imdb_sql("movie", "t.external_ids", "t.id");
    let series_imdb = imdb_sql("tv", "t.external_ids", "t.id");
    let sql = format!("SELECT t.entity,t.external_ids,CASE WHEN t.entity='movie' THEN {movie_imdb} ELSE {series_imdb} END AS imdb_id FROM (
        SELECT 'movie' AS entity,w.id,w.external_ids FROM movie_works w JOIN libraries l ON l.id=w.library_id WHERE w.library_id=$1 AND l.available
        UNION ALL SELECT 'tv',s.id,s.external_ids FROM tv_series s JOIN libraries l ON l.id=s.library_id WHERE s.library_id=$1 AND l.available
    ) t WHERE
    (CASE WHEN t.entity='movie' THEN {movie_imdb} ELSE {series_imdb} END ~ '^tt[0-9]{{7,10}}$' AND NOT EXISTS(SELECT 1 FROM title_ratings r WHERE r.entity=t.entity AND r.imdb_id=CASE WHEN t.entity='movie' THEN {movie_imdb} ELSE {series_imdb} END AND r.fetched_at>now()-interval '30 days'))
    OR ($2 AND CASE WHEN t.entity='movie' THEN {movie_imdb} ELSE {series_imdb} END IS NULL AND t.external_ids->('tmdb:' || t.entity)->>'id' ~ '^[1-9][0-9]{{0,9}}$' AND NOT EXISTS(SELECT 1 FROM title_imdb_ids x WHERE x.entity=t.entity AND x.tmdb_id=t.external_ids->('tmdb:' || t.entity)->>'id' AND x.fetched_at>now()-interval '30 days'))
    ORDER BY t.entity,t.id LIMIT 25");
    let pending: Vec<(String, Value, Option<String>)> = sqlx::query_as(sqlx::AssertSqlSafe(sql))
        .bind(library)
        .bind(tmdb.is_some())
        .fetch_all(&state.db)
        .await?;
    for (entity, ids, imdb) in &pending {
        let result: ApiResult<()> = async {
            let mut imdb = imdb.clone();
            if imdb.is_none()
                && let (Some(tmdb), Some(id)) =
                    (&tmdb, ids[format!("tmdb:{entity}")]["id"].as_str())
            {
                imdb = lookup_imdb(state, tmdb, entity, id).await?;
            }
            if let Some(id) = imdb.filter(|id| valid_imdb(id)) {
                fetch(state, omdb.as_ref(), mdblist.as_ref(), entity, &id).await?;
            }
            Ok(())
        }
        .await;
        match result {
            Ok(()) => {}
            Err(ApiError(_, "provider_rate_limited" | "provider_cooling_down")) => {
                return Ok(Some(Duration::from_secs(60)));
            }
            Err(error) => anyhow::bail!(error.1),
        }
    }
    Ok((pending.len() == 25).then_some(Duration::from_secs(1)))
}

pub(crate) async fn enqueue_libraries(
    tx: &mut sqlx::Transaction<'_, sqlx::Postgres>,
) -> ApiResult<()> {
    sqlx::query("UPDATE title_ratings SET fetched_at='-infinity'")
        .execute(&mut **tx)
        .await?;
    let libraries: Vec<Uuid> = sqlx::query_scalar("SELECT id FROM libraries")
        .fetch_all(&mut **tx)
        .await?;
    for library in libraries {
        crate::jobs::enqueue_in(
            tx,
            "title_details",
            json!({"library_id":library}),
            format!("title-details:{library}"),
        )
        .await?;
    }
    Ok(())
}
