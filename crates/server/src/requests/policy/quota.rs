use super::{RequestPolicy, RequestQuotaUsage};
use crate::error::{ApiError, ApiResult};
use axum::http::StatusCode;
use chrono::{DateTime, Utc};
use sqlx::PgConnection;
use uuid::Uuid;

pub(crate) async fn consume(
    connection: &mut PgConnection,
    policy: &RequestPolicy,
    request: Uuid,
) -> ApiResult<()> {
    let now: DateTime<Utc> = sqlx::query_scalar("SELECT clock_timestamp()")
        .fetch_one(&mut *connection)
        .await?;
    sqlx::query("DELETE FROM request_quota_usage WHERE profile_id=$1 AND protected=$2 AND used_at<=$3-interval '24 hours'")
        .bind(policy.profile_id).bind(policy.protected).bind(now).execute(&mut *connection).await?;
    let charged: bool = sqlx::query_scalar(
        "SELECT EXISTS(SELECT 1 FROM request_quota_usage WHERE profile_id=$1 AND request_id=$2)",
    )
    .bind(policy.profile_id)
    .bind(request)
    .fetch_one(&mut *connection)
    .await?;
    if charged {
        return Ok(());
    }
    if let Some(limit) = policy.daily_limit {
        let used: i64 = sqlx::query_scalar("SELECT count(*) FROM request_quota_usage WHERE profile_id=$1 AND protected=$2 AND used_at>$3-interval '24 hours'")
            .bind(policy.profile_id).bind(policy.protected).bind(now).fetch_one(&mut *connection).await?;
        if used >= i64::from(limit) {
            return Err(ApiError(
                StatusCode::TOO_MANY_REQUESTS,
                "request_quota_reached",
            ));
        }
    }
    sqlx::query("INSERT INTO request_quota_usage(profile_id,request_id,protected,used_at) VALUES($1,$2,$3,$4)")
        .bind(policy.profile_id).bind(request).bind(policy.protected).bind(now).execute(connection).await?;
    Ok(())
}

pub(crate) async fn usage(
    connection: &mut PgConnection,
    policy: RequestPolicy,
) -> ApiResult<RequestQuotaUsage> {
    let now: DateTime<Utc> = sqlx::query_scalar("SELECT clock_timestamp()")
        .fetch_one(&mut *connection)
        .await?;
    let used: i64 = sqlx::query_scalar("SELECT count(*) FROM request_quota_usage WHERE profile_id=$1 AND protected=$2 AND used_at>$3-interval '24 hours'")
        .bind(policy.profile_id).bind(policy.protected).bind(now).fetch_one(&mut *connection).await?;
    let remaining = policy
        .daily_limit
        .map(|limit| (i64::from(limit) - used).max(0));
    let next_available_at = if let Some(limit) = policy
        .daily_limit
        .filter(|limit| *limit > 0 && used >= i64::from(*limit))
    {
        sqlx::query_scalar("SELECT used_at+interval '24 hours' FROM request_quota_usage WHERE profile_id=$1 AND protected=$2 AND used_at>$3-interval '24 hours' ORDER BY used_at DESC OFFSET $4 LIMIT 1")
            .bind(policy.profile_id).bind(policy.protected).bind(now).bind(i64::from(limit)-1).fetch_optional(connection).await?
    } else {
        None
    };
    Ok(RequestQuotaUsage {
        policy,
        used,
        remaining,
        next_available_at,
        server_time: now,
    })
}
