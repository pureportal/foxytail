pub(crate) mod pages;
mod prepare;
mod protected;
mod publish;
pub(crate) mod snapshot;
pub(crate) use prepare::prepare;
pub(crate) use publish::publish;

use super::models::{IndexedRelease, ReleasePolicy, ReleaseSearchResult};
use crate::{AppState, error::ApiResult, integrations::get};
use serde::{Deserialize, Serialize};
use uuid::Uuid;

#[derive(Deserialize, Serialize)]
#[serde(deny_unknown_fields)]
pub(crate) struct ManualSearch {
    pub policy: ReleasePolicy,
    pub query: Option<String>,
}

pub(crate) struct Prepared {
    pub(crate) request_id: Uuid,
    indexer_id: Uuid,
    configuration_signature: String,
    snapshot: snapshot::Snapshot,
    policy: ReleasePolicy,
    total: u64,
    releases: Vec<(String, IndexedRelease)>,
    allowed_categories: Vec<u32>,
    page_size: u32,
    offset: u32,
    next_offset: Option<u32>,
    search_id: Option<Uuid>,
    season_focus: Option<u32>,
    queries: Vec<String>,
    custom_query: Option<String>,
}

async fn monitor_profile(
    connection: &mut sqlx::PgConnection,
    request: Uuid,
    generation: Uuid,
) -> ApiResult<Uuid> {
    Ok(sqlx::query_scalar("SELECT m.profile_id FROM request_search_monitors m JOIN requests r ON r.id=m.request_id JOIN profiles p ON p.id=m.profile_id JOIN accounts a ON a.id=p.account_id WHERE m.request_id=$1 AND m.generation=$2 AND m.enabled AND a.adult AND a.admin AND (NOT r.protected OR r.profile_id=m.profile_id) FOR SHARE OF m,p,a")
        .bind(request).bind(generation).fetch_one(connection).await?)
}

pub(super) async fn perform(
    state: &AppState,
    generation: Uuid,
    id: Uuid,
    indexer: Uuid,
    policy: ReleasePolicy,
    season_focus: Option<u32>,
) -> ApiResult<ReleaseSearchResult> {
    let mut connection = state.db.acquire().await?;
    monitor_profile(&mut connection, id, generation).await?;
    drop(connection);
    let integration = get(state, indexer).await?;
    let prepared = prepare(state, &integration, id, policy, season_focus, None).await?;
    let mut tx = state.db.begin().await?;
    snapshot::read(&mut tx, id).await?;
    let profile = monitor_profile(&mut tx, id, generation).await?;
    integration.verify_configuration(&mut tx).await?;
    let result = publish(&mut tx, profile, prepared).await?;
    sqlx::query("UPDATE request_search_monitors SET active_search_id=$3,indexer_id=$4,season_cursor=$5 WHERE request_id=$1 AND generation=$2 AND enabled")
        .bind(id).bind(generation).bind(result.id).bind(integration.id).bind(season_focus.map(|season| season as i32)).execute(&mut *tx).await?;
    tx.commit().await?;
    Ok(result)
}

pub(crate) async fn resume(
    state: &AppState,
    generation: Uuid,
    request: Uuid,
    search: Uuid,
) -> ApiResult<ReleaseSearchResult> {
    let mut connection = state.db.acquire().await?;
    monitor_profile(&mut connection, request, generation).await?;
    let saved = pages::stored(&mut connection, request, search).await?;
    drop(connection);
    let Some(offset) = saved.next_offset else {
        return Ok(ReleaseSearchResult {
            id: search,
            total: saved.total as u64,
            candidates: Vec::new(),
            next_offset: None,
        });
    };
    let integration = get(state, saved.indexer_id).await?;
    let prepared = pages::prepare_next(state, &integration, request, search, offset as u32).await?;
    let mut tx = state.db.begin().await?;
    let profile = monitor_profile(&mut tx, request, generation).await?;
    integration.verify_configuration(&mut tx).await?;
    let result = publish(&mut tx, profile, prepared).await?;
    tx.commit().await?;
    Ok(result)
}
