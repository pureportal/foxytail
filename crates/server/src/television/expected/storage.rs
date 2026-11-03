use super::{ExpectedEpisode, validate};
use anyhow::{Result, ensure};
use serde_json::{Value, json};
use sqlx::{Postgres, Transaction};
use std::collections::{HashMap, HashSet};
use uuid::Uuid;

#[derive(sqlx::FromRow)]
struct Coordinates {
    id: Uuid,
    season_id: Option<Uuid>,
    number: Option<i32>,
    absolute_number: Option<i32>,
}

pub async fn apply(
    tx: &mut Transaction<'_, Postgres>,
    series: Uuid,
    library: Uuid,
    source: &str,
    episodes: &[ExpectedEpisode],
) -> Result<()> {
    validate(episodes)?;
    let payload = json!(episodes);
    let fingerprint = crate::security::digest(&payload.to_string());
    let previous:Option<(String,Value)>=sqlx::query_as("SELECT fingerprint,payload FROM tv_expected_catalogs WHERE series_id=$1 AND source_key=$2 FOR UPDATE").bind(series).bind(source).fetch_optional(&mut **tx).await?;
    if previous
        .as_ref()
        .is_some_and(|(old, _)| old == &fingerprint)
    {
        return Ok(());
    }
    let season_numbers: Vec<_> = episodes
        .iter()
        .filter_map(|e| e.season.map(|n| n as i32))
        .collect::<HashSet<_>>()
        .into_iter()
        .collect();
    let seasons:Vec<(Uuid,i32)>=sqlx::query_as("INSERT INTO tv_seasons(id,library_id,series_id,number) SELECT gen_random_uuid(),$1,$2,u.number FROM UNNEST($3::integer[]) AS u(number) ON CONFLICT(series_id,number) DO UPDATE SET number=EXCLUDED.number RETURNING id,number").bind(library).bind(series).bind(season_numbers).fetch_all(&mut **tx).await?;
    let seasons: HashMap<_, _> = seasons
        .into_iter()
        .map(|(id, number)| (number, id))
        .collect();
    let season_ids: Vec<_> = episodes
        .iter()
        .map(|episode| episode.season.map(|n| seasons[&(n as i32)]))
        .collect();
    let numbers: Vec<_> = episodes
        .iter()
        .map(|episode| episode.number.map(|n| n as i32))
        .collect();
    let absolute: Vec<_> = episodes
        .iter()
        .map(|episode| episode.absolute_number.map(|n| n as i32))
        .collect();
    let rows:Vec<Coordinates>=sqlx::query_as("SELECT e.id,e.season_id,e.number,e.absolute_number FROM tv_episodes e JOIN UNNEST($2::uuid[],$3::integer[]) AS u(season_id,number) ON e.season_id=u.season_id AND e.number=u.number WHERE e.series_id=$1 UNION SELECT id,season_id,number,absolute_number FROM tv_episodes WHERE series_id=$1 AND absolute_number=ANY($4::integer[])").bind(series).bind(&season_ids).bind(&numbers).bind(&absolute).fetch_all(&mut **tx).await?;
    let conventional: HashMap<_, _> = rows
        .iter()
        .filter_map(|row| Some(((row.season_id?, row.number?), row)))
        .collect();
    let absolutes: HashMap<_, _> = rows
        .iter()
        .filter_map(|row| row.absolute_number.map(|n| (n, row)))
        .collect();
    let mut ids = Vec::new();
    let mut used = HashSet::new();
    for ((season, number), absolute) in season_ids.iter().zip(&numbers).zip(&absolute) {
        let conventional = season
            .zip(*number)
            .and_then(|key| conventional.get(&key).copied());
        let by_absolute = absolute.and_then(|n| absolutes.get(&n).copied());
        ensure!(
            !conventional
                .zip(by_absolute)
                .is_some_and(|(a, b)| a.id != b.id),
            "Conflicting episode identities"
        );
        let existing = conventional.or(by_absolute);
        ensure!(
            !existing.is_some_and(|row| (season.is_some()
                && row.season_id.is_some()
                && (row.season_id != *season || row.number != *number))
                || (absolute.is_some()
                    && row.absolute_number.is_some()
                    && row.absolute_number != *absolute)),
            "Conflicting episode coordinates"
        );
        let id = existing.map(|row| row.id).unwrap_or_else(Uuid::new_v4);
        ensure!(used.insert(id), "Duplicate canonical episode");
        ids.push(id);
    }
    if let Some((_, previous)) = previous
        && source == "user"
    {
        sqlx::query("INSERT INTO tv_catalog_history(series_id,previous) VALUES($1,$2)")
            .bind(series)
            .bind(previous)
            .execute(&mut **tx)
            .await?;
    }
    sqlx::query("INSERT INTO tv_expected_catalogs(series_id,library_id,source_key,payload,fingerprint) VALUES($1,$2,$3,$4,$5) ON CONFLICT(series_id,source_key) DO UPDATE SET payload=$4,fingerprint=$5,revision=tv_expected_catalogs.revision+1").bind(series).bind(library).bind(source).bind(payload).bind(fingerprint).execute(&mut **tx).await?;
    sqlx::query("INSERT INTO tv_episodes(id,library_id,series_id,season_id,number,absolute_number) SELECT u.id,$1,$2,u.season_id,u.number,u.absolute_number FROM UNNEST($3::uuid[],$4::uuid[],$5::integer[],$6::integer[]) AS u(id,season_id,number,absolute_number) ON CONFLICT(id) DO UPDATE SET season_id=COALESCE(EXCLUDED.season_id,tv_episodes.season_id),number=COALESCE(EXCLUDED.number,tv_episodes.number),absolute_number=COALESCE(EXCLUDED.absolute_number,tv_episodes.absolute_number)").bind(library).bind(series).bind(&ids).bind(season_ids).bind(numbers).bind(absolute).execute(&mut **tx).await?;
    sqlx::query("DELETE FROM tv_episode_expectations WHERE series_id=$1 AND source_key=$2")
        .bind(series)
        .bind(source)
        .execute(&mut **tx)
        .await?;
    let titles: Vec<_> = episodes
        .iter()
        .map(|episode| episode.title.as_deref())
        .collect();
    let dates: Vec<_> = episodes.iter().map(|episode| episode.air_date).collect();
    sqlx::query("INSERT INTO tv_episode_expectations(series_id,library_id,source_key,episode_id,title,air_date) SELECT $1,$2,$3,u.id,u.title,u.air_date FROM UNNEST($4::uuid[],$5::text[],$6::date[]) AS u(id,title,air_date)").bind(series).bind(library).bind(source).bind(ids).bind(titles).bind(dates).execute(&mut **tx).await?;
    Ok(())
}
