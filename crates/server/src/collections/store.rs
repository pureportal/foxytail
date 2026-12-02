use super::models::*;
use crate::{
    AppState,
    auth::{self, Identity},
    catalog,
    error::{ApiError, ApiResult},
};
use axum::http::StatusCode;
use serde_json::Value;
use sqlx::{Postgres, Transaction};
use uuid::Uuid;

pub(super) const SUMMARY: &str = "jsonb_build_object('id',c.id,'library_id',c.library_id,'name',c.name,'revision',c.revision,'protected',l.protected,'entry_count',(SELECT count(*) FROM collection_entries e WHERE e.collection_id=c.id AND num_nonnulls(e.item_id,e.series_id,e.release_id,e.movie_id)=1))";
pub(super) const CHOICE: &str = "jsonb_build_object('target',jsonb_build_object('type',t.target_type,'id',t.id),'library_id',t.library_id,'title',t.title,'kind',t.kind,'year',t.year,'protected',l.protected,'available',l.available AND t.available,'watchlisted',EXISTS(SELECT 1 FROM watchlist w WHERE w.profile_id=$2 AND (w.series_id=t.id AND t.target_type='series' OR w.movie_id=t.id AND t.target_type='movie'))) || jsonb_strip_nulls(jsonb_build_object('artwork',(SELECT jsonb_build_object('kind',link.target_kind,'id',link.target_id,'fingerprint',link.fingerprint,'backdrop_fingerprint',link.backdrop_fingerprint) FROM artwork_links link JOIN artwork_blobs blob USING(library_id,fingerprint) WHERE link.target_kind=t.target_type AND link.target_id=t.id AND link.library_id=t.library_id AND blob.ready)))";
pub(super) fn targets() -> &'static str {
    "WITH targets AS (
    SELECT 'item'::text AS target_type,i.id,i.library_id,i.title,i.kind,NULL::integer AS year,EXISTS(SELECT 1 FROM media_files f WHERE f.item_id=i.id AND f.available) AS available,item_minimum_age(i.id,i.kind,i.external_ids) AS minimum_age FROM items i
    UNION ALL SELECT 'series',s.id,s.library_id,s.title,s.kind,NULL,EXISTS(SELECT 1 FROM tv_episode_items m JOIN media_files f ON f.item_id=m.item_id JOIN tv_episodes e ON e.id=m.episode_id WHERE e.series_id=s.id AND f.available),title_minimum_age('tv',s.external_ids) FROM tv_series s
    UNION ALL SELECT 'release',r.id,r.library_id,r.title,'music',r.year,EXISTS(SELECT 1 FROM music_tracks t JOIN media_files f ON f.item_id=t.item_id WHERE t.release_id=r.id AND f.available),0 FROM music_releases r
    UNION ALL SELECT 'movie',w.id,w.library_id,w.title,'movie',w.year,EXISTS(SELECT 1 FROM movie_items m JOIN media_files f ON f.item_id=m.item_id WHERE m.movie_id=w.id AND m.edition_id IS NOT NULL AND f.available),title_minimum_age('movie',w.external_ids) FROM movie_works w WHERE EXISTS(SELECT 1 FROM movie_items m WHERE m.movie_id=w.id)
    )"
}
pub(super) fn limit(value: Option<u32>) -> ApiResult<i64> {
    let value = value.unwrap_or(50);
    if !(1..=200).contains(&value) {
        return Err(ApiError(
            StatusCode::BAD_REQUEST,
            "invalid_collection_query",
        ));
    }
    Ok(i64::from(value))
}
pub(super) fn name(value: &str) -> ApiResult<&str> {
    let value = value.trim();
    if value.is_empty() || value.chars().count() > 120 || value.chars().any(char::is_control) {
        return Err(ApiError(StatusCode::BAD_REQUEST, "invalid_collection_name"));
    }
    Ok(value)
}
pub(super) async fn library(
    tx: &mut Transaction<'_, Postgres>,
    identity: &Identity,
    id: Uuid,
) -> ApiResult<()> {
    let sql = format!(
        "SELECT l.id FROM libraries l WHERE {} AND l.id=$4 FOR SHARE OF l",
        catalog::ACCESS
    );
    sqlx::query_scalar::<_, Uuid>(sqlx::AssertSqlSafe(sql))
        .bind(identity.age_limit)
        .bind(identity.profile_id)
        .bind(identity.unlocked)
        .bind(id)
        .fetch_optional(&mut **tx)
        .await?
        .ok_or(ApiError(StatusCode::NOT_FOUND, "unavailable"))?;
    Ok(())
}
pub(super) async fn owned(
    tx: &mut Transaction<'_, Postgres>,
    identity: &Identity,
    id: Uuid,
    revision: Option<i64>,
) -> ApiResult<(Uuid, i64)> {
    let library_id: Option<Uuid> =
        sqlx::query_scalar("SELECT library_id FROM collections WHERE id=$1 AND profile_id=$2 AND library_id IS NOT NULL")
            .bind(id)
            .bind(identity.profile_id)
            .fetch_optional(&mut **tx)
            .await?;
    library(
        tx,
        identity,
        library_id.ok_or(ApiError(StatusCode::NOT_FOUND, "unavailable"))?,
    )
    .await?;
    let row: Option<(Uuid, i64)> = sqlx::query_as(
        "SELECT library_id,revision FROM collections WHERE id=$1 AND profile_id=$2 AND library_id IS NOT NULL FOR UPDATE",
    )
    .bind(id)
    .bind(identity.profile_id)
    .fetch_optional(&mut **tx)
    .await?;
    let (library_id, current) = row.ok_or(ApiError(StatusCode::NOT_FOUND, "unavailable"))?;
    if revision.is_some_and(|revision| revision != current) {
        return Err(ApiError(StatusCode::CONFLICT, "collection_changed"));
    }
    Ok((library_id, current))
}
pub(super) async fn fresh(
    tx: &mut Transaction<'_, Postgres>,
    identity: &Identity,
) -> ApiResult<Identity> {
    auth::session_identity(tx, identity.session_id, identity.profile_id).await
}
pub(super) async fn summary(tx: &mut Transaction<'_, Postgres>, id: Uuid) -> ApiResult<Value> {
    let sql = format!(
        "SELECT {SUMMARY} FROM collections c JOIN libraries l ON l.id=c.library_id WHERE c.id=$1"
    );
    Ok(sqlx::query_scalar(sqlx::AssertSqlSafe(sql))
        .bind(id)
        .fetch_one(&mut **tx)
        .await?)
}
pub(super) async fn target(
    state: &AppState,
    identity: &Identity,
    target: CollectionTarget,
) -> ApiResult<(Uuid, Value)> {
    let (kind, id) = target.key();
    let sql = format!(
        "{} SELECT t.library_id,{CHOICE} FROM targets t JOIN libraries l ON l.id=t.library_id WHERE {} AND {} AND t.target_type=$4 AND t.id=$5",
        targets(),
        catalog::ACCESS,
        catalog::TARGET_AGE_ALLOWED
    );
    sqlx::query_as(sqlx::AssertSqlSafe(sql))
        .bind(identity.age_limit)
        .bind(identity.profile_id)
        .bind(identity.unlocked)
        .bind(kind)
        .bind(id)
        .fetch_optional(&state.db)
        .await?
        .ok_or(ApiError(StatusCode::NOT_FOUND, "unavailable"))
}

pub(super) async fn lock_target(
    tx: &mut Transaction<'_, Postgres>,
    target: CollectionTarget,
    library_id: Uuid,
) -> ApiResult<()> {
    let (_, id) = target.key();
    let table = match target {
        CollectionTarget::Item(_) => "items",
        CollectionTarget::Series(_) => "tv_series",
        CollectionTarget::Release(_) => "music_releases",
        CollectionTarget::Movie(_) => "movie_works",
    };
    let sql = format!("SELECT id FROM {table} WHERE id=$1 AND library_id=$2 FOR KEY SHARE");
    sqlx::query_scalar::<_, Uuid>(sqlx::AssertSqlSafe(sql))
        .bind(id)
        .bind(library_id)
        .fetch_optional(&mut **tx)
        .await?
        .ok_or(ApiError(StatusCode::NOT_FOUND, "unavailable"))?;
    Ok(())
}
