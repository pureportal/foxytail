use super::models::Target;
use crate::{
    auth::Identity,
    catalog,
    error::{ApiError, ApiResult},
};
use axum::http::StatusCode;
use uuid::Uuid;

pub(super) async fn authorize(
    connection: &mut sqlx::PgConnection,
    identity: &Identity,
    target: Target,
) -> ApiResult<Uuid> {
    use super::models::ArtworkKind;
    let (table, alias, _) = target.kind.relation();
    let filter = match target.kind {
        ArtworkKind::Item => catalog::ACCESS.to_owned(),
        ArtworkKind::Movie => format!(
            "{} AND {}",
            catalog::ACCESS,
            crate::movies::catalog::PRESENT
        ),
        ArtworkKind::Series => crate::television::catalog::series_filter(),
        ArtworkKind::Release => crate::music::catalog::release_filter(),
        ArtworkKind::Artist => crate::music::catalog::artist_filter(),
    };
    let sql = format!(
        "SELECT {alias}.library_id FROM {table} {alias} JOIN libraries l ON l.id={alias}.library_id WHERE {filter} AND {alias}.id=$4"
    );
    sqlx::query_scalar(sqlx::AssertSqlSafe(sql))
        .bind(identity.age_limit)
        .bind(identity.profile_id)
        .bind(identity.unlocked)
        .bind(target.id)
        .fetch_optional(connection)
        .await?
        .ok_or(ApiError(StatusCode::NOT_FOUND, "unavailable"))
}
