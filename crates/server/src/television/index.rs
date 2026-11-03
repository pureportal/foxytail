use super::numbering;
use anyhow::Result;
use serde_json::Value;
use sqlx::{Postgres, Transaction};
use uuid::Uuid;

#[derive(sqlx::FromRow)]
struct Source {
    library_id: Uuid,
    kind: String,
    metadata: Value,
    metadata_provenance: Value,
    external_ids: Value,
    anchor: Option<String>,
}
#[derive(sqlx::FromRow)]
struct Episode {
    id: Uuid,
    season_id: Option<Uuid>,
    number: Option<i32>,
    absolute_number: Option<i32>,
}

async fn remove_mapping(tx: &mut Transaction<'_, Postgres>, item: Uuid) -> Result<Vec<Uuid>> {
    Ok(sqlx::query_scalar("WITH removed AS (DELETE FROM tv_episode_items WHERE item_id=$1 RETURNING episode_id) SELECT DISTINCT e.series_id FROM removed r JOIN tv_episodes e ON e.id=r.episode_id").bind(item).fetch_all(&mut **tx).await?)
}

async fn refresh_titles(tx: &mut Transaction<'_, Postgres>, series: &[Uuid]) -> Result<()> {
    sqlx::query("UPDATE tv_series s SET (title,sort_title)=(SELECT i.metadata->>'series_title',lower(i.metadata->>'series_title') FROM tv_episodes e JOIN tv_episode_items m ON m.episode_id=e.id JOIN items i ON i.id=m.item_id WHERE e.series_id=s.id ORDER BY CASE WHEN i.metadata_provenance->'series_title'->>'source'='user' THEN 0 ELSE 1 END,i.updated_at DESC,i.id LIMIT 1) WHERE s.id=ANY($1) AND EXISTS(SELECT 1 FROM tv_episodes e JOIN tv_episode_items m ON m.episode_id=e.id WHERE e.series_id=s.id)").bind(series).execute(&mut **tx).await?;
    Ok(())
}

async fn review(tx: &mut Transaction<'_, Postgres>, item: Uuid, reason: &str) -> Result<()> {
    let series = remove_mapping(tx, item).await?;
    refresh_titles(tx, &series).await?;
    sqlx::query("INSERT INTO tv_match_reviews(item_id,reason) VALUES($1,$2) ON CONFLICT(item_id) DO UPDATE SET reason=$2").bind(item).bind(reason).execute(&mut **tx).await?;
    Ok(())
}

pub async fn sync(tx: &mut Transaction<'_, Postgres>, item: Uuid) -> Result<()> {
    let imported: bool = sqlx::query_scalar("SELECT EXISTS(SELECT 1 FROM catalog_imports c WHERE c.item_id=$1 AND c.series_id IS NOT NULL AND NOT EXISTS(SELECT 1 FROM media_files f WHERE f.item_id=c.item_id))")
        .bind(item).fetch_one(&mut **tx).await?;
    if imported {
        sqlx::query("UPDATE tv_series s SET title=i.title,sort_title=i.sort_title,external_ids=i.external_ids FROM catalog_imports c JOIN items i ON i.id=c.item_id WHERE c.item_id=$1 AND s.id=c.series_id AND NOT EXISTS(SELECT 1 FROM tv_episodes e JOIN tv_episode_items m ON m.episode_id=e.id WHERE e.series_id=s.id)")
            .bind(item).execute(&mut **tx).await?;
        return Ok(());
    }
    let source: Option<Source> = sqlx::query_as("SELECT i.library_id,i.kind,i.metadata,i.metadata_provenance,i.external_ids,(SELECT payload->'catalog'->>'series_anchor' FROM metadata_sources WHERE item_id=i.id AND source IN ('user','nfo','file') AND payload->'catalog'->>'series_anchor' IS NOT NULL ORDER BY CASE source WHEN 'user' THEN 0 WHEN 'nfo' THEN 1 ELSE 2 END LIMIT 1) AS anchor FROM items i JOIN libraries l ON l.id=i.library_id WHERE i.id=$1 AND i.kind IN ('series','anime') FOR UPDATE OF i").bind(item).fetch_optional(&mut **tx).await?;
    let Some(source) = source else {
        return Ok(());
    };
    let mut members = match numbering::members(&source.metadata) {
        Ok(value) => value,
        Err(_) => return review(tx, item, "invalid_metadata").await,
    };
    if members.is_empty() {
        return review(tx, item, "missing_numbering").await;
    }
    let details = match super::episode_metadata::from_item(&source.metadata) {
        Ok(value) => value,
        Err(_) => return review(tx, item, "invalid_metadata").await,
    };
    let cleared_absolute = source.metadata["absolute_episode_numbers"].is_null()
        && source.metadata_provenance["absolute_episode_numbers"]["source"] == "user";
    let cleared_conventional = ["season", "episode_numbers"].iter().any(|field| {
        source.metadata[*field].is_null() && source.metadata_provenance[*field]["source"] == "user"
    });
    for member in &mut members {
        if let Some(detail) = details.iter().find(|detail| {
            (member.number.is_some()
                && member.season == detail.season
                && member.number == detail.number)
                || (member.number.is_none()
                    && member.absolute_number.is_some()
                    && member.absolute_number == detail.absolute_number)
        }) {
            if !cleared_conventional {
                member.season = member.season.or(detail.season);
                member.number = member.number.or(detail.number);
            }
            if !cleared_absolute {
                member.absolute_number = member.absolute_number.or(detail.absolute_number);
            }
        }
    }
    if numbering::validate_members(&members).is_err() {
        return review(tx, item, "conflicting_numbering").await;
    }
    let metadata_source = if details.is_empty() {
        None
    } else {
        let Some(name) = source.metadata_provenance["episode_details"]["source"]
            .as_str()
            .filter(|name| matches!(*name, "file" | "provider" | "tags" | "nfo" | "user"))
        else {
            return review(tx, item, "invalid_metadata").await;
        };
        Some(name)
    };
    let Some(title) = source.metadata["series_title"]
        .as_str()
        .filter(|v| !v.trim().is_empty())
    else {
        return review(tx, item, "missing_series").await;
    };
    let ids: Vec<_> = source
        .external_ids
        .as_object()
        .into_iter()
        .flatten()
        .filter_map(|(namespace, value)| {
            let entity = value["entity"].as_str()?;
            let id = value["id"].as_str()?;
            (matches!(entity, "tv" | "anime")
                && namespace.ends_with(&format!(":{entity}"))
                && !id.is_empty()
                && id.len() <= 128)
                .then_some((namespace.clone(), id.to_owned()))
        })
        .collect();
    sqlx::query("SELECT pg_advisory_xact_lock(hashtextextended(current_schema() || ':television:' || $1,0))").bind(source.library_id.to_string()).execute(&mut **tx).await?;
    let mut existing = Vec::new();
    let mut references = ids.clone();
    if source.metadata["series_id"].is_null()
        && let Some(anchor) = &source.anchor
    {
        references.push(("local:directory".to_owned(), anchor.clone()));
    }
    for (namespace, id) in &references {
        if let Some(series) = sqlx::query_scalar::<_,Uuid>("SELECT series_id FROM tv_identifiers WHERE library_id=$1 AND namespace=$2 AND external_id=$3").bind(source.library_id).bind(namespace).bind(id).fetch_optional(&mut **tx).await?
            && !existing.contains(&series) { existing.push(series);
        }
    }
    if let Some(explicit) = source.metadata["series_id"].as_str() {
        let id = Uuid::parse_str(explicit)?;
        let exists: bool = sqlx::query_scalar(
            "SELECT EXISTS(SELECT 1 FROM tv_series WHERE id=$1 AND library_id=$2 AND kind=$3)",
        )
        .bind(id)
        .bind(source.library_id)
        .bind(&source.kind)
        .fetch_one(&mut **tx)
        .await?;
        if !exists {
            return review(tx, item, "conflicting_identity").await;
        }
        if !existing.contains(&id) {
            existing.push(id);
        }
    }
    if existing.len() > 1 {
        return review(tx, item, "conflicting_identity").await;
    }
    let key = ids
        .first()
        .map(|(namespace, id)| format!("{namespace}:{id}"))
        .or_else(|| {
            source
                .anchor
                .as_ref()
                .map(|anchor| format!("local:{anchor}"))
        });
    let series = if let Some(id) = existing.first() {
        *id
    } else if let Some(key) = key {
        sqlx::query_scalar("INSERT INTO tv_series(id,library_id,identity_key,title,sort_title,kind) VALUES($1,$2,$3,$4,lower($4),$5) ON CONFLICT(library_id,identity_key) DO UPDATE SET identity_key=$3 RETURNING id").bind(Uuid::new_v4()).bind(source.library_id).bind(key).bind(title).bind(&source.kind).fetch_one(&mut **tx).await?
    } else {
        return review(tx, item, "missing_series").await;
    };
    for (namespace, id) in &references {
        sqlx::query("INSERT INTO tv_identifiers(library_id,series_id,namespace,external_id) VALUES($1,$2,$3,$4) ON CONFLICT(library_id,namespace,external_id) DO NOTHING").bind(source.library_id).bind(series).bind(namespace).bind(id).execute(&mut **tx).await?;
    }
    let identifiers: serde_json::Map<String, Value> = ids
        .iter()
        .map(|(namespace, _)| (namespace.clone(), source.external_ids[namespace].clone()))
        .collect();
    sqlx::query("UPDATE tv_series SET external_ids=external_ids || $2 WHERE id=$1")
        .bind(series)
        .bind(Value::Object(identifiers))
        .execute(&mut **tx)
        .await?;
    let catalogs:Vec<Value>=sqlx::query_scalar("SELECT payload->'catalog' FROM metadata_sources s WHERE item_id=$1 AND source IN ('provider','user') AND payload->'catalog'->>'source' IS NOT NULL AND NOT EXISTS(SELECT 1 FROM tv_expected_catalogs c WHERE c.series_id=$2 AND c.source_key=s.payload->'catalog'->>'source' AND c.fingerprint=s.payload->'catalog'->>'fingerprint') ORDER BY source").bind(item).bind(series).fetch_all(&mut **tx).await?;
    for catalog in catalogs {
        let catalog_source = catalog["source"]
            .as_str()
            .filter(|key| key.starts_with("request:") && key.len() <= 80)
            .ok_or_else(|| anyhow::anyhow!("Invalid expected catalog source"))?;
        let episodes: Vec<super::expected::ExpectedEpisode> =
            serde_json::from_value(catalog["episodes"].clone())?;
        super::expected::apply(tx, series, source.library_id, catalog_source, &episodes).await?;
    }
    let numbers = members
        .iter()
        .filter_map(|member| member.season.map(|number| number as i32))
        .collect::<std::collections::BTreeSet<_>>()
        .into_iter()
        .collect::<Vec<_>>();
    let seasons:Vec<(i32,Uuid)> = sqlx::query_as("INSERT INTO tv_seasons(id,library_id,series_id,number) SELECT gen_random_uuid(),$1,$2,u.number FROM UNNEST($3::integer[]) AS u(number) ON CONFLICT(series_id,number) DO UPDATE SET number=EXCLUDED.number RETURNING number,id")
        .bind(source.library_id).bind(series).bind(numbers).fetch_all(&mut **tx).await?;
    let seasons = seasons
        .into_iter()
        .collect::<std::collections::HashMap<_, _>>();
    let mut mappings = Vec::new();
    for member in &members {
        let season = member.season.map(|number| seasons[&(number as i32)]);
        let number = member.number.map(|number| number as i32);
        let absolute = member.absolute_number.map(|number| number as i32);
        let rows: Vec<Episode> = sqlx::query_as("SELECT id,season_id,number,absolute_number FROM tv_episodes WHERE series_id=$1 AND ((season_id=$2 AND number=$3) OR absolute_number=$4)").bind(series).bind(season).bind(number).bind(absolute).fetch_all(&mut **tx).await?;
        if rows.len() > 1
            || rows.first().is_some_and(|row| {
                (season.is_some()
                    && row.season_id.is_some()
                    && (row.season_id != season || row.number != number))
                    || (absolute.is_some()
                        && row.absolute_number.is_some()
                        && row.absolute_number != absolute)
            })
        {
            return review(tx, item, "conflicting_numbering").await;
        }
        let episode = rows.first().map(|r| r.id).unwrap_or_else(Uuid::new_v4);
        let detail = details.iter().find(|detail| {
            (member.number.is_some()
                && member.season == detail.season
                && member.number == detail.number)
                || (member.number.is_none()
                    && member.absolute_number.is_some()
                    && member.absolute_number == detail.absolute_number)
        });
        if let Some(detail) = detail
            && super::episode_metadata::conflicting_identity(tx, episode, item, detail).await?
        {
            return review(tx, item, "conflicting_identity").await;
        }
        mappings.push((episode, season, number, absolute, detail));
    }
    let mut series_ids = remove_mapping(tx, item).await?;
    series_ids.push(series);
    for (episode, season, number, absolute, detail) in mappings {
        sqlx::query("INSERT INTO tv_episodes(id,library_id,series_id,season_id,number,absolute_number) VALUES($1,$2,$3,$4,$5,$6) ON CONFLICT(id) DO UPDATE SET season_id=COALESCE($4,tv_episodes.season_id),number=COALESCE($5,tv_episodes.number),absolute_number=COALESCE($6,tv_episodes.absolute_number)").bind(episode).bind(source.library_id).bind(series).bind(season).bind(number).bind(absolute).execute(&mut **tx).await?;
        sqlx::query("INSERT INTO tv_episode_items(episode_id,item_id,library_id) VALUES($1,$2,$3)")
            .bind(episode)
            .bind(item)
            .bind(source.library_id)
            .execute(&mut **tx)
            .await?;
        if let Some(detail) = detail {
            sqlx::query("INSERT INTO tv_episode_metadata(episode_id,item_id,library_id,source,metadata) VALUES($1,$2,$3,$4,$5)")
                .bind(episode).bind(item).bind(source.library_id).bind(metadata_source).bind(serde_json::json!(detail)).execute(&mut **tx).await?;
        }
    }
    refresh_titles(tx, &series_ids).await?;
    sqlx::query("DELETE FROM tv_match_reviews WHERE item_id=$1")
        .bind(item)
        .execute(&mut **tx)
        .await?;
    Ok(())
}
