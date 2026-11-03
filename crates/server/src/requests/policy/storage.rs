use super::RequestPolicy;
use crate::error::{ApiError, ApiResult};
use axum::http::StatusCode;
use sqlx::PgConnection;
use uuid::Uuid;

pub(crate) async fn policy(
    connection: &mut PgConnection,
    profile: Uuid,
    protected: bool,
) -> ApiResult<RequestPolicy> {
    sqlx::query_as("SELECT p.id profile_id,$2::boolean protected,q.daily_limit,COALESCE(q.auto_approve,false) auto_approve,COALESCE(q.revision,1) revision FROM profiles p LEFT JOIN request_policies q ON q.profile_id=p.id AND q.protected=$2 WHERE p.id=$1")
        .bind(profile).bind(protected).fetch_optional(connection).await?
        .ok_or(ApiError(StatusCode::NOT_FOUND,"unavailable"))
}

pub(crate) async fn lock_policy(
    connection: &mut PgConnection,
    profile: Uuid,
    protected: bool,
) -> ApiResult<RequestPolicy> {
    sqlx::query(
        "INSERT INTO request_policies(profile_id,protected) VALUES($1,$2) ON CONFLICT DO NOTHING",
    )
    .bind(profile)
    .bind(protected)
    .execute(&mut *connection)
    .await?;
    Ok(sqlx::query_as("SELECT profile_id,protected,daily_limit,auto_approve,revision FROM request_policies WHERE profile_id=$1 AND protected=$2 FOR UPDATE")
        .bind(profile).bind(protected).fetch_one(connection).await?)
}
