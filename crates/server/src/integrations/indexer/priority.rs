use crate::{
    AppState, auth,
    error::{ApiError, ApiResult},
};
use axum::{
    Json,
    extract::State,
    http::{HeaderMap, StatusCode},
};
use serde::Deserialize;
use std::collections::HashSet;
use uuid::Uuid;

#[derive(Clone, Copy, Debug, PartialEq, Eq, sqlx::FromRow)]
pub(crate) struct Ranked {
    pub id: Uuid,
    pub enabled: bool,
}

pub(crate) async fn ordered(connection: &mut sqlx::PgConnection) -> ApiResult<Vec<Ranked>> {
    Ok(sqlx::query_as(
        "SELECT id,enabled FROM integrations WHERE kind='newznab' ORDER BY priority,name,id",
    )
    .fetch_all(connection)
    .await?)
}

pub(crate) fn current(order: &[Ranked], cursor: Option<Uuid>) -> Option<Uuid> {
    let start = cursor
        .and_then(|id| order.iter().position(|entry| entry.id == id))
        .unwrap_or(0);
    order[start..]
        .iter()
        .find(|entry| entry.enabled)
        .map(|entry| entry.id)
}

pub(crate) fn after(order: &[Ranked], indexer: Uuid) -> Option<Uuid> {
    let start = order
        .iter()
        .position(|entry| entry.id == indexer)
        .map_or(order.len(), |position| position + 1);
    order[start..]
        .iter()
        .find(|entry| entry.enabled)
        .map(|entry| entry.id)
}

#[derive(Deserialize, utoipa::ToSchema, serde::Serialize)]
#[schema(rename_all = "camelCase")]
#[serde(deny_unknown_fields)]
pub struct IndexerPriorityInput {
    #[schema(max_items = 256)]
    pub indexer_ids: Vec<Uuid>,
}

#[utoipa::path(
    put,
    path = "/settings/indexer-priority",
    operation_id = "update_indexer_priority",
    tag = "settings",
    summary = "Order the indexers",
    description = "Sets the order in which indexers are searched and preferred. Administrators with approved settings access only.",
    request_body = IndexerPriorityInput,
    responses((status = 200, description = "OK", body = IndexerPriorityInput)),
    extensions(("x-pureportal" = json!({"mcp": "excluded", "area": "downloads", "reason": "Server settings take the administrator's PIN or password"})))
)]
pub async fn update(
    State(state): State<AppState>,
    headers: HeaderMap,
    Json(input): Json<IndexerPriorityInput>,
) -> ApiResult<Json<IndexerPriorityInput>> {
    auth::authenticate(&state, &headers)
        .await?
        .require_settings()?;
    let mut tx = state.db.begin().await?;
    let existing: HashSet<Uuid> = sqlx::query_scalar(
        "SELECT id FROM integrations WHERE kind='newznab' ORDER BY id FOR UPDATE",
    )
    .fetch_all(&mut *tx)
    .await?
    .into_iter()
    .collect();
    let requested: HashSet<Uuid> = input.indexer_ids.iter().copied().collect();
    if requested.len() != input.indexer_ids.len() || requested != existing {
        return Err(ApiError(
            StatusCode::BAD_REQUEST,
            "invalid_indexer_priority",
        ));
    }
    sqlx::query("UPDATE integrations SET priority=ranked.position FROM unnest($1::uuid[]) WITH ORDINALITY ranked(id,position) WHERE integrations.id=ranked.id")
        .bind(&input.indexer_ids)
        .execute(&mut *tx)
        .await?;
    tx.commit().await?;
    Ok(Json(input))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn order() -> (Vec<Ranked>, [Uuid; 3]) {
        let ids = [Uuid::new_v4(), Uuid::new_v4(), Uuid::new_v4()];
        (
            vec![
                Ranked {
                    id: ids[0],
                    enabled: true,
                },
                Ranked {
                    id: ids[1],
                    enabled: false,
                },
                Ranked {
                    id: ids[2],
                    enabled: true,
                },
            ],
            ids,
        )
    }

    #[test]
    fn cycles_start_with_the_highest_enabled_indexer() {
        let (mut order, ids) = order();
        assert_eq!(current(&order, None), Some(ids[0]));
        order[0].enabled = false;
        assert_eq!(current(&order, None), Some(ids[2]));
        assert_eq!(current(&order, Some(Uuid::new_v4())), Some(ids[2]));
    }

    #[test]
    fn disabled_cursor_moves_to_the_next_enabled_indexer() {
        let (order, ids) = order();
        assert_eq!(current(&order, Some(ids[1])), Some(ids[2]));
        assert_eq!(current(&order, Some(ids[2])), Some(ids[2]));
    }

    #[test]
    fn fallback_skips_disabled_indexers_and_ends_after_the_last() {
        let (order, ids) = order();
        assert_eq!(after(&order, ids[0]), Some(ids[2]));
        assert_eq!(after(&order, ids[2]), None);
        assert_eq!(after(&order, Uuid::new_v4()), None);
    }
}
