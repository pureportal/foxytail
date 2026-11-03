use super::models::{ArtworkKind, Target};
use crate::{AppState, integrations::Integration, metadata::providers::Reference};
use anyhow::Result;
use serde_json::{Value, json};
use uuid::Uuid;

pub(crate) async fn enqueue(state: &AppState, target: Target) -> Result<()> {
    let query = match target.kind {
        ArtworkKind::Movie => {
            "SELECT w.library_id,'movie',w.external_ids FROM movie_works w JOIN libraries l ON l.id=w.library_id WHERE w.id=$1 AND l.available AND NOT l.protected"
        }
        ArtworkKind::Series => {
            "SELECT s.library_id,s.kind,s.external_ids FROM tv_series s JOIN libraries l ON l.id=s.library_id WHERE s.id=$1 AND l.available AND NOT l.protected"
        }
        _ => return Ok(()),
    };
    let source: Option<(Uuid, String, Value)> = sqlx::query_as(query)
        .bind(target.id)
        .fetch_optional(&state.db)
        .await?;
    let Some((library, kind, ids)) = source else {
        return Ok(());
    };
    let selected: bool = sqlx::query_scalar("SELECT EXISTS(SELECT 1 FROM artwork_selections WHERE target_kind=$1 AND target_id=$2) OR EXISTS(SELECT 1 FROM artwork_links WHERE target_kind=$1 AND target_id=$2)")
        .bind(target.kind.value()).bind(target.id).fetch_one(&state.db).await?;
    if selected {
        return Ok(());
    }
    let integrations: Vec<Integration> = sqlx::query_as("SELECT id,kind,base_url,encrypted_secret,options FROM integrations WHERE enabled AND kind IN ('tmdb','anilist') ORDER BY kind,id")
        .fetch_all(&state.db).await?;
    for integration in integrations {
        let entities = super::selection::entities(&integration.kind, target.kind, &kind);
        let reference = ids
            .as_object()
            .into_iter()
            .flatten()
            .find_map(|(namespace, value)| {
                let (provider, entity) = namespace.split_once(':')?;
                let entity = if provider == "anilist" && entity == "anime" {
                    "media"
                } else {
                    entity
                };
                if provider != integration.kind || !entities.contains(&entity) {
                    return None;
                }
                let reference = Reference {
                    entity: entity.into(),
                    id: value["id"].as_str()?.into(),
                    locale: "en".into(),
                };
                reference.validate(provider).ok()?;
                Some(reference)
            });
        let Some(reference) = reference else {
            continue;
        };
        let mut tx = state.db.begin().await?;
        let ordinary: bool = sqlx::query_scalar(
            "SELECT available AND NOT protected FROM libraries WHERE id=$1 FOR SHARE",
        )
        .bind(library)
        .fetch_one(&mut *tx)
        .await?;
        if !ordinary {
            return Ok(());
        }
        integration
            .verify_configuration(&mut tx)
            .await
            .map_err(|error| anyhow::anyhow!(error.1))?;
        let (_, _, column) = target.kind.relation();
        let query = format!(
            "INSERT INTO artwork_selections({column},library_id,mode,generation,integration_id,reference,configuration_signature) VALUES($1,$2,'provider',$3,$4,$5,$6) ON CONFLICT(target_kind,target_id) DO NOTHING"
        );
        let inserted = sqlx::query(sqlx::AssertSqlSafe(query))
            .bind(target.id)
            .bind(library)
            .bind(Uuid::new_v4())
            .bind(integration.id)
            .bind(json!(reference))
            .bind(integration.configuration_signature())
            .execute(&mut *tx)
            .await?
            .rows_affected();
        if inserted > 0 {
            crate::jobs::enqueue_in(
                &mut tx,
                "artwork_repair",
                json!({"target":target}),
                format!("artwork:{}:{}", target.kind.value(), target.id),
            )
            .await?;
        }
        tx.commit().await?;
        return Ok(());
    }
    Ok(())
}
