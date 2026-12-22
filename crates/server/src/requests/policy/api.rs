use super::{
    RequestPolicy, RequestPolicyInput, RequestPolicyScope, RequestQuotaUsage, quota, storage,
};
use crate::{
    AppState, auth,
    error::{ApiError, ApiResult},
};
use axum::{
    Json,
    extract::{Path, Query, State},
    http::{HeaderMap, StatusCode},
};
use uuid::Uuid;

fn check_scope(identity: &auth::Identity, protected: bool) -> ApiResult<()> {
    if protected && !identity.unlocked {
        return Err(ApiError(StatusCode::NOT_FOUND, "unavailable"));
    }
    Ok(())
}

#[utoipa::path(
    get,
    path = "/requests/quota",
    operation_id = "get_request_quota",
    tag = "requests",
    summary = "Get the caller's request quota",
    description = "Shows how many requests the caller's profile may still make today under its request policy. `protected` selects the policy for protected titles.",
    params(RequestPolicyScope),
    responses((status = 200, description = "OK", body = RequestQuotaUsage)),
    extensions(("x-pureportal" = json!({"mcp": "catalog", "area": "requests", "synonyms": ["limit", "allowance", "remaining requests"]})))
)]
pub async fn inspect_usage(
    State(state): State<AppState>,
    headers: HeaderMap,
    Query(scope): Query<RequestPolicyScope>,
) -> ApiResult<Json<RequestQuotaUsage>> {
    let identity = auth::authenticate(&state, &headers).await?;
    check_scope(&identity, scope.protected)?;
    let mut transaction = state.db.begin().await?;
    let current =
        auth::session_identity(&mut transaction, identity.session_id, identity.profile_id).await?;
    if current.permissions_version != identity.permissions_version
        || current.admin != identity.admin
    {
        return Err(ApiError(StatusCode::CONFLICT, "session_changed"));
    }
    check_scope(&current, scope.protected)?;
    let policy = storage::policy(&mut transaction, identity.profile_id, scope.protected).await?;
    let usage = quota::usage(&mut transaction, policy).await?;
    let current =
        auth::session_identity(&mut transaction, identity.session_id, identity.profile_id).await?;
    check_scope(&current, scope.protected)?;
    transaction.commit().await?;
    Ok(Json(usage))
}

#[utoipa::path(
    get,
    path = "/profiles/{profileId}/request-policy",
    operation_id = "get_request_policy",
    tag = "requests",
    summary = "Get a profile's request policy",
    description = "Returns the daily request limit and whether requests of a profile are approved automatically. Administrators only.",
    params(("profileId" = Uuid, Path, description = "Profile ID"), RequestPolicyScope),
    responses((status = 200, description = "OK", body = RequestPolicy)),
    extensions(("x-pureportal" = json!({"mcp": "catalog", "area": "requests", "synonyms": ["request limit", "auto approve", "quota"]})))
)]
pub async fn inspect_policy(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(profile): Path<Uuid>,
    Query(scope): Query<RequestPolicyScope>,
) -> ApiResult<Json<RequestPolicy>> {
    let identity = auth::authenticate(&state, &headers).await?;
    identity.require_admin()?;
    check_scope(&identity, scope.protected)?;
    let mut transaction = state.db.begin().await?;
    let current =
        auth::session_identity(&mut transaction, identity.session_id, identity.profile_id).await?;
    if current.permissions_version != identity.permissions_version
        || current.admin != identity.admin
    {
        return Err(ApiError(StatusCode::CONFLICT, "session_changed"));
    }
    current.require_admin()?;
    check_scope(&current, scope.protected)?;
    let policy = storage::policy(&mut transaction, profile, scope.protected).await?;
    let current =
        auth::session_identity(&mut transaction, identity.session_id, identity.profile_id).await?;
    check_scope(&current, scope.protected)?;
    transaction.commit().await?;
    Ok(Json(policy))
}

#[utoipa::path(
    put,
    path = "/profiles/{profileId}/request-policy",
    operation_id = "update_request_policy",
    tag = "requests",
    summary = "Change a profile's request policy",
    description = "Sets the daily request limit and automatic approval of a profile. Send the `revision` from `get_request_policy`; a changed policy answers with a conflict. Administrators with approved settings access only.",
    request_body = RequestPolicyInput,
    params(("profileId" = Uuid, Path, description = "Profile ID"), RequestPolicyScope),
    responses((status = 200, description = "OK", body = RequestPolicy)),
    extensions(("x-pureportal" = json!({"mcp": "excluded", "area": "requests", "reason": "Server settings take the administrator's PIN or password"})))
)]
pub async fn update_policy(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(profile): Path<Uuid>,
    Query(scope): Query<RequestPolicyScope>,
    Json(input): Json<RequestPolicyInput>,
) -> ApiResult<Json<RequestPolicy>> {
    let identity = auth::authenticate(&state, &headers).await?;
    identity.require_settings()?;
    if input.revision < 1
        || input
            .daily_limit
            .is_some_and(|limit| !(0..=10000).contains(&limit))
    {
        return Err(ApiError(StatusCode::BAD_REQUEST, "invalid_request_quota"));
    }
    let mut transaction = state.db.begin().await?;
    let current =
        auth::session_identity(&mut transaction, identity.session_id, identity.profile_id).await?;
    if current.permissions_version != identity.permissions_version
        || current.admin != identity.admin
    {
        return Err(ApiError(StatusCode::CONFLICT, "session_changed"));
    }
    current.require_settings()?;
    check_scope(&current, scope.protected)?;
    let exists: Option<Uuid> =
        sqlx::query_scalar("SELECT id FROM profiles WHERE id=$1 FOR KEY SHARE")
            .bind(profile)
            .fetch_optional(&mut *transaction)
            .await?;
    exists.ok_or(ApiError(StatusCode::NOT_FOUND, "unavailable"))?;
    let policy = storage::lock_policy(&mut transaction, profile, scope.protected).await?;
    let current =
        auth::session_identity(&mut transaction, identity.session_id, identity.profile_id).await?;
    check_scope(&current, scope.protected)?;
    if policy.revision != input.revision {
        return Err(ApiError(StatusCode::CONFLICT, "request_policy_changed"));
    }
    let saved = sqlx::query_as("UPDATE request_policies SET daily_limit=$3,auto_approve=$4,revision=revision+1 WHERE profile_id=$1 AND protected=$2 RETURNING profile_id,protected,daily_limit,auto_approve,revision")
        .bind(profile).bind(scope.protected).bind(input.daily_limit).bind(input.auto_approve).fetch_one(&mut *transaction).await?;
    sqlx::query("INSERT INTO audit_events(account_id,action,object_id) VALUES($1,'request_policy_changed',$2)")
        .bind(identity.account_id).bind(profile).execute(&mut *transaction).await?;
    transaction.commit().await?;
    Ok(Json(saved))
}
