use super::{IDENTITY_SELECT, Identity};
use crate::error::{ApiError, ApiResult};
use axum::http::StatusCode;
use uuid::Uuid;

enum SessionUse {
    Request,
    Background,
}

pub(crate) async fn session_identity(
    connection: &mut sqlx::PgConnection,
    session: Uuid,
    profile: Uuid,
) -> ApiResult<Identity> {
    locked_identity(connection, session, profile, SessionUse::Request).await
}

pub(crate) async fn background_session_identity(
    connection: &mut sqlx::PgConnection,
    session: Uuid,
    profile: Uuid,
) -> ApiResult<Identity> {
    locked_identity(connection, session, profile, SessionUse::Background).await
}

async fn locked_identity(
    connection: &mut sqlx::PgConnection,
    session: Uuid,
    profile: Uuid,
    usage: SessionUse,
) -> ApiResult<Identity> {
    let authorization = match usage {
        SessionUse::Request => "access_expires_at>clock_timestamp()",
        SessionUse::Background => {
            "EXISTS(SELECT 1 FROM device_refresh_credentials r WHERE r.session_id=locked_identity.session_id AND r.used_at IS NULL AND r.expires_at>clock_timestamp())"
        }
    };
    let query = format!(
        "WITH locked_identity AS MATERIALIZED ({IDENTITY_SELECT} WHERE s.id=$1 AND p.id=$2 AND NOT s.revoked FOR SHARE OF s,p,a) SELECT session_id,account_id,profile_id,permissions_version,username,profile_name,admin,adult,child,pin,(adult AND unlocked_until>clock_timestamp()) IS TRUE unlocked,CASE WHEN adult AND unlocked_until>clock_timestamp() THEN unlocked_until END unlocked_until,settings_approved,settings_until,shared,age_limit,party,unlock_minutes,clock_timestamp() server_time,csrf FROM locked_identity WHERE expires_at>clock_timestamp() AND NOT locked AND (NOT device OR ({authorization}))"
    );
    sqlx::query_as(sqlx::AssertSqlSafe(query))
        .bind(session)
        .bind(profile)
        .fetch_optional(connection)
        .await?
        .ok_or(ApiError(StatusCode::UNAUTHORIZED, "sign_in_required"))
}
