use super::sidecars::{EpisodeMetadata, validate_metadata};
use anyhow::Result;
use serde_json::Value;
use sqlx::{Postgres, Transaction};
use uuid::Uuid;

pub(super) const PROJECTION: &str = r#"
WITH candidates AS (
    SELECT metadata->>'title' AS title,(metadata->>'air_date')::date AS air_date,source,item_id::text AS source_key,1 AS specificity
    FROM tv_episode_metadata WHERE episode_id=e.id
    UNION ALL
    SELECT title,air_date,CASE WHEN source_key='user' THEN 'user' ELSE 'provider' END,source_key,
        CASE WHEN source_key='user' THEN 2 ELSE 0 END
    FROM tv_episode_expectations WHERE episode_id=e.id
), field_values AS (
    SELECT 'title' AS field,to_jsonb(title) AS value,source,source_key,specificity,
        array_position(ARRAY(SELECT jsonb_array_elements_text(COALESCE(l.metadata_policy->'fields'->'title',l.metadata_policy->'order'))),source) AS priority
    FROM candidates WHERE title IS NOT NULL OR source='user'
    UNION ALL
    SELECT 'air_date',to_jsonb(air_date),source,source_key,specificity,
        array_position(ARRAY(SELECT jsonb_array_elements_text(COALESCE(l.metadata_policy->'fields'->'air_date',l.metadata_policy->'order'))),source)
    FROM candidates WHERE air_date IS NOT NULL OR source='user'
), ranked AS (
    SELECT *,row_number() OVER(PARTITION BY field ORDER BY priority DESC,specificity DESC,source_key) AS position FROM field_values
)
SELECT max(value #>> '{}') FILTER(WHERE field='title') AS title,
    (max(value #>> '{}') FILTER(WHERE field='air_date'))::date AS air_date,
    COALESCE(jsonb_object_agg(field,jsonb_build_object('source',source)),'{}'::jsonb) AS provenance
FROM ranked WHERE position=1
"#;

pub(crate) fn from_item(metadata: &Value) -> Result<Vec<EpisodeMetadata>> {
    let Some(value) = metadata
        .get("episode_details")
        .filter(|value| !value.is_null())
    else {
        return Ok(Vec::new());
    };
    let details: Vec<EpisodeMetadata> = serde_json::from_value(value.clone())?;
    validate_metadata(&details)?;
    Ok(details)
}

pub(super) async fn conflicting_identity(
    transaction: &mut Transaction<'_, Postgres>,
    episode: Uuid,
    item: Uuid,
    metadata: &EpisodeMetadata,
) -> Result<bool> {
    let identities:Vec<Value> = sqlx::query_scalar("SELECT metadata->'external_ids' FROM tv_episode_metadata WHERE episode_id=$1 AND item_id<>$2")
        .bind(episode).bind(item).fetch_all(&mut **transaction).await?;
    Ok(identities.iter().any(|existing| {
        metadata
            .external_ids
            .as_object()
            .unwrap()
            .iter()
            .any(|(namespace, value)| existing.get(namespace).is_some_and(|other| other != value))
    }))
}
