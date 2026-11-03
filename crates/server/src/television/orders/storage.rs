use super::models::*;
use crate::error::{ApiError, ApiResult};
use axum::http::StatusCode;
use serde_json::Value;
use sqlx::{Postgres, Transaction};
use uuid::Uuid;
pub(super) async fn definition(
    tx: &mut Transaction<'_, Postgres>,
    order: Uuid,
) -> ApiResult<Value> {
    Ok(sqlx::query_scalar("SELECT jsonb_build_object('name',o.name,'revision',o.revision,'entries',COALESCE((SELECT jsonb_agg(jsonb_build_object('id',e.id,'season',e.season,'number',e.number,'title',e.title,'special',e.special,'episode_ids',(SELECT jsonb_agg(m.episode_id ORDER BY m.position) FROM tv_order_members m WHERE m.entry_id=e.id)) ORDER BY e.position) FROM tv_order_entries e WHERE e.order_id=o.id),'[]'::jsonb)) FROM tv_orders o WHERE o.id=$1").bind(order).fetch_one(&mut **tx).await?)
}

pub(super) async fn save(
    tx: &mut Transaction<'_, Postgres>,
    id: Uuid,
    series: Uuid,
    library: Uuid,
    input: &OrderDefinition,
) -> ApiResult<()> {
    let existing: Vec<Uuid> =
        sqlx::query_scalar("SELECT id FROM tv_order_entries WHERE order_id=$1")
            .bind(id)
            .fetch_all(&mut **tx)
            .await?;
    let existing: std::collections::HashSet<_> = existing.into_iter().collect();
    if input
        .entries
        .iter()
        .filter_map(|entry| entry.id)
        .any(|entry| !existing.contains(&entry))
    {
        return Err(ApiError(StatusCode::BAD_REQUEST, "invalid_order_entry"));
    }
    replace(tx, id, series, library, input).await
}

pub(in crate::television) async fn replace(
    tx: &mut Transaction<'_, Postgres>,
    id: Uuid,
    series: Uuid,
    library: Uuid,
    input: &OrderDefinition,
) -> ApiResult<()> {
    let member_ids: Vec<Uuid> = input
        .entries
        .iter()
        .flat_map(|entry| entry.episode_ids.iter().copied())
        .collect::<std::collections::HashSet<_>>()
        .into_iter()
        .collect();
    let members: i64 = sqlx::query_scalar(
        "SELECT count(*) FROM tv_episodes WHERE series_id=$1 AND library_id=$2 AND id=ANY($3)",
    )
    .bind(series)
    .bind(library)
    .bind(&member_ids)
    .fetch_one(&mut **tx)
    .await?;
    if members != member_ids.len() as i64 {
        return Err(ApiError(StatusCode::NOT_FOUND, "unavailable"));
    }
    let previous = definition(tx, id).await?;
    if previous["revision"]
        .as_i64()
        .is_some_and(|revision| revision > 0)
    {
        sqlx::query("INSERT INTO tv_order_history(order_id,previous) VALUES($1,$2)")
            .bind(id)
            .bind(previous)
            .execute(&mut **tx)
            .await?;
    }
    sqlx::query("DELETE FROM tv_order_entries WHERE order_id=$1")
        .bind(id)
        .execute(&mut **tx)
        .await?;
    let ids: Vec<_> = input
        .entries
        .iter()
        .map(|entry| entry.id.unwrap_or_else(Uuid::new_v4))
        .collect();
    let positions: Vec<_> = (0..ids.len() as i32).collect();
    let seasons: Vec<_> = input
        .entries
        .iter()
        .map(|entry| entry.season.map(|n| n as i32))
        .collect();
    let numbers: Vec<_> = input
        .entries
        .iter()
        .map(|entry| entry.number as i32)
        .collect();
    let titles: Vec<_> = input
        .entries
        .iter()
        .map(|entry| entry.title.as_deref())
        .collect();
    let special: Vec<_> = input.entries.iter().map(|entry| entry.special).collect();
    sqlx::query("INSERT INTO tv_order_entries(id,library_id,series_id,order_id,position,season,number,title,special) SELECT u.id,$1,$2,$3,u.position,u.season,u.number,u.title,u.special FROM UNNEST($4::uuid[],$5::integer[],$6::integer[],$7::integer[],$8::text[],$9::boolean[]) AS u(id,position,season,number,title,special)").bind(library).bind(series).bind(id).bind(&ids).bind(positions).bind(seasons).bind(numbers).bind(titles).bind(special).execute(&mut **tx).await?;
    let mut member_ids = Vec::new();
    let mut entry_ids = Vec::new();
    let mut episodes = Vec::new();
    let mut positions = Vec::new();
    for (entry, id) in input.entries.iter().zip(ids) {
        for (position, episode) in entry.episode_ids.iter().enumerate() {
            member_ids.push(Uuid::new_v4());
            entry_ids.push(id);
            episodes.push(*episode);
            positions.push(position as i32);
        }
    }
    sqlx::query("INSERT INTO tv_order_members(id,library_id,series_id,entry_id,episode_id,position) SELECT u.id,$1,$2,u.entry_id,u.episode_id,u.position FROM UNNEST($3::uuid[],$4::uuid[],$5::uuid[],$6::integer[]) AS u(id,entry_id,episode_id,position)").bind(library).bind(series).bind(member_ids).bind(entry_ids).bind(episodes).bind(positions).execute(&mut **tx).await?;
    sqlx::query("UPDATE tv_orders SET name=$2,revision=revision+1 WHERE id=$1")
        .bind(id)
        .bind(input.name.trim())
        .execute(&mut **tx)
        .await?;
    Ok(())
}
