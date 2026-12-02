use super::{models::*, store::*};
use crate::{
    AppState, auth, catalog,
    error::{ApiError, ApiResult},
};
use axum::{
    Json,
    extract::{Path, Query, State},
    http::{HeaderMap, StatusCode},
};
use serde_json::{Value, json};
use uuid::Uuid;

#[utoipa::path(get,path="/api/v1/collections",operation_id="collections_list",tag="collections",params(CollectionQuery),responses((status=200,body=CollectionPage),(status="default",body=crate::api::models::Error)),security(("bearer"=[]),("cookie"=[])))]
pub async fn list(
    State(state): State<AppState>,
    headers: HeaderMap,
    Query(input): Query<CollectionQuery>,
) -> ApiResult<Json<CollectionPage>> {
    let identity = auth::authenticate(&state, &headers).await?;
    let limit = limit(input.limit)?;
    let filter = format!(
        "{} AND c.profile_id=$2 AND ($4::uuid IS NULL OR c.library_id=$4)",
        catalog::ACCESS
    );
    let anchor: Option<(String, Uuid)> = if let Some(cursor) = input.cursor {
        let sql = format!(
            "SELECT lower(c.name),c.id FROM collections c JOIN libraries l ON l.id=c.library_id WHERE {filter} AND c.id=$5"
        );
        Some(
            sqlx::query_as(sqlx::AssertSqlSafe(sql))
                .bind(identity.age_limit)
                .bind(identity.profile_id)
                .bind(identity.unlocked)
                .bind(input.library_id)
                .bind(cursor)
                .fetch_optional(&state.db)
                .await?
                .ok_or(ApiError(StatusCode::NOT_FOUND, "invalid_cursor"))?,
        )
    } else {
        None
    };
    let sql = format!(
        "SELECT {SUMMARY} FROM collections c JOIN libraries l ON l.id=c.library_id WHERE {filter} AND ($6::uuid IS NULL OR (lower(c.name),c.id)>($5,$6)) ORDER BY lower(c.name),c.id LIMIT $7"
    );
    let mut rows: Vec<Value> = sqlx::query_scalar(sqlx::AssertSqlSafe(sql))
        .bind(identity.age_limit)
        .bind(identity.profile_id)
        .bind(identity.unlocked)
        .bind(input.library_id)
        .bind(anchor.as_ref().map(|a| &a.0))
        .bind(anchor.as_ref().map(|a| a.1))
        .bind(limit + 1)
        .fetch_all(&state.db)
        .await?;
    let more = rows.len() as i64 > limit;
    rows.truncate(limit as usize);
    crate::api::response(
        json!({"items":rows,"next_cursor":more.then(||&rows.last().unwrap()["id"])}),
    )
}

#[utoipa::path(post,path="/api/v1/collections",operation_id="collections_create",tag="collections",request_body=CollectionInput,responses((status=200,body=Collection),(status="default",body=crate::api::models::Error)),security(("bearer"=[]),("cookie"=[],"csrf"=[])))]
pub async fn create(
    State(state): State<AppState>,
    headers: HeaderMap,
    Json(input): Json<CollectionInput>,
) -> ApiResult<Json<Collection>> {
    let identity = auth::authenticate(&state, &headers).await?;
    let name = name(&input.name)?;
    let mut tx = state.db.begin().await?;
    let identity = fresh(&mut tx, &identity).await?;
    library(&mut tx, &identity, input.library_id).await?;
    sqlx::query("SELECT pg_advisory_xact_lock(hashtextextended(current_schema() || ':collections:' || $1,0))").bind(identity.profile_id.to_string()).execute(&mut *tx).await?;
    let count: i64 = sqlx::query_scalar("SELECT count(*) FROM collections WHERE profile_id=$1")
        .bind(identity.profile_id)
        .fetch_one(&mut *tx)
        .await?;
    if count >= 250 {
        return Err(ApiError(StatusCode::CONFLICT, "collection_limit"));
    }
    let id = Uuid::new_v4();
    sqlx::query("INSERT INTO collections(id,profile_id,library_id,name) VALUES($1,$2,$3,$4)")
        .bind(id)
        .bind(identity.profile_id)
        .bind(input.library_id)
        .bind(name)
        .execute(&mut *tx)
        .await?;
    let value = summary(&mut tx, id).await?;
    tx.commit().await?;
    crate::api::response(value)
}

#[utoipa::path(put,path="/api/v1/collections/{id}",operation_id="collections_rename",tag="collections",params(("id"=Uuid,Path)),request_body=CollectionName,responses((status=200,body=Collection),(status="default",body=crate::api::models::Error)),security(("bearer"=[]),("cookie"=[],"csrf"=[])))]
pub async fn rename(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(id): Path<Uuid>,
    Json(input): Json<CollectionName>,
) -> ApiResult<Json<Collection>> {
    let identity = auth::authenticate(&state, &headers).await?;
    let name = name(&input.name)?;
    let mut tx = state.db.begin().await?;
    let identity = fresh(&mut tx, &identity).await?;
    owned(&mut tx, &identity, id, Some(input.revision)).await?;
    sqlx::query("UPDATE collections SET name=$2,revision=revision+1 WHERE id=$1")
        .bind(id)
        .bind(name)
        .execute(&mut *tx)
        .await?;
    let value = summary(&mut tx, id).await?;
    tx.commit().await?;
    crate::api::response(value)
}

#[utoipa::path(delete,path="/api/v1/collections/{id}",operation_id="collections_delete",tag="collections",params(("id"=Uuid,Path)),request_body=CollectionRevision,responses((status=204),(status="default",body=crate::api::models::Error)),security(("bearer"=[]),("cookie"=[],"csrf"=[])))]
pub async fn delete(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(id): Path<Uuid>,
    Json(input): Json<CollectionRevision>,
) -> ApiResult<StatusCode> {
    let identity = auth::authenticate(&state, &headers).await?;
    let mut tx = state.db.begin().await?;
    let identity = fresh(&mut tx, &identity).await?;
    owned(&mut tx, &identity, id, Some(input.revision)).await?;
    sqlx::query("DELETE FROM collections WHERE id=$1")
        .bind(id)
        .execute(&mut *tx)
        .await?;
    tx.commit().await?;
    Ok(StatusCode::NO_CONTENT)
}

#[utoipa::path(get,path="/api/v1/collections/choices",operation_id="collections_choices",tag="collections",params(ChoiceQuery),responses((status=200,body=CollectionChoicePage),(status="default",body=crate::api::models::Error)),security(("bearer"=[]),("cookie"=[])))]
pub async fn choices(
    State(state): State<AppState>,
    headers: HeaderMap,
    Query(input): Query<ChoiceQuery>,
) -> ApiResult<Json<CollectionChoicePage>> {
    let identity = auth::authenticate(&state, &headers).await?;
    let limit = limit(input.limit)?;
    if input.query.chars().count() > 200 || input.query.chars().any(char::is_control) {
        return Err(ApiError(
            StatusCode::BAD_REQUEST,
            "invalid_collection_query",
        ));
    }
    let kind = match input.kind {
        ChoiceKind::Movie => "t.target_type='movie'",
        ChoiceKind::Series => "t.target_type='series'",
        ChoiceKind::Music => "t.target_type='release'",
        ChoiceKind::Book => {
            "t.target_type='item' AND t.kind IN ('book','children','comic','manga')"
        }
        ChoiceKind::Adult => "t.target_type='item' AND t.kind='adult'",
    };
    let filter = format!(
        "{} AND {} AND ($4::uuid IS NULL OR t.library_id=$4) AND ($5='' OR t.title ILIKE '%' || $5 || '%') AND {kind}",
        catalog::ACCESS,
        catalog::TARGET_AGE_ALLOWED
    );
    let anchor: Option<(String, String, Uuid)> = if let Some(cursor) = input.cursor {
        let (kind, id) = cursor
            .split_once(':')
            .ok_or(ApiError(StatusCode::BAD_REQUEST, "invalid_cursor"))?;
        if !matches!(kind, "item" | "series" | "release" | "movie") {
            return Err(ApiError(StatusCode::BAD_REQUEST, "invalid_cursor"));
        }
        let id: Uuid = id
            .parse()
            .map_err(|_| ApiError(StatusCode::BAD_REQUEST, "invalid_cursor"))?;
        let sql = format!(
            "{} SELECT lower(t.title),t.target_type,t.id FROM targets t JOIN libraries l ON l.id=t.library_id WHERE {filter} AND t.target_type=$6 AND t.id=$7",
            targets()
        );
        Some(
            sqlx::query_as(sqlx::AssertSqlSafe(sql))
                .bind(identity.age_limit)
                .bind(identity.profile_id)
                .bind(identity.unlocked)
                .bind(input.library_id)
                .bind(&input.query)
                .bind(kind)
                .bind(id)
                .fetch_optional(&state.db)
                .await?
                .ok_or(ApiError(StatusCode::NOT_FOUND, "invalid_cursor"))?,
        )
    } else {
        None
    };
    let sql = format!(
        "{} SELECT {CHOICE} FROM targets t JOIN libraries l ON l.id=t.library_id WHERE {filter} AND ($8::uuid IS NULL OR (lower(t.title),t.target_type,t.id)>($6,$7,$8)) ORDER BY lower(t.title),t.target_type,t.id LIMIT $9",
        targets()
    );
    let mut rows: Vec<Value> = sqlx::query_scalar(sqlx::AssertSqlSafe(sql))
        .bind(identity.age_limit)
        .bind(identity.profile_id)
        .bind(identity.unlocked)
        .bind(input.library_id)
        .bind(input.query)
        .bind(anchor.as_ref().map(|a| &a.0))
        .bind(anchor.as_ref().map(|a| &a.1))
        .bind(anchor.as_ref().map(|a| a.2))
        .bind(limit + 1)
        .fetch_all(&state.db)
        .await?;
    let more = rows.len() as i64 > limit;
    rows.truncate(limit as usize);
    let cursor = more.then(|| {
        let target = &rows.last().unwrap()["target"];
        format!(
            "{}:{}",
            target["type"].as_str().unwrap(),
            target["id"].as_str().unwrap()
        )
    });
    crate::api::response(json!({"items":rows,"next_cursor":cursor}))
}
