pub(crate) mod authority;
mod candidates;
mod decision;
mod delivery;
mod retry;
pub(crate) use delivery::{fail_exhausted, run};
pub(crate) use retry::after_download_failure;

use super::{SelectRelease, models::ReleaseSearchResult, search::snapshot};
use crate::{
    AppState,
    error::{ApiError, ApiResult},
    jobs, requests, security,
};
use axum::{
    extract::{Path, State},
    http::{HeaderMap, StatusCode},
};
use serde_json::json;
use std::collections::HashSet;
use uuid::Uuid;

pub(crate) const RELEASES_CONSIDERED: i64 = 500;

pub(crate) enum Outcome {
    Settled(Option<&'static str>),
    Unmatched(Option<&'static str>),
}

pub(crate) async fn queue(
    state: &AppState,
    request: Uuid,
    generation: Uuid,
    result: &ReleaseSearchResult,
) -> ApiResult<Outcome> {
    if requests::coverage::refresh(state, request).await? {
        return Ok(Outcome::Settled(None));
    }
    let mut tx = state.db.begin().await?;
    let source = snapshot::read(&mut tx, request).await?;
    let owner:Option<(Uuid,Uuid,Uuid,Option<Uuid>,String,serde_json::Value)>=sqlx::query_as("SELECT m.profile_id,m.automatic_downloader_id,m.automatic_library_id,m.automatic_folder_id,m.automatic_category,m.policy FROM request_search_monitors m JOIN requests r ON r.id=m.request_id JOIN profiles p ON p.id=m.profile_id JOIN accounts a ON a.id=p.account_id WHERE m.request_id=$1 AND m.generation=$2 AND m.enabled AND m.automatic_downloader_id IS NOT NULL AND a.adult AND a.admin AND (NOT r.protected OR r.profile_id=m.profile_id) FOR SHARE OF m,p,a")
        .bind(request).bind(generation).fetch_optional(&mut *tx).await?;
    let Some((profile, downloader_id, library, folder, category, policy)) = owner else {
        return Ok(Outcome::Unmatched(None));
    };
    let policy: super::models::ReleasePolicy = serde_json::from_value(policy)
        .map_err(|_| ApiError(StatusCode::INTERNAL_SERVER_ERROR, "invalid_release_policy"))?;
    let target = SelectRelease {
        downloader_id,
        library_id: library,
        folder_id: folder,
        category,
    };
    authority::configuration(&mut tx, &target, &source.kind, source.protected, profile).await?;
    let active:bool=sqlx::query_scalar("SELECT EXISTS(SELECT 1 FROM automatic_acquisitions WHERE request_id=$1 AND state IN ('queued','staged')) OR EXISTS(SELECT 1 FROM acquisitions WHERE request_id=$1 AND status IN ('pending_submission','submitting','submission_unknown','retry_unknown','submitted','queued','paused','downloading','post_processing','validating','importing'))")
        .bind(request).fetch_one(&mut *tx).await?;
    if active {
        return Ok(Outcome::Settled(Some("request_acquisition_active")));
    }
    let television = matches!(source.kind.as_str(), "series" | "anime");
    let expected = if television {
        requests::coverage::episode_states(&mut tx, request).await?
    } else {
        Vec::new()
    };
    if television && expected.is_empty() {
        return Ok(Outcome::Settled(Some("import_scope_unresolved")));
    }
    let missing = expected
        .iter()
        .filter(|episode| episode.wanted())
        .map(|episode| (episode.season, episode.episode))
        .collect::<HashSet<_>>();
    if television && expected.iter().all(|episode| episode.available) {
        requests::record_change(&mut tx, request, "available", Some("episodes_available")).await?;
        tx.commit().await?;
        return Ok(Outcome::Settled(None));
    }
    if television && missing.is_empty() {
        return Ok(Outcome::Settled(None));
    }
    let now = sqlx::query_scalar("SELECT clock_timestamp()")
        .fetch_one(&mut *tx)
        .await?;
    let candidates::Ranked {
        search: ranked,
        attempted,
        complete,
        oldest_publication,
    } = candidates::ranked(
        &mut tx,
        result.id,
        request,
        downloader_id,
        television,
        &missing,
        now,
    )
    .await?;
    let choice = decision::choose(&ranked, television, &missing, &attempted, now, complete);
    let candidate = match choice {
        decision::Decision::Wait => return Ok(Outcome::Unmatched(None)),
        decision::Decision::Review(reason @ "automatic_release_already_submitted") => {
            return Ok(Outcome::Unmatched(Some(reason)));
        }
        decision::Decision::Review(reason) => return Ok(Outcome::Settled(Some(reason))),
        decision::Decision::Select(candidate) => candidate,
    };
    let best_score = ranked
        .candidates
        .iter()
        .find(|entry| entry.id == candidate)
        .map_or(0, |entry| entry.assessment.score);
    if let Some(reason) = decision::hold(&policy, best_score, oldest_publication, now) {
        return Ok(Outcome::Settled(Some(reason)));
    }
    let selected = super::selection::authorize(&mut tx, request, candidate).await?;
    let policy_matches:bool=sqlx::query_scalar("SELECT EXISTS(SELECT 1 FROM release_searches s JOIN request_search_monitors m ON m.request_id=s.request_id WHERE s.id=$1 AND m.generation=$2 AND m.indexer_id=s.indexer_id AND s.policy=m.policy)").bind(result.id).bind(generation).fetch_one(&mut *tx).await?;
    if !policy_matches {
        return Err(ApiError(StatusCode::CONFLICT, "search_monitor_changed"));
    }
    let downloader = crate::integrations::get(state, downloader_id).await?;
    downloader.verify_configuration(&mut tx).await?;
    let id = Uuid::new_v4();
    sqlx::query("INSERT INTO automatic_acquisitions(id,request_id,generation,profile_id,indexer_id,release_id,guid_hash,downloader_id,downloader_signature,library_id,category) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)")
        .bind(id).bind(request).bind(generation).bind(profile).bind(selected.indexer.id).bind(candidate).bind(security::digest(&selected.guid)).bind(downloader_id).bind(downloader.configuration_signature()).bind(library).bind(target.category).execute(&mut *tx).await?;
    jobs::enqueue_in(
        &mut tx,
        "automatic_acquire",
        json!({"automatic_id":id,"library_id":library}),
        format!("automatic_acquire:{id}"),
    )
    .await?;
    tx.commit().await?;
    Ok(Outcome::Settled(None))
}

#[utoipa::path(delete,path="/api/v1/requests/{id}/automatic-acquisition",operation_id="request_automatic_acquisition_disable",tag="acquisition",params(("id"=Uuid,Path)),responses((status=204),(status="default",body=crate::api::models::Error)),security(("bearer"=[]),("cookie"=[],"csrf"=[])))]
pub async fn disable(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(id): Path<Uuid>,
) -> ApiResult<StatusCode> {
    let identity = crate::auth::authenticate(&state, &headers).await?;
    identity.require_admin()?;
    let mut tx = state.db.begin().await?;
    let (old, protected, owner): (String, bool, Uuid) =
        sqlx::query_as("SELECT status,protected,profile_id FROM requests WHERE id=$1 FOR UPDATE")
            .bind(id)
            .fetch_optional(&mut *tx)
            .await?
            .ok_or(ApiError(StatusCode::NOT_FOUND, "unavailable"))?;
    let identity =
        crate::auth::session_identity(&mut tx, identity.session_id, identity.profile_id).await?;
    identity.require_admin()?;
    identity.require_private_access(protected, owner)?;
    sqlx::query("UPDATE request_search_monitors SET automatic_downloader_id=NULL,automatic_library_id=NULL,automatic_folder_id=NULL,automatic_category=NULL,active_search_id=NULL,generation=$2,updated_at=now() WHERE request_id=$1").bind(id).bind(Uuid::new_v4()).execute(&mut *tx).await?;
    let cancelled = cancel_pending(&mut tx, id, "automatic_acquisition_disabled").await?;
    if old == "selected" && cancelled {
        requests::record_change(
            &mut tx,
            id,
            "monitoring",
            Some("automatic_acquisition_disabled"),
        )
        .await?;
    }
    let next:Option<chrono::DateTime<chrono::Utc>>=sqlx::query_scalar("SELECT m.next_search_at FROM request_search_monitors m JOIN requests r ON r.id=m.request_id WHERE m.request_id=$1 AND m.enabled AND r.status='monitoring'").bind(id).fetch_optional(&mut *tx).await?;
    if let Some(next) = next {
        let job = jobs::enqueue_in(
            &mut tx,
            "release_search",
            json!({"request_id":id}),
            format!("release_search:{id}"),
        )
        .await?;
        sqlx::query(
            "UPDATE jobs SET available_at=GREATEST($2,now()) WHERE id=$1 AND state='queued'",
        )
        .bind(job)
        .bind(next)
        .execute(&mut *tx)
        .await?;
    }
    tx.commit().await?;
    Ok(StatusCode::NO_CONTENT)
}

pub(crate) async fn cancel_pending(
    connection: &mut sqlx::PgConnection,
    request: Uuid,
    reason: &str,
) -> ApiResult<bool> {
    let cancelled:Vec<Uuid>=sqlx::query_scalar("UPDATE acquisitions a SET status='cancelled',last_seen_at=now() WHERE a.request_id=$1 AND a.status='pending_submission' AND EXISTS(SELECT 1 FROM download_submissions s WHERE s.acquisition_id=a.id AND s.automatic_id IS NOT NULL) RETURNING a.id")
        .bind(request).fetch_all(&mut *connection).await?;
    sqlx::query("DELETE FROM download_submissions WHERE acquisition_id=ANY($1)")
        .bind(&cancelled)
        .execute(&mut *connection)
        .await?;
    sqlx::query("UPDATE automatic_acquisitions SET state='cancelled',error_code=$2,updated_at=now() WHERE request_id=$1 AND state IN ('queued','staged')").bind(request).bind(reason).execute(connection).await?;
    Ok(!cancelled.is_empty())
}
