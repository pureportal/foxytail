use super::{Prepared, snapshot};
use crate::{
    error::{ApiError, ApiResult},
    integrations::indexer::{
        identity, judge,
        models::{ReleaseCandidate, ReleaseSearchResult},
        request_identity,
    },
    requests::coverage,
};
use axum::http::StatusCode;
use chrono::Utc;
use serde_json::json;
use uuid::Uuid;

pub(crate) async fn publish(
    tx: &mut sqlx::Transaction<'_, sqlx::Postgres>,
    profile_id: Uuid,
    prepared: Prepared,
) -> ApiResult<ReleaseSearchResult> {
    let Prepared {
        request_id: id,
        indexer_id,
        configuration_signature,
        snapshot: expected,
        policy,
        total,
        releases,
        allowed_categories,
        page_size,
        offset,
        next_offset,
        search_id,
        season_focus,
        queries,
        custom_query,
    } = prepared;
    let current = snapshot::read(tx, id).await?;
    if current.fingerprint() != expected.fingerprint() {
        return Err(ApiError(StatusCode::CONFLICT, "request_changed"));
    }
    let request_fingerprint = expected.fingerprint();
    let source = expected.source;
    let scope = expected.scope;
    let (search_id, created_at) = if let Some(search_id) = search_id {
        let created_at = sqlx::query_scalar("UPDATE release_searches SET unstable=unstable OR total<>$5,total=$5,next_offset=$6 WHERE id=$1 AND request_id=$2 AND indexer_id=$3 AND next_offset=$4 AND configuration_signature=$7 AND request_fingerprint=$8 AND created_at>clock_timestamp()-interval '24 hours' RETURNING created_at")
            .bind(search_id).bind(id).bind(indexer_id).bind(i64::from(offset)).bind(total as i64).bind(next_offset.map(i64::from)).bind(&configuration_signature).bind(&request_fingerprint).fetch_optional(&mut **tx).await?
            .ok_or(ApiError(StatusCode::CONFLICT,"release_search_changed"))?;
        (search_id, created_at)
    } else {
        let search_id = Uuid::new_v4();
        let created_at = Utc::now();
        sqlx::query("INSERT INTO release_searches(id,request_id,indexer_id,profile_id,policy,total,created_at,configuration_signature,request_fingerprint,page_size,next_offset,season_focus,queries,custom_query) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14)").bind(search_id).bind(id).bind(indexer_id).bind(profile_id).bind(json!(policy)).bind(total as i64).bind(created_at).bind(configuration_signature).bind(request_fingerprint).bind(page_size as i32).bind(next_offset.map(i64::from)).bind(season_focus.map(|season| season as i32)).bind(&queries).bind(&custom_query).execute(&mut **tx).await?;
        (search_id, created_at)
    };
    let mut candidates = Vec::new();
    let episodes = if matches!(current.kind.as_str(), "series" | "anime") {
        coverage::episode_states(tx, id).await?
    } else {
        Vec::new()
    };
    let languages = if crate::books::is_book_kind(&current.kind) {
        coverage::missing_languages(tx, id).await?
    } else {
        Vec::new()
    };
    let subject = judge::Subject {
        policy: &policy,
        categories: &allowed_categories,
        kind: &current.kind,
        source: source.as_ref(),
        scope: &scope,
        episodes: &episodes,
        languages: &languages,
    };
    let checks = identity::checks(tx, id).await?;
    for (guid, mut release) in releases {
        let mut assessment = judge::evaluate(&mut release, &subject);
        if let Some(verdict) = checks.get(&release.title.to_lowercase()) {
            request_identity::apply_check(&mut assessment, verdict);
        }
        let candidate = ReleaseCandidate {
            id: Uuid::new_v4(),
            search_id,
            indexer_id,
            release,
            assessment,
            created_at,
        };
        let added=sqlx::query("INSERT INTO release_candidates(id,search_id,guid,release,assessment) VALUES($1,$2,$3,$4,$5) ON CONFLICT(search_id,guid) DO NOTHING").bind(candidate.id).bind(search_id).bind(guid).bind(json!(candidate.release)).bind(json!(candidate.assessment)).execute(&mut **tx).await?.rows_affected();
        if added == 1 {
            candidates.push(candidate);
        }
    }
    candidates.sort_by(|a, b| {
        b.assessment
            .eligible
            .cmp(&a.assessment.eligible)
            .then(b.assessment.score.cmp(&a.assessment.score))
            .then(a.release.title.cmp(&b.release.title))
            .then(a.id.cmp(&b.id))
    });
    if candidates.is_empty() && next_offset.is_some() && offset > 0 {
        return Err(ApiError(
            StatusCode::BAD_GATEWAY,
            "indexer_pagination_stalled",
        ));
    }
    sqlx::query("INSERT INTO events(profile_id,protected,kind,payload) SELECT i.profile_id,r.protected,'request_releases',$2 FROM request_interests i JOIN requests r ON r.id=i.request_id WHERE i.request_id=$1")
        .bind(id).bind(json!({"request_id":id,"search_id":search_id})).execute(&mut **tx).await?;
    Ok(ReleaseSearchResult {
        id: search_id,
        total,
        candidates,
        next_offset,
    })
}
