mod tester;
#[doc(hidden)]
pub use tester::__path_test;
pub use tester::{
    DecisionTestInput, DecisionTestItem, DecisionTestRelease, DecisionTestResult, test,
};

use crate::{
    AppState, auth,
    error::{ApiError, ApiResult},
    integrations::indexer::{automatic, models::ReleasePolicy},
    jobs,
};
use axum::{
    Json,
    extract::{Path, State},
    http::{HeaderMap, StatusCode},
};
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};
use uuid::Uuid;

#[derive(Serialize, Deserialize, utoipa::ToSchema)]
pub struct DecisionProfile {
    pub id: Uuid,
    pub name: String,
    pub policy: ReleasePolicy,
    pub is_default: bool,
    pub revision: i64,
    pub libraries: Vec<Uuid>,
    pub active_requests: i64,
}

#[derive(Deserialize, utoipa::ToSchema)]
#[serde(deny_unknown_fields)]
pub struct DecisionProfileInput {
    pub name: String,
    pub policy: ReleasePolicy,
    #[serde(default)]
    pub is_default: bool,
    #[serde(default)]
    pub revision: Option<i64>,
}

#[derive(Deserialize, utoipa::ToSchema)]
#[serde(deny_unknown_fields)]
pub struct LibraryDecisionProfile {
    pub decision_profile_id: Option<Uuid>,
}

const PROFILE_VALUE: &str = "jsonb_build_object('id',p.id,'name',p.name,'policy',p.policy,'is_default',p.is_default,'revision',p.revision,'libraries',coalesce((SELECT jsonb_agg(l.id ORDER BY l.name) FROM libraries l WHERE l.decision_profile_id=p.id),'[]'::jsonb),'active_requests',(SELECT count(*) FROM request_search_monitors m JOIN requests r ON r.id=m.request_id WHERE m.decision_profile_id=p.id AND m.enabled AND r.status='monitoring'))";

fn library_resolution(name: &str) -> u16 {
    let high = name
        .split(|character: char| !character.is_alphanumeric())
        .any(|word| {
            word.eq_ignore_ascii_case("4k")
                || word.eq_ignore_ascii_case("uhd")
                || word.eq_ignore_ascii_case("2160")
                || word.eq_ignore_ascii_case("2160p")
        });
    if high { 2160 } else { 1080 }
}

fn apply_context(
    mut policy: ReleasePolicy,
    language: Option<&str>,
    library_name: Option<&str>,
) -> ReleasePolicy {
    if let Some(language) = language {
        policy.language = Some(language.to_owned());
    }
    if policy.match_library_resolution
        && policy.target_resolution.is_none()
        && let Some(name) = library_name
    {
        policy.target_resolution = Some(library_resolution(name));
    }
    policy
}

async fn stored_policy(
    connection: &mut sqlx::PgConnection,
    profile: Uuid,
) -> ApiResult<ReleasePolicy> {
    let policy: Value = sqlx::query_scalar("SELECT policy FROM decision_profiles WHERE id=$1")
        .bind(profile)
        .fetch_optional(connection)
        .await?
        .ok_or(ApiError(
            StatusCode::BAD_REQUEST,
            "decision_profile_missing",
        ))?;
    serde_json::from_value(policy)
        .map_err(|_| ApiError(StatusCode::INTERNAL_SERVER_ERROR, "invalid_release_policy"))
}

pub(crate) async fn effective_for_monitor(
    connection: &mut sqlx::PgConnection,
    profile: Uuid,
    language: Option<&str>,
    library: Option<Uuid>,
) -> ApiResult<ReleasePolicy> {
    let policy = stored_policy(connection, profile).await?;
    let name: Option<String> = match library {
        Some(library) => {
            sqlx::query_scalar("SELECT name FROM libraries WHERE id=$1")
                .bind(library)
                .fetch_optional(connection)
                .await?
        }
        None => None,
    };
    Ok(apply_context(policy, language, name.as_deref()))
}

async fn refresh_monitors(connection: &mut sqlx::PgConnection, profile: Uuid) -> ApiResult<()> {
    let monitors: Vec<(Uuid, Option<String>, Option<Uuid>, String)> = sqlx::query_as("SELECT m.request_id,m.language_override,m.automatic_library_id,r.status FROM request_search_monitors m JOIN requests r ON r.id=m.request_id WHERE m.decision_profile_id=$1 AND m.enabled FOR UPDATE OF m")
        .bind(profile)
        .fetch_all(&mut *connection)
        .await?;
    for (request, language, library, status) in monitors {
        let policy =
            effective_for_monitor(connection, profile, language.as_deref(), library).await?;
        sqlx::query("UPDATE request_search_monitors SET policy=$2,generation=$3,next_search_at=clock_timestamp(),miss_streak=0,indexer_id=NULL,season_cursor=NULL,active_search_id=NULL,last_error=NULL,updated_at=now() WHERE request_id=$1")
            .bind(request)
            .bind(json!(policy))
            .bind(Uuid::new_v4())
            .execute(&mut *connection)
            .await?;
        let cancelled =
            automatic::cancel_pending(connection, request, "automatic_acquisition_reconfigured")
                .await?;
        if status == "selected" && cancelled {
            crate::requests::record_change(
                connection,
                request,
                "monitoring",
                Some("automatic_acquisition_reconfigured"),
            )
            .await?;
        }
        if matches!(status.as_str(), "monitoring" | "selected") {
            let job = jobs::enqueue_in(
                connection,
                "release_search",
                json!({"request_id":request}),
                format!("release_search:{request}"),
            )
            .await?;
            sqlx::query(
                "UPDATE jobs SET available_at=clock_timestamp() WHERE id=$1 AND state='queued'",
            )
            .bind(job)
            .execute(&mut *connection)
            .await?;
        }
    }
    Ok(())
}

fn validated(input: &DecisionProfileInput) -> ApiResult<String> {
    let name = input.name.trim();
    if name.is_empty()
        || name.len() > 80
        || name.chars().any(char::is_control)
        || input.policy.validate().is_err()
    {
        return Err(ApiError(
            StatusCode::BAD_REQUEST,
            "invalid_decision_profile",
        ));
    }
    Ok(name.to_owned())
}

fn name_conflict(error: sqlx::Error) -> ApiError {
    if error
        .as_database_error()
        .is_some_and(|database| database.is_unique_violation())
    {
        ApiError(StatusCode::CONFLICT, "decision_profile_name_taken")
    } else {
        error.into()
    }
}

async fn read_one(connection: &mut sqlx::PgConnection, id: Uuid) -> ApiResult<DecisionProfile> {
    let value: Value = sqlx::query_scalar(sqlx::AssertSqlSafe(format!(
        "SELECT {PROFILE_VALUE} FROM decision_profiles p WHERE p.id=$1"
    )))
    .bind(id)
    .fetch_optional(connection)
    .await?
    .ok_or(ApiError(StatusCode::NOT_FOUND, "unavailable"))?;
    serde_json::from_value(value)
        .map_err(|_| ApiError(StatusCode::INTERNAL_SERVER_ERROR, "invalid_release_policy"))
}

#[utoipa::path(get, path = "/api/v1/decision-profiles", operation_id = "decision_profiles", tag = "acquisition", responses((status = 200, body = Vec<DecisionProfile>), (status = "default", body = crate::api::models::Error)), security(("bearer" = []), ("cookie" = [])))]
pub async fn list(
    State(state): State<AppState>,
    headers: HeaderMap,
) -> ApiResult<Json<Vec<DecisionProfile>>> {
    auth::authenticate(&state, &headers)
        .await?
        .require_admin()?;
    let rows: Vec<Value> = sqlx::query_scalar(sqlx::AssertSqlSafe(format!(
        "SELECT {PROFILE_VALUE} FROM decision_profiles p ORDER BY p.is_default DESC,lower(p.name)"
    )))
    .fetch_all(&state.db)
    .await?;
    crate::api::response(json!(rows))
}

#[utoipa::path(post, path = "/api/v1/decision-profiles", operation_id = "decision_profile_create", tag = "acquisition", request_body = DecisionProfileInput, responses((status = 200, body = DecisionProfile), (status = "default", body = crate::api::models::Error)), security(("bearer" = []), ("cookie" = [], "csrf" = [])))]
pub async fn create(
    State(state): State<AppState>,
    headers: HeaderMap,
    Json(input): Json<DecisionProfileInput>,
) -> ApiResult<Json<DecisionProfile>> {
    let identity = auth::authenticate(&state, &headers).await?;
    identity.require_settings()?;
    let name = validated(&input)?;
    let id = Uuid::new_v4();
    let mut tx = state.db.begin().await?;
    if input.is_default {
        sqlx::query("UPDATE decision_profiles SET is_default=false WHERE is_default")
            .execute(&mut *tx)
            .await?;
    }
    sqlx::query("INSERT INTO decision_profiles(id,name,policy,is_default) VALUES($1,$2,$3,$4)")
        .bind(id)
        .bind(&name)
        .bind(json!(input.policy))
        .bind(input.is_default)
        .execute(&mut *tx)
        .await
        .map_err(name_conflict)?;
    audit(&mut tx, identity.account_id, id).await?;
    let saved = read_one(&mut tx, id).await?;
    tx.commit().await?;
    Ok(Json(saved))
}

async fn audit(connection: &mut sqlx::PgConnection, account: Uuid, profile: Uuid) -> ApiResult<()> {
    sqlx::query("INSERT INTO audit_events(account_id,action,object_id) VALUES($1,'decision_profile_changed',$2)")
        .bind(account)
        .bind(profile)
        .execute(connection)
        .await?;
    Ok(())
}

#[utoipa::path(put, path = "/api/v1/decision-profiles/{id}", operation_id = "decision_profile_update", tag = "acquisition", params(("id" = Uuid, Path)), request_body = DecisionProfileInput, responses((status = 200, body = DecisionProfile), (status = "default", body = crate::api::models::Error)), security(("bearer" = []), ("cookie" = [], "csrf" = [])))]
pub async fn update(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(id): Path<Uuid>,
    Json(input): Json<DecisionProfileInput>,
) -> ApiResult<Json<DecisionProfile>> {
    let identity = auth::authenticate(&state, &headers).await?;
    identity.require_settings()?;
    let name = validated(&input)?;
    let mut tx = state.db.begin().await?;
    let (revision, was_default): (i64, bool) =
        sqlx::query_as("SELECT revision,is_default FROM decision_profiles WHERE id=$1 FOR UPDATE")
            .bind(id)
            .fetch_optional(&mut *tx)
            .await?
            .ok_or(ApiError(StatusCode::NOT_FOUND, "unavailable"))?;
    if input.revision != Some(revision) {
        return Err(ApiError(StatusCode::CONFLICT, "decision_profile_changed"));
    }
    if was_default && !input.is_default {
        return Err(ApiError(
            StatusCode::CONFLICT,
            "decision_profile_default_required",
        ));
    }
    if input.is_default && !was_default {
        sqlx::query("UPDATE decision_profiles SET is_default=false WHERE is_default")
            .execute(&mut *tx)
            .await?;
    }
    sqlx::query("UPDATE decision_profiles SET name=$2,policy=$3,is_default=$4,revision=revision+1,updated_at=now() WHERE id=$1")
        .bind(id)
        .bind(&name)
        .bind(json!(input.policy))
        .bind(input.is_default)
        .execute(&mut *tx)
        .await
        .map_err(name_conflict)?;
    refresh_monitors(&mut tx, id).await?;
    audit(&mut tx, identity.account_id, id).await?;
    let saved = read_one(&mut tx, id).await?;
    tx.commit().await?;
    Ok(Json(saved))
}

#[utoipa::path(delete, path = "/api/v1/decision-profiles/{id}", operation_id = "decision_profile_delete", tag = "acquisition", params(("id" = Uuid, Path)), responses((status = 204), (status = "default", body = crate::api::models::Error)), security(("bearer" = []), ("cookie" = [], "csrf" = [])))]
pub async fn delete(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(id): Path<Uuid>,
) -> ApiResult<StatusCode> {
    let identity = auth::authenticate(&state, &headers).await?;
    identity.require_settings()?;
    let mut tx = state.db.begin().await?;
    let is_default: bool =
        sqlx::query_scalar("SELECT is_default FROM decision_profiles WHERE id=$1 FOR UPDATE")
            .bind(id)
            .fetch_optional(&mut *tx)
            .await?
            .ok_or(ApiError(StatusCode::NOT_FOUND, "unavailable"))?;
    if is_default {
        return Err(ApiError(
            StatusCode::CONFLICT,
            "decision_profile_default_required",
        ));
    }
    audit(&mut tx, identity.account_id, id).await?;
    sqlx::query("DELETE FROM decision_profiles WHERE id=$1")
        .bind(id)
        .execute(&mut *tx)
        .await?;
    tx.commit().await?;
    Ok(StatusCode::NO_CONTENT)
}

#[utoipa::path(put, path = "/api/v1/libraries/{id}/decision-profile", operation_id = "library_decision_profile", tag = "acquisition", params(("id" = Uuid, Path)), request_body = LibraryDecisionProfile, responses((status = 204), (status = "default", body = crate::api::models::Error)), security(("bearer" = []), ("cookie" = [], "csrf" = [])))]
pub async fn assign_library(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(id): Path<Uuid>,
    Json(input): Json<LibraryDecisionProfile>,
) -> ApiResult<StatusCode> {
    auth::authenticate(&state, &headers)
        .await?
        .require_settings()?;
    let updated = sqlx::query("UPDATE libraries SET decision_profile_id=$2 WHERE id=$1 AND NOT protected AND ($2::uuid IS NULL OR EXISTS(SELECT 1 FROM decision_profiles WHERE id=$2))")
        .bind(id)
        .bind(input.decision_profile_id)
        .execute(&state.db)
        .await?
        .rows_affected();
    if updated == 0 {
        return Err(ApiError(StatusCode::NOT_FOUND, "unavailable"));
    }
    Ok(StatusCode::NO_CONTENT)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn library_names_decide_the_target_only_when_the_profile_follows_the_library() {
        assert_eq!(library_resolution("Movies-4K"), 2160);
        assert_eq!(library_resolution("Series UHD"), 2160);
        assert_eq!(library_resolution("Movies"), 1080);
        assert_eq!(library_resolution("Force4Kids"), 1080);
        let following = ReleasePolicy {
            match_library_resolution: true,
            ..Default::default()
        };
        let resolved = apply_context(following.clone(), Some("de"), Some("Movies-4K"));
        assert_eq!(resolved.target_resolution, Some(2160));
        assert_eq!(resolved.language.as_deref(), Some("de"));
        assert_eq!(apply_context(following, None, None).target_resolution, None);
        let fixed = ReleasePolicy {
            match_library_resolution: true,
            target_resolution: Some(720),
            ..Default::default()
        };
        assert_eq!(
            apply_context(fixed, None, Some("Movies-4K")).target_resolution,
            Some(720)
        );
    }

    #[test]
    fn seeded_presets_are_valid_policies() {
        let migration = include_str!("../migrations/0068_decisions_and_naming.sql");
        let mut checked = 0;
        for line in migration.lines().filter(|line| line.contains("'{\"tier\"")) {
            let start = line.find("'{").unwrap() + 1;
            let end = line.rfind("}'").unwrap() + 1;
            let policy: ReleasePolicy = serde_json::from_str(&line[start..end]).unwrap();
            policy.validate().unwrap();
            checked += 1;
        }
        assert_eq!(checked, 4);
    }
}
