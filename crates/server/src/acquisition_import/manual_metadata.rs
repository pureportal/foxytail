use super::identity::Match;
use crate::{requests::scope::RequestScope, television::expected::ExpectedEpisode};
use anyhow::{Context, Result};
use serde_json::{Value, json};
use uuid::Uuid;

pub(super) async fn apply(
    transaction: &mut sqlx::Transaction<'_, sqlx::Postgres>,
    request: Uuid,
    item: Uuid,
    matched: &Match,
) -> Result<()> {
    if matched.episodes.is_empty() {
        return Ok(());
    }
    let (title, scope, normalized): (String, Value, String) =
        sqlx::query_as("SELECT title,scope,lower(title) FROM requests WHERE id=$1")
            .bind(request)
            .fetch_one(&mut **transaction)
            .await?;
    let scope: RequestScope = serde_json::from_value(scope)?;
    let absolute = matches!(scope, RequestScope::AbsoluteEpisode { .. });
    let expected: Vec<(i32, i32)> = sqlx::query_as(
        "SELECT season,episode FROM request_episodes WHERE request_id=$1 ORDER BY season,episode",
    )
    .bind(request)
    .fetch_all(&mut **transaction)
    .await?;
    let episodes: Vec<ExpectedEpisode> = expected
        .into_iter()
        .map(|(season, episode)| ExpectedEpisode {
            season: (!absolute).then_some(season as u32),
            number: (!absolute).then_some(episode as u32),
            absolute_number: absolute.then_some(episode as u32),
            title: None,
            air_date: None,
        })
        .collect();
    let mut fields = json!({"series_title":title});
    fields.as_object_mut().unwrap().extend(
        crate::television::numbering::fields(&matched.members)?
            .as_object()
            .unwrap()
            .clone(),
    );
    let existing: Option<Value> = sqlx::query_scalar(
        "SELECT payload FROM metadata_sources WHERE item_id=$1 AND source='user'",
    )
    .bind(item)
    .fetch_optional(&mut **transaction)
    .await?;
    let mut payload = existing.unwrap_or_else(|| json!({"fields":{}}));
    let user = payload.as_object_mut().context("Invalid user metadata")?;
    let overrides = user
        .entry("fields")
        .or_insert_with(|| json!({}))
        .as_object_mut()
        .context("Invalid user fields")?;
    let numbering_present = crate::television::numbering::has_explicit_numbering(&json!(overrides));
    for (field, value) in fields.as_object().context("Invalid request metadata")? {
        if field == "series_title" || !numbering_present {
            overrides
                .entry(field.clone())
                .or_insert_with(|| value.clone());
        }
    }
    user.entry("catalog").or_insert_with(||json!({"source":format!("request:{request}"),"series_anchor":format!("manual:{}",crate::security::digest(&normalized)),"fingerprint":crate::security::digest(&json!(episodes).to_string()),"episodes":episodes}));
    user.entry("provenance")
        .or_insert_with(|| json!({"request_id":request}));
    crate::metadata::apply_sources(transaction, item, vec![("user", Some(payload))]).await
}
