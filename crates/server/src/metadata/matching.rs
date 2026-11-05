mod providers;
mod selection;

use crate::{
    AppState,
    artwork::models::{ArtworkKind, Target},
    error::{ApiError, ApiResult},
    integrations::Integration,
};
use serde_json::{Value, json};
use std::time::Duration;
use uuid::Uuid;

#[derive(sqlx::FromRow)]
struct Title {
    entity: String,
    id: Uuid,
    title: String,
    year: Option<i32>,
    external_ids: Value,
}

pub(crate) fn valid_tmdb(id: &str) -> bool {
    id.parse::<u32>()
        .is_ok_and(|number| number > 0 && number.to_string() == id && number <= i32::MAX as u32)
}

async fn integration(state: &AppState, kind: &str) -> Result<Option<Integration>, sqlx::Error> {
    sqlx::query_as("SELECT id,kind,base_url,encrypted_secret,options FROM integrations WHERE kind=$1 AND enabled ORDER BY name,id LIMIT 1")
        .bind(kind).fetch_optional(&state.db).await
}

async fn resolve(
    state: &AppState,
    title: &Title,
    tmdb: Option<&Integration>,
    omdb: Option<&Integration>,
) -> ApiResult<Value> {
    let mut ids = title.external_ids.clone();
    let tmdb_key = format!("tmdb:{}", title.entity);
    let imdb_key = format!("imdb:{}", title.entity);
    let mut tmdb_id = ids[&tmdb_key]["id"]
        .as_str()
        .filter(|id| valid_tmdb(id))
        .map(str::to_owned);
    let mut imdb_id = ids[&imdb_key]["id"]
        .as_str()
        .filter(|id| super::ratings::valid_imdb(id))
        .map(str::to_owned);
    if tmdb_id.is_none()
        && let Some(provider) = tmdb
    {
        tmdb_id = providers::tmdb_search(
            state,
            provider,
            &title.entity,
            &title.title,
            title.year,
            imdb_id.as_deref(),
        )
        .await?;
    }
    if imdb_id.is_none()
        && let (Some(provider), Some(id)) = (tmdb, tmdb_id.as_deref())
    {
        imdb_id = providers::imdb_from_tmdb(state, provider, &title.entity, id).await?;
    }
    if imdb_id.is_none()
        && let Some(provider) = omdb
    {
        imdb_id = providers::omdb_search(state, provider, &title.entity, &title.title, title.year)
            .await?;
        if tmdb_id.is_none()
            && let (Some(provider), Some(imdb)) = (tmdb, imdb_id.as_deref())
        {
            tmdb_id = providers::tmdb_search(
                state,
                provider,
                &title.entity,
                &title.title,
                title.year,
                Some(imdb),
            )
            .await?;
        }
    }
    if let Some(id) = tmdb_id.filter(|id| valid_tmdb(id)) {
        ids[tmdb_key] = json!({"entity":title.entity,"id":id});
    }
    if let Some(id) = imdb_id {
        ids[imdb_key] = json!({"entity":title.entity,"id":id});
    }
    Ok(ids)
}

pub(crate) async fn refresh_library(
    state: &AppState,
    library: Uuid,
) -> anyhow::Result<Option<Duration>> {
    let tmdb = integration(state, "tmdb").await?;
    let omdb = integration(state, "omdb").await?;
    if tmdb.is_none() && omdb.is_none() {
        return Ok(None);
    }
    let configuration = json!([
        tmdb.as_ref().map(Integration::configuration_signature),
        omdb.as_ref().map(Integration::configuration_signature)
    ])
    .to_string();
    let pending:Vec<Title>=sqlx::query_as(
        "SELECT t.entity,t.id,t.title,t.year,t.external_ids FROM (
            SELECT 'movie' AS entity,w.id,w.title,w.year,w.external_ids FROM movie_works w JOIN libraries l ON l.id=w.library_id WHERE w.library_id=$1 AND l.available AND NOT l.protected AND EXISTS(SELECT 1 FROM movie_items m WHERE m.movie_id=w.id)
            UNION ALL
            SELECT 'tv',s.id,s.title,(SELECT min((i.metadata->>'year')::int) FROM tv_episodes e JOIN tv_episode_items m ON m.episode_id=e.id JOIN items i ON i.id=m.item_id WHERE e.series_id=s.id AND i.metadata->>'year' ~ '^[0-9]{4}$'),s.external_ids FROM tv_series s JOIN libraries l ON l.id=s.library_id WHERE s.library_id=$1 AND l.available AND NOT l.protected
        ) t WHERE (($2 AND NOT coalesce(t.external_ids->('tmdb:'||t.entity)->>'id' ~ '^[1-9][0-9]{0,9}$',false)) OR (($2 OR $3) AND NOT coalesce(t.external_ids->('imdb:'||t.entity)->>'id' ~ '^tt[0-9]{7,10}$',false)))
        AND NOT EXISTS(SELECT 1 FROM title_match_attempts a WHERE a.entity=t.entity AND a.title_id=t.id AND a.fingerprint=md5(jsonb_build_array(t.title,t.year,t.external_ids,$4::text)::text) AND a.checked_at>now()-interval '7 days')
        ORDER BY t.entity,t.id LIMIT 25")
        .bind(library).bind(tmdb.is_some()).bind(omdb.is_some()).bind(&configuration).fetch_all(&state.db).await?;
    for title in &pending {
        let ids = match resolve(state, title, tmdb.as_ref(), omdb.as_ref()).await {
            Ok(ids) => ids,
            Err(ApiError(_, "provider_rate_limited" | "provider_cooling_down")) => {
                return Ok(Some(Duration::from_secs(60)));
            }
            Err(error) => anyhow::bail!(error.1),
        };
        let table = if title.entity == "movie" {
            "movie_works"
        } else {
            "tv_series"
        };
        let release_year = if title.entity == "movie" {
            "t.year"
        } else {
            "(SELECT min((i.metadata->>'year')::int) FROM tv_episodes e JOIN tv_episode_items m ON m.episode_id=e.id JOIN items i ON i.id=m.item_id WHERE e.series_id=t.id AND i.metadata->>'year' ~ '^[0-9]{4}$')"
        };
        let query = format!(
            "SELECT t.title,t.external_ids,{release_year} FROM {table} t JOIN libraries l ON l.id=t.library_id WHERE t.id=$1 AND l.available AND NOT l.protected FOR UPDATE OF t FOR SHARE OF l"
        );
        let mut tx = state.db.begin().await?;
        let current: Option<(String, Value, Option<i32>)> =
            sqlx::query_as(sqlx::AssertSqlSafe(query))
                .bind(title.id)
                .fetch_optional(&mut *tx)
                .await?;
        if current.as_ref().is_none_or(|(name, current, year)| {
            name != &title.title || current != &title.external_ids || year != &title.year
        }) {
            continue;
        }
        for provider in [tmdb.as_ref(), omdb.as_ref()].into_iter().flatten() {
            provider
                .verify_configuration(&mut tx)
                .await
                .map_err(|error| anyhow::anyhow!(error.1))?;
        }
        let query = format!("UPDATE {table} SET external_ids=$2 WHERE id=$1");
        sqlx::query(sqlx::AssertSqlSafe(query))
            .bind(title.id)
            .bind(&ids)
            .execute(&mut *tx)
            .await?;
        sqlx::query("INSERT INTO title_match_attempts(entity,title_id,fingerprint) VALUES($1,$2,md5(jsonb_build_array($3::text,$4::int,$5::jsonb,$6::text)::text)) ON CONFLICT(entity,title_id) DO UPDATE SET fingerprint=excluded.fingerprint,checked_at=now()")
            .bind(&title.entity).bind(title.id).bind(&title.title).bind(title.year).bind(&ids).bind(&configuration).execute(&mut *tx).await?;
        if title.entity == "movie" {
            sqlx::query("UPDATE movie_metadata_links SET tmdb_id=coalesce(tmdb_id,$2),imdb_id=coalesce(imdb_id,$3) WHERE movie_id=$1")
                .bind(title.id).bind(ids["tmdb:movie"]["id"].as_str()).bind(ids["imdb:movie"]["id"].as_str()).execute(&mut *tx).await?;
        }
        tx.commit().await?;
        if ids != title.external_ids {
            crate::artwork::automatic::enqueue(
                state,
                Target {
                    kind: if title.entity == "movie" {
                        ArtworkKind::Movie
                    } else {
                        ArtworkKind::Series
                    },
                    id: title.id,
                },
            )
            .await?;
        }
    }
    Ok((pending.len() == 25).then_some(Duration::from_secs(1)))
}

pub(crate) async fn restore_movie_links(
    tx: &mut sqlx::Transaction<'_, sqlx::Postgres>,
    movie: Uuid,
) -> Result<(), sqlx::Error> {
    sqlx::query("UPDATE movie_works w SET external_ids=(w.external_ids-'tmdb:movie'-'imdb:movie') || jsonb_strip_nulls(jsonb_build_object('tmdb:movie',CASE WHEN m.tmdb_id IS NOT NULL THEN jsonb_build_object('entity','movie','id',m.tmdb_id) END,'imdb:movie',CASE WHEN m.imdb_id IS NOT NULL THEN jsonb_build_object('entity','movie','id',m.imdb_id) END)) FROM movie_metadata_links m WHERE w.id=$1 AND m.movie_id=w.id")
        .bind(movie).execute(&mut **tx).await?;
    Ok(())
}
