use crate::{
    auth,
    catalog::ACCESS,
    error::{ApiError, ApiResult},
};
use axum::http::StatusCode;
use std::collections::HashSet;
use uuid::Uuid;
pub mod catalog;
pub mod discover;
pub mod entities;
pub mod index;
pub mod metadata;
pub mod models;
pub mod playlists;
pub mod queue;
pub(crate) mod sources;
pub mod tags;

async fn validate_tracks_in(
    connection: &mut sqlx::PgConnection,
    identity: &auth::Identity,
    ids: &[Uuid],
) -> ApiResult<()> {
    let unique: HashSet<_> = ids.iter().copied().collect();
    let sql = format!(
        "SELECT count(*) FROM items i JOIN libraries l ON l.id=i.library_id WHERE {} AND NOT l.protected AND i.kind='music' AND i.id=ANY($4)",
        ACCESS
    );
    let count: i64 = sqlx::query_scalar(sqlx::AssertSqlSafe(sql))
        .bind(identity.age_limit)
        .bind(identity.profile_id)
        .bind(identity.unlocked)
        .bind(ids)
        .fetch_one(connection)
        .await?;
    if count as usize != unique.len() {
        return Err(ApiError(StatusCode::BAD_REQUEST, "invalid_music_tracks"));
    }
    Ok(())
}
