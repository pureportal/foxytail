use super::{
    models::*,
    storage::{definition, save},
};
use crate::{
    AppState, auth,
    error::{ApiError, ApiResult},
};
use axum::{
    Json,
    extract::{Path, State},
    http::{HeaderMap, StatusCode},
};
use serde_json::{Value, json};
use uuid::Uuid;
#[utoipa::path(get,path="/api/v1/television/series/{id}/order-members",operation_id="television_order_members",tag="television",params(("id"=Uuid,Path),ChoiceQuery),responses((status=200,body=EpisodeChoicePage),(status="default",body=crate::api::models::Error)),security(("bearer"=[]),("cookie"=[])))]
pub async fn members(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(id): Path<Uuid>,
    axum::extract::Query(input): axum::extract::Query<ChoiceQuery>,
) -> ApiResult<Json<EpisodeChoicePage>> {
    let identity = auth::authenticate(&state, &headers).await?;
    crate::television::catalog::authorize(&state, &identity, id).await?;
    let limit = input.limit.unwrap_or(50);
    if !(1..=200).contains(&limit) {
        return Err(ApiError(StatusCode::BAD_REQUEST, "invalid_catalog_query"));
    }
    if let Some(cursor) = input.cursor {
        let exists: bool = sqlx::query_scalar(
            "SELECT EXISTS(SELECT 1 FROM tv_episodes WHERE id=$1 AND series_id=$2)",
        )
        .bind(cursor)
        .bind(id)
        .fetch_one(&state.db)
        .await?;
        if !exists {
            return Err(ApiError(StatusCode::NOT_FOUND, "invalid_cursor"));
        }
    }
    let mut rows:Vec<Value>=sqlx::query_scalar("SELECT jsonb_build_object('id',e.id,'season',n.number,'number',e.number,'absolute_number',e.absolute_number,'title',(SELECT x.title FROM tv_episode_expectations x WHERE x.episode_id=e.id ORDER BY CASE WHEN source_key='user' THEN 0 ELSE 1 END,source_key LIMIT 1)) FROM tv_episodes e LEFT JOIN tv_seasons n ON n.id=e.season_id WHERE e.series_id=$1 AND ($2::uuid IS NULL OR e.id>$2) ORDER BY e.id LIMIT $3").bind(id).bind(input.cursor).bind(i64::from(limit)+1).fetch_all(&state.db).await?;
    let more = rows.len() > limit as usize;
    rows.truncate(limit as usize);
    crate::api::response(
        json!({"next_cursor":more.then(||&rows.last().unwrap()["id"]),"items":rows}),
    )
}

pub(in crate::television) async fn authorize(
    state: &AppState,
    identity: &auth::Identity,
    id: Uuid,
) -> ApiResult<(Uuid, Uuid, i64)> {
    let row: (Uuid, Uuid, i64) =
        sqlx::query_as("SELECT series_id,library_id,revision FROM tv_orders WHERE id=$1")
            .bind(id)
            .fetch_one(&state.db)
            .await?;
    crate::television::catalog::authorize(state, identity, row.0).await?;
    Ok(row)
}

#[utoipa::path(get,path="/api/v1/television/series/{id}/orders",operation_id="television_orders",tag="television",params(("id"=Uuid,Path)),responses((status=200,body=Vec<TelevisionOrder>),(status="default",body=crate::api::models::Error)),security(("bearer"=[]),("cookie"=[])))]
pub async fn list(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(id): Path<Uuid>,
) -> ApiResult<Json<Vec<TelevisionOrder>>> {
    let identity = auth::authenticate(&state, &headers).await?;
    crate::television::catalog::authorize(&state, &identity, id).await?;
    let rows:Vec<Value>=sqlx::query_scalar("SELECT jsonb_build_object('id',o.id,'series_id',o.series_id,'name',o.name,'revision',o.revision,'entry_count',(SELECT count(*) FROM tv_order_entries e WHERE e.order_id=o.id)) FROM tv_orders o WHERE o.series_id=$1 ORDER BY lower(o.name),o.id LIMIT 50").bind(id).fetch_all(&state.db).await?;
    crate::api::response(json!(rows))
}

#[utoipa::path(post,path="/api/v1/television/series/{id}/orders",operation_id="television_create_order",tag="television",params(("id"=Uuid,Path)),request_body=OrderDefinition,responses((status=200,body=TelevisionOrder),(status="default",body=crate::api::models::Error)),security(("bearer"=[]),("cookie"=[],"csrf"=[])))]
pub async fn create(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(id): Path<Uuid>,
    Json(input): Json<OrderDefinition>,
) -> ApiResult<Json<TelevisionOrder>> {
    let identity = auth::authenticate(&state, &headers).await?;
    identity.require_admin()?;
    let series = crate::television::catalog::authorize(&state, &identity, id).await?;
    validate(&input)?;
    if input.revision != 0 || input.entries.iter().any(|e| e.id.is_some()) {
        return Err(ApiError(StatusCode::BAD_REQUEST, "invalid_episode_order"));
    }
    let library = series["library_id"]
        .as_str()
        .unwrap()
        .parse::<Uuid>()
        .unwrap();
    let order = Uuid::new_v4();
    let mut tx = state.db.begin().await?;
    sqlx::query("SELECT id FROM tv_series WHERE id=$1 FOR UPDATE")
        .bind(id)
        .execute(&mut *tx)
        .await?;
    let count: i64 = sqlx::query_scalar("SELECT count(*) FROM tv_orders WHERE series_id=$1")
        .bind(id)
        .fetch_one(&mut *tx)
        .await?;
    if count >= 50 {
        return Err(ApiError(StatusCode::CONFLICT, "episode_order_limit"));
    }
    sqlx::query(
        "INSERT INTO tv_orders(id,library_id,series_id,name,revision) VALUES($1,$2,$3,$4,0)",
    )
    .bind(order)
    .bind(library)
    .bind(id)
    .bind(input.name.trim())
    .execute(&mut *tx)
    .await?;
    save(&mut tx, order, id, library, &input).await?;
    tx.commit().await?;
    crate::api::response(
        json!({"id":order,"series_id":id,"name":input.name.trim(),"revision":1,"entry_count":input.entries.len()}),
    )
}

#[utoipa::path(get,path="/api/v1/television/orders/{id}",operation_id="television_order",tag="television",params(("id"=Uuid,Path)),responses((status=200,body=OrderDefinition),(status="default",body=crate::api::models::Error)),security(("bearer"=[]),("cookie"=[])))]
pub async fn inspect(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(id): Path<Uuid>,
) -> ApiResult<Json<OrderDefinition>> {
    let identity = auth::authenticate(&state, &headers).await?;
    authorize(&state, &identity, id).await?;
    let mut tx = state.db.begin().await?;
    let value = definition(&mut tx, id).await?;
    tx.commit().await?;
    crate::api::response(value)
}

#[utoipa::path(put,path="/api/v1/television/orders/{id}",operation_id="television_update_order",tag="television",params(("id"=Uuid,Path)),request_body=OrderDefinition,responses((status=204),(status="default",body=crate::api::models::Error)),security(("bearer"=[]),("cookie"=[],"csrf"=[])))]
pub async fn update(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(id): Path<Uuid>,
    Json(input): Json<OrderDefinition>,
) -> ApiResult<StatusCode> {
    let identity = auth::authenticate(&state, &headers).await?;
    identity.require_admin()?;
    let (series, library, _) = authorize(&state, &identity, id).await?;
    validate(&input)?;
    let mut tx = state.db.begin().await?;
    let revision: i64 = sqlx::query_scalar("SELECT revision FROM tv_orders WHERE id=$1 FOR UPDATE")
        .bind(id)
        .fetch_one(&mut *tx)
        .await?;
    if input.revision != revision {
        return Err(ApiError(StatusCode::CONFLICT, "episode_order_changed"));
    }
    save(&mut tx, id, series, library, &input).await?;
    tx.commit().await?;
    Ok(StatusCode::NO_CONTENT)
}

#[utoipa::path(delete,path="/api/v1/television/orders/{id}",operation_id="television_delete_order",tag="television",params(("id"=Uuid,Path)),responses((status=204),(status="default",body=crate::api::models::Error)),security(("bearer"=[]),("cookie"=[],"csrf"=[])))]
pub async fn delete(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(id): Path<Uuid>,
) -> ApiResult<StatusCode> {
    let identity = auth::authenticate(&state, &headers).await?;
    identity.require_admin()?;
    authorize(&state, &identity, id).await?;
    let mut tx = state.db.begin().await?;
    sqlx::query("SELECT id FROM tv_orders WHERE id=$1 FOR UPDATE")
        .bind(id)
        .execute(&mut *tx)
        .await?;
    let used: bool =
        sqlx::query_scalar("SELECT EXISTS(SELECT 1 FROM tv_order_preferences WHERE order_id=$1) OR EXISTS(SELECT 1 FROM tv_playback_queues WHERE order_id=$1)")
            .bind(id)
            .fetch_one(&mut *tx)
            .await?;
    if used {
        return Err(ApiError(StatusCode::CONFLICT, "episode_order_in_use"));
    }
    sqlx::query("DELETE FROM tv_orders WHERE id=$1")
        .bind(id)
        .execute(&mut *tx)
        .await?;
    tx.commit().await?;
    Ok(StatusCode::NO_CONTENT)
}

#[utoipa::path(put,path="/api/v1/television/series/{id}/order",operation_id="television_select_order",tag="television",params(("id"=Uuid,Path)),request_body=OrderSelection,responses((status=204),(status="default",body=crate::api::models::Error)),security(("bearer"=[]),("cookie"=[],"csrf"=[])))]
pub async fn select(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(id): Path<Uuid>,
    Json(input): Json<OrderSelection>,
) -> ApiResult<StatusCode> {
    let identity = auth::authenticate(&state, &headers).await?;
    let series = crate::television::catalog::authorize(&state, &identity, id).await?;
    if input.basis.is_some() == input.order_id.is_some() {
        return Err(ApiError(StatusCode::BAD_REQUEST, "invalid_episode_order"));
    }
    if let Some(order) = input.order_id {
        let row = authorize(&state, &identity, order).await?;
        if row.0 != id {
            return Err(ApiError(StatusCode::NOT_FOUND, "unavailable"));
        }
    }
    sqlx::query("INSERT INTO tv_order_preferences(profile_id,series_id,library_id,basis,order_id) VALUES($1,$2,$3,$4,$5) ON CONFLICT(profile_id,series_id) DO UPDATE SET basis=$4,order_id=$5").bind(identity.profile_id).bind(id).bind(series["library_id"].as_str().unwrap().parse::<Uuid>().unwrap()).bind(input.basis.map(|b|b.value())).bind(input.order_id).execute(&state.db).await?;
    Ok(StatusCode::NO_CONTENT)
}
