use super::{claims::FileClaims, identity::Match};
use crate::metadata::providers::Patch;
use serde_json::{Value, json};
use uuid::Uuid;

pub(super) async fn apply(
    tx: &mut sqlx::Transaction<'_, sqlx::Postgres>,
    request: Uuid,
    item: Uuid,
    claims: &FileClaims,
    matched: &Match,
) -> anyhow::Result<()> {
    let source: Value = sqlx::query_scalar(
        "SELECT coalesce(source_metadata,'null'::jsonb) FROM requests WHERE id=$1",
    )
    .bind(request)
    .fetch_one(&mut **tx)
    .await?;
    let Some(source) = serde_json::from_value::<Option<Patch>>(source)? else {
        super::manual_metadata::apply(tx, request, item, matched).await?;
        return verify_coverage(tx, request, item, matched).await;
    };
    let mut fields = source.fields.clone();
    let mut ids = source.external_ids.clone();
    let mut catalog = Value::Null;
    if source.reference.entity == "tv" || source.provider == "anilist" {
        let rows:Vec<(i32,i32,Option<String>,Option<chrono::NaiveDate>)>=sqlx::query_as("SELECT season,episode,title,air_date FROM request_episodes WHERE request_id=$1 ORDER BY season,episode").bind(request).fetch_all(&mut **tx).await?;
        let episodes: Vec<_> = rows
            .into_iter()
            .map(
                |(season, number, title, air_date)| crate::television::expected::ExpectedEpisode {
                    season: (source.provider != "anilist").then_some(season as u32),
                    number: (source.provider != "anilist").then_some(number as u32),
                    absolute_number: (source.provider == "anilist").then_some(number as u32),
                    title,
                    air_date,
                },
            )
            .collect();
        catalog = json!({"source":format!("request:{request}"),"fingerprint":crate::security::digest(&json!(episodes).to_string()),"episodes":episodes});
        fields = json!({"series_title":source.fields["title"]});
        fields.as_object_mut().unwrap().extend(
            crate::television::numbering::fields(&matched.members)?
                .as_object()
                .unwrap()
                .clone(),
        );
        if let Some(title) = &claims.title {
            fields["title"] = json!(title);
        }
        for (key, value) in claims.external_ids.as_object().unwrap() {
            ids[key] = value.clone();
        }
        let known:Vec<Uuid>=sqlx::query_scalar("SELECT DISTINCT t.series_id FROM tv_identifiers t JOIN items i ON i.library_id=t.library_id WHERE i.id=$1 AND EXISTS(SELECT 1 FROM jsonb_each($2::jsonb) reference WHERE reference.key=t.namespace AND reference.value->>'id'=t.external_id AND reference.value->>'entity' IN ('tv','anime'))")
            .bind(item).bind(&ids).fetch_all(&mut **tx).await?;
        if known.len() > 1 {
            return Err(super::identity::reject("import_identity_mismatch"));
        }
        if let Some(series) = known.first() {
            fields["series_id"] = json!(series);
        }
    } else if source.provider == "musicbrainz" {
        fields = json!({"album":source.fields["title"]});
        if !source.fields["artist"].is_null() {
            fields["album_artist"] = source.fields["artist"].clone();
        }
        if !source.fields["artist_credits"].is_null() {
            fields["album_artist_credits"] = source.fields["artist_credits"].clone();
        }
        for (entity, field) in [
            ("release", "musicbrainz_releaseid"),
            ("release-group", "musicbrainz_releasegroupid"),
        ] {
            if let Some(id) = source.external_ids[format!("musicbrainz:{entity}")]["id"].as_str() {
                fields[field] = json!(id);
            }
        }
    }
    let payload = json!({"fields":fields,"external_ids":ids,"catalog":catalog,"provenance":{"provider":source.provider,"entity":source.reference.entity,"id":source.reference.id,"locale":source.reference.locale,"fetched_at":source.fetched_at,"attribution":source.attribution,"confidence":1.0}});
    crate::metadata::apply_sources(tx, item, vec![("provider", Some(payload))]).await?;
    if matched.reviewed && !matched.members.is_empty() {
        apply_reviewed(tx, request, item, matched).await?;
    }
    verify_coverage(tx, request, item, matched).await
}

async fn apply_reviewed(
    transaction: &mut sqlx::Transaction<'_, sqlx::Postgres>,
    request: Uuid,
    item: Uuid,
    matched: &Match,
) -> anyhow::Result<()> {
    let existing: Option<Value> = sqlx::query_scalar(
        "SELECT payload FROM metadata_sources WHERE item_id=$1 AND source='user'",
    )
    .bind(item)
    .fetch_optional(&mut **transaction)
    .await?;
    let mut payload = existing.unwrap_or_else(|| json!({"fields":{}}));
    let fields = payload["fields"]
        .as_object_mut()
        .ok_or_else(|| super::identity::reject("import_metadata_conflict"))?;
    if crate::television::numbering::has_explicit_numbering(&json!(fields)) {
        let known = crate::television::numbering::members(&json!(fields))?;
        if !matched.members.iter().all(|expected| {
            known.iter().any(|member| {
                expected
                    .season
                    .is_none_or(|season| member.season == Some(season))
                    && expected
                        .number
                        .is_none_or(|number| member.number == Some(number))
                    && expected
                        .absolute_number
                        .is_none_or(|number| member.absolute_number == Some(number))
            })
        }) {
            return Err(super::identity::reject("import_metadata_conflict"));
        }
        return Ok(());
    }
    fields.extend(
        crate::television::numbering::fields(&matched.members)?
            .as_object()
            .unwrap()
            .clone(),
    );
    if payload.get("provenance").is_none() {
        payload["provenance"] = json!({});
    }
    payload["provenance"]["import_request_id"] = json!(request);
    crate::metadata::apply_sources(transaction, item, vec![("user", Some(payload))]).await
}

async fn verify_coverage(
    transaction: &mut sqlx::Transaction<'_, sqlx::Postgres>,
    request: Uuid,
    item: Uuid,
    matched: &Match,
) -> anyhow::Result<()> {
    if matched.episodes.is_empty() {
        return Ok(());
    }
    let seasons = matched
        .episodes
        .iter()
        .map(|(season, _)| *season as i32)
        .collect::<Vec<_>>();
    let numbers = matched
        .episodes
        .iter()
        .map(|(_, number)| *number as i32)
        .collect::<Vec<_>>();
    let mapped:i64=sqlx::query_scalar("SELECT count(*) FROM UNNEST($2::integer[],$3::integer[]) AS wanted(season,number) WHERE EXISTS(SELECT 1 FROM tv_episode_items m JOIN tv_episodes e ON e.id=m.episode_id LEFT JOIN tv_seasons n ON n.id=e.season_id JOIN requests r ON r.id=$4 WHERE m.item_id=$1 AND CASE WHEN r.scope->>'type'='absolute_episode' OR coalesce(r.source_metadata->>'provider'='anilist',false) THEN e.absolute_number=wanted.number ELSE n.number=wanted.season AND e.number=wanted.number END)")
        .bind(item).bind(seasons).bind(numbers).bind(request).fetch_one(&mut **transaction).await?;
    if mapped != matched.episodes.len() as i64 {
        return Err(super::identity::reject("import_metadata_conflict"));
    }
    Ok(())
}
