use super::{models::Target, provider, selection};
use crate::{AppState, integrations, metadata::providers::Reference};
use serde_json::Value;
use uuid::Uuid;

#[derive(sqlx::FromRow)]
struct Selected {
    library_id: Uuid,
    generation: Uuid,
    integration_id: Uuid,
    reference: Value,
    configuration_signature: String,
}

pub(crate) async fn run(state: &AppState, target: Target) -> anyhow::Result<()> {
    let selected:Option<Selected>=sqlx::query_as("SELECT s.library_id,s.generation,s.integration_id,s.reference,s.configuration_signature FROM artwork_selections s JOIN libraries l ON l.id=s.library_id WHERE s.target_kind=$1 AND s.target_id=$2 AND s.mode='provider' AND s.integration_id IS NOT NULL AND s.reference IS NOT NULL AND s.configuration_signature IS NOT NULL AND l.available AND NOT l.protected")
        .bind(target.kind.value()).bind(target.id).fetch_optional(&state.db).await?;
    let Some(selected) = selected else {
        return Ok(());
    };
    let integration = integrations::get(state, selected.integration_id)
        .await
        .map_err(|error| anyhow::anyhow!(error.1))?;
    if integration.configuration_signature() != selected.configuration_signature {
        return Ok(());
    }
    let reference: Reference = serde_json::from_value(selected.reference.clone())?;
    let kind = {
        let mut connection = state.db.acquire().await?;
        selection::content_kind(&mut connection, target).await?
    };
    if !selection::entities(&integration.kind, target.kind, &kind)
        .contains(&reference.entity.as_str())
    {
        return Ok(());
    }
    let pending = provider::stage(state, &integration, selected.library_id, reference);
    tokio::pin!(pending);
    let mut check = tokio::time::interval(std::time::Duration::from_secs(1));
    check.set_missed_tick_behavior(tokio::time::MissedTickBehavior::Delay);
    let staged = loop {
        tokio::select! {
            result=&mut pending => break result.map_err(|error|anyhow::anyhow!(error.1))?,
            _=check.tick() => {
                let current:Option<integrations::Integration>=sqlx::query_as("SELECT x.id,x.kind,x.base_url,x.encrypted_secret,x.options FROM integrations x JOIN artwork_selections s ON s.integration_id=x.id JOIN libraries l ON l.id=s.library_id WHERE s.target_kind=$1 AND s.target_id=$2 AND s.generation=$3 AND s.mode='provider' AND x.enabled AND l.available AND NOT l.protected")
                    .bind(target.kind.value()).bind(target.id).bind(selected.generation).fetch_optional(&state.db).await?;
                if !current.is_some_and(|current|current.configuration_signature()==selected.configuration_signature) {return Ok(());}
            }
        }
    };
    let result=async {
        let mut tx=state.db.begin().await?;
        let protected:Option<bool>=sqlx::query_scalar("SELECT protected FROM libraries WHERE id=$1 AND available FOR SHARE").bind(selected.library_id).fetch_optional(&mut *tx).await?;
        if protected!=Some(false) {return Ok::<_,anyhow::Error>(());}
        let current:bool=sqlx::query_scalar("SELECT EXISTS(SELECT 1 FROM artwork_selections WHERE target_kind=$1 AND target_id=$2 AND generation=$3 AND mode='provider' AND integration_id=$4 AND reference=$5 AND configuration_signature=$6)").bind(target.kind.value()).bind(target.id).bind(selected.generation).bind(integration.id).bind(selected.reference).bind(&selected.configuration_signature).fetch_one(&mut *tx).await?;
        if !current {return Ok(());}
        let generation:Option<Uuid>=sqlx::query_scalar("SELECT generation FROM artwork_selections WHERE target_kind=$1 AND target_id=$2 FOR UPDATE").bind(target.kind.value()).bind(target.id).fetch_optional(&mut *tx).await?;
        if generation!=Some(selected.generation) {return Ok(());}
        integration.verify_configuration(&mut tx).await.map_err(|error|anyhow::anyhow!(error.1))?;
        staged.bind(&mut tx,&integration,target,selected.library_id).await.map_err(|error|anyhow::anyhow!(error.1))?;
        tx.commit().await?;
        Ok(())
    }.await;
    staged.finish(state).await?;
    result
}
