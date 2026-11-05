use super::local;
use anyhow::Result;
use serde_json::Value;
use sqlx::{Postgres, Transaction};
use uuid::Uuid;

#[derive(sqlx::FromRow)]
struct Source {
    library_id: Uuid,
    title: String,
    metadata: Value,
    external_ids: Value,
    catalog: Option<Value>,
    has_files: bool,
    has_video: bool,
}

async fn review(tx: &mut Transaction<'_, Postgres>, item: Uuid, reason: &str) -> Result<()> {
    sqlx::query("DELETE FROM movie_items WHERE item_id=$1")
        .bind(item)
        .execute(&mut **tx)
        .await?;
    sqlx::query("INSERT INTO movie_match_reviews(item_id,reason) VALUES($1,$2) ON CONFLICT(item_id) DO UPDATE SET reason=$2").bind(item).bind(reason).execute(&mut **tx).await?;
    Ok(())
}

pub async fn sync(tx: &mut Transaction<'_, Postgres>, item: Uuid) -> Result<()> {
    let source:Option<Source>=sqlx::query_as("SELECT i.library_id,i.title,i.metadata,i.external_ids,(SELECT payload->'catalog' FROM metadata_sources WHERE item_id=i.id AND source='nfo') AS catalog,EXISTS(SELECT 1 FROM media_files WHERE item_id=i.id) AS has_files,EXISTS(SELECT 1 FROM media_files f CROSS JOIN LATERAL jsonb_array_elements(f.probe->'streams') s WHERE f.item_id=i.id AND s->>'codec_type'='video' AND COALESCE((s->'disposition'->>'attached_pic')::integer,0)=0) AS has_video FROM items i JOIN libraries l ON l.id=i.library_id WHERE i.id=$1 AND i.kind='movie' FOR UPDATE OF i").bind(item).fetch_optional(&mut **tx).await?;
    let Some(source) = source else {
        return Ok(());
    };
    if local::validate(&source.metadata).is_err() {
        return review(tx, item, "invalid_metadata").await;
    }
    if source.has_files && !source.has_video && source.metadata["extra_type"].is_null() {
        return review(tx, item, "invalid_metadata").await;
    }
    sqlx::query(
        "SELECT pg_advisory_xact_lock(hashtextextended(current_schema() || ':movies:' || $1,0))",
    )
    .bind(source.library_id.to_string())
    .execute(&mut **tx)
    .await?;
    let explicit = source.metadata["movie_id"]
        .as_str()
        .map(Uuid::parse_str)
        .transpose()?;
    let mut ids: Vec<(String, String)> = if explicit.is_none() {
        source
            .external_ids
            .as_object()
            .into_iter()
            .flatten()
            .filter_map(|(namespace, value)| {
                let id = value["id"].as_str()?;
                (value["entity"] == "movie"
                    && namespace.ends_with(":movie")
                    && !id.is_empty()
                    && id.len() <= 128
                    && !id.chars().any(char::is_control))
                .then_some((namespace.clone(), id.into()))
            })
            .collect()
    } else {
        Vec::new()
    };
    if explicit.is_none()
        && let Some(anchor) = source
            .catalog
            .as_ref()
            .and_then(|value| value["movie_anchor"].as_str())
    {
        ids.push(("local:directory".into(), anchor.into()));
    }
    let mut existing = Vec::new();
    for (namespace, id) in &ids {
        if let Some(movie)=sqlx::query_scalar::<_,Uuid>("SELECT movie_id FROM movie_identifiers WHERE library_id=$1 AND namespace=$2 AND external_id=$3").bind(source.library_id).bind(namespace).bind(id).fetch_optional(&mut **tx).await? && !existing.contains(&movie) {existing.push(movie);}
    }
    if let Some(movie) = explicit {
        if !sqlx::query_scalar::<_, bool>(
            "SELECT EXISTS(SELECT 1 FROM movie_works WHERE id=$1 AND library_id=$2)",
        )
        .bind(movie)
        .bind(source.library_id)
        .fetch_one(&mut **tx)
        .await?
        {
            return review(tx, item, "conflicting_identity").await;
        }
        existing.push(movie);
    }
    if existing.len() > 1 {
        return review(tx, item, "conflicting_identity").await;
    }
    let extra = source.metadata["extra_type"].as_str();
    if extra.is_some() && existing.is_empty() && ids.is_empty() {
        return review(tx, item, "missing_movie").await;
    }
    let title = if extra.is_some() {
        source
            .catalog
            .as_ref()
            .and_then(|value| value["movie_title"].as_str())
            .unwrap_or(&source.title)
    } else {
        &source.title
    };
    let identity = ids
        .first()
        .map(|(namespace, id)| format!("{namespace}:{id}"))
        .unwrap_or_else(|| format!("local:item:{item}"));
    let movie = if let Some(movie) = existing.first() {
        *movie
    } else {
        sqlx::query_scalar("INSERT INTO movie_works(id,library_id,identity_key,title,sort_title,year) VALUES($1,$2,$3,$4,lower($4),$5) ON CONFLICT(library_id,identity_key) DO UPDATE SET identity_key=$3 RETURNING id").bind(Uuid::new_v4()).bind(source.library_id).bind(identity).bind(title).bind(source.metadata["year"].as_i64().map(|year|year as i32)).fetch_one(&mut **tx).await?
    };
    for (namespace, id) in &ids {
        if namespace!="local:directory" && sqlx::query_scalar::<_,bool>("SELECT EXISTS(SELECT 1 FROM movie_identifiers WHERE movie_id=$1 AND namespace=$2 AND external_id<>$3)").bind(movie).bind(namespace).bind(id).fetch_one(&mut **tx).await? {return review(tx,item,"conflicting_identity").await;}
    }
    for (namespace, id) in &ids {
        sqlx::query("INSERT INTO movie_identifiers(library_id,movie_id,namespace,external_id) VALUES($1,$2,$3,$4) ON CONFLICT(library_id,namespace,external_id) DO NOTHING").bind(source.library_id).bind(movie).bind(namespace).bind(id).execute(&mut **tx).await?;
    }
    let edition = if extra.is_none() {
        let name = source.metadata["edition"].as_str().map(str::trim);
        let key = name.map(str::to_lowercase).unwrap_or_default();
        let (existing,count):(bool,i64)=sqlx::query_as("SELECT EXISTS(SELECT 1 FROM movie_editions WHERE movie_id=$1 AND identity_key=$2),(SELECT count(*) FROM movie_editions WHERE movie_id=$1)").bind(movie).bind(&key).fetch_one(&mut **tx).await?;
        if !existing && count >= 200 {
            return review(tx, item, "edition_limit").await;
        }
        Some(sqlx::query_scalar::<_,Uuid>("INSERT INTO movie_editions(id,movie_id,library_id,name,identity_key) VALUES($1,$2,$3,$4,$5) ON CONFLICT(movie_id,identity_key) DO UPDATE SET identity_key=$5 RETURNING id").bind(Uuid::new_v4()).bind(movie).bind(source.library_id).bind(name).bind(name.map(str::to_lowercase).unwrap_or_default()).fetch_one(&mut **tx).await?)
    } else {
        None
    };
    sqlx::query("INSERT INTO movie_items(item_id,library_id,movie_id,edition_id,extra_type) VALUES($1,$2,$3,$4,$5) ON CONFLICT(item_id) DO UPDATE SET movie_id=$3,edition_id=$4,extra_type=$5 WHERE (movie_items.movie_id,movie_items.edition_id,movie_items.extra_type) IS DISTINCT FROM ($3,$4,$5)").bind(item).bind(source.library_id).bind(movie).bind(edition).bind(extra).execute(&mut **tx).await?;
    if explicit.is_none() {
        let ids = source
            .external_ids
            .as_object()
            .into_iter()
            .flatten()
            .filter(|(namespace, value)| {
                namespace.ends_with(":movie") && value["entity"] == "movie"
            })
            .map(|(namespace, value)| (namespace.clone(), value.clone()))
            .collect::<serde_json::Map<_, _>>();
        sqlx::query("UPDATE movie_works SET external_ids=external_ids || $2 WHERE id=$1 AND external_ids IS DISTINCT FROM external_ids || $2")
            .bind(movie)
            .bind(Value::Object(ids))
            .execute(&mut **tx)
            .await?;
        if extra.is_none() {
            sqlx::query("UPDATE movie_works SET title=$2,sort_title=lower($2),year=$3 WHERE id=$1 AND (title,year) IS DISTINCT FROM ($2,$3)")
                .bind(movie)
                .bind(title)
                .bind(source.metadata["year"].as_i64().map(|year| year as i32))
                .execute(&mut **tx)
                .await?;
        }
    }
    sqlx::query("DELETE FROM movie_match_reviews WHERE item_id=$1")
        .bind(item)
        .execute(&mut **tx)
        .await?;
    crate::metadata::matching::restore_movie_links(tx, movie).await?;
    Ok(())
}
