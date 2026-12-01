use super::search::snapshot;
use crate::{
    error::{ApiError, ApiResult},
    integrations::Integration,
};
use axum::http::StatusCode;
use uuid::Uuid;

#[derive(Clone, Copy, PartialEq, Eq)]
pub(crate) enum Chooser {
    Automatic,
    Owner,
}

pub(crate) struct Selection {
    pub indexer: Integration,
    pub guid: String,
}

pub(crate) async fn authorize(
    connection: &mut sqlx::PgConnection,
    request: Uuid,
    release: Uuid,
    chooser: Chooser,
) -> ApiResult<Selection> {
    let snapshot = snapshot::read(connection, request).await?;
    let (indexer, guid, eligible, passworded, configuration, source): (
        Uuid,
        String,
        bool,
        bool,
        Option<String>,
        Option<String>,
    ) = sqlx::query_as("SELECT s.indexer_id,c.guid,(c.assessment->>'eligible')::boolean,coalesce((c.release->>'passworded')::boolean,false),s.configuration_signature,s.request_fingerprint FROM release_candidates c JOIN release_searches s ON s.id=c.search_id WHERE c.id=$1 AND s.request_id=$2 AND s.created_at>now()-interval '24 hours' FOR SHARE OF c,s")
        .bind(release).bind(request).fetch_one(&mut *connection).await?;
    if passworded || (!eligible && chooser == Chooser::Automatic) {
        return Err(ApiError(StatusCode::CONFLICT, "release_rejected"));
    }
    let indexer: Integration = sqlx::query_as("SELECT id,kind,base_url,encrypted_secret,options FROM integrations WHERE id=$1 AND kind='newznab' AND enabled FOR SHARE")
        .bind(indexer).fetch_one(connection).await?;
    if configuration.as_deref() != Some(indexer.configuration_signature().as_str()) {
        return Err(ApiError(StatusCode::CONFLICT, "release_search_stale"));
    }
    if source.as_deref() != Some(snapshot.fingerprint().as_str()) {
        return Err(ApiError(StatusCode::CONFLICT, "request_changed"));
    }
    Ok(Selection { indexer, guid })
}
