use crate::{
    AppState, auth, catalog,
    error::{ApiError, ApiResult},
};
use axum::{
    Json,
    extract::{Path, Query, State},
    http::{HeaderMap, StatusCode},
};
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};
use utoipa::ToSchema;
use uuid::Uuid;

#[derive(Clone, Deserialize, ToSchema, serde::Serialize)]
#[schema(rename_all = "camelCase")]
pub struct TelevisionMatch {
    pub series_id: Option<Uuid>,
    #[schema(max_length = 300)]
    pub series_title: Option<String>,
    pub season: Option<u32>,
    #[schema(max_items = 100)]
    pub episode_numbers: Vec<u32>,
    #[schema(max_items = 100)]
    pub absolute_episode_numbers: Vec<u32>,
}
#[derive(Serialize, Deserialize, ToSchema)]
#[schema(rename_all = "camelCase")]
pub struct TelevisionReview {
    pub item: crate::api::models::Item,
    pub reason: String,
}
#[derive(Serialize, Deserialize, ToSchema)]
#[schema(rename_all = "camelCase")]
pub struct TelevisionReviewPage {
    pub items: Vec<TelevisionReview>,
    pub next_cursor: Option<Uuid>,
}
#[derive(Deserialize, utoipa::IntoParams)]
#[into_params(rename_all = "camelCase", parameter_in=Query)]
pub struct ReviewQuery {
    pub cursor: Option<Uuid>,
    pub limit: Option<u32>,
}

#[utoipa::path(
    get,
    path = "/series/reviews",
    operation_id = "list_series_reviews",
    tag = "series",
    summary = "List episodes to identify",
    description = "Lists episode files the server could not identify with certainty and that wait for someone to pick the right series and episode.",
    params(ReviewQuery),
    responses((status = 200, description = "OK", body = TelevisionReviewPage)),
    extensions(("x-pureportal" = json!({"mcp": "catalog", "area": "library", "synonyms": ["unmatched", "unknown episodes", "fix match"]})))
)]
pub async fn reviews(
    State(state): State<AppState>,
    headers: HeaderMap,
    Query(input): Query<ReviewQuery>,
) -> ApiResult<Json<TelevisionReviewPage>> {
    let identity = auth::authenticate(&state, &headers).await?;
    identity.require_admin()?;
    let limit = input.limit.unwrap_or(50);
    if !(1..=200).contains(&limit) {
        return Err(ApiError(StatusCode::BAD_REQUEST, "invalid_catalog_query"));
    }
    if let Some(cursor) = input.cursor {
        let sql = format!(
            "SELECT EXISTS(SELECT 1 FROM tv_match_reviews r JOIN items i ON i.id=r.item_id JOIN libraries l ON l.id=i.library_id WHERE {} AND r.item_id=$4)",
            catalog::ACCESS
        );
        let found: bool = sqlx::query_scalar(sqlx::AssertSqlSafe(sql))
            .bind(identity.age_limit)
            .bind(identity.profile_id)
            .bind(identity.unlocked)
            .bind(cursor)
            .fetch_one(&state.db)
            .await?;
        if !found {
            return Err(ApiError(StatusCode::NOT_FOUND, "invalid_cursor"));
        }
    }
    let sql = format!(
        "SELECT r.item_id,r.reason FROM tv_match_reviews r JOIN items i ON i.id=r.item_id JOIN libraries l ON l.id=i.library_id WHERE {} AND ($4::uuid IS NULL OR r.item_id>$4) ORDER BY r.item_id LIMIT $5",
        catalog::ACCESS
    );
    let mut rows: Vec<(Uuid, String)> = sqlx::query_as(sqlx::AssertSqlSafe(sql))
        .bind(identity.age_limit)
        .bind(identity.profile_id)
        .bind(identity.unlocked)
        .bind(input.cursor)
        .bind(i64::from(limit) + 1)
        .fetch_all(&state.db)
        .await?;
    let more = rows.len() > limit as usize;
    rows.truncate(limit as usize);
    let cursor = more.then(|| rows.last().unwrap().0);
    let mut items = Vec::new();
    for (id, reason) in rows {
        items.push(
            json!({"item":catalog::authorize_item(&state,&identity,id).await?,"reason":reason}),
        );
    }
    crate::api::response(json!({"items":items,"next_cursor":cursor}))
}

#[utoipa::path(
    post,
    path = "/items/{id}/match-series",
    operation_id = "match_series",
    tag = "series",
    summary = "Identify an episode file",
    description = "Sets which series and episode a library item is.",
    params(("id"=Uuid,Path)),
    request_body=TelevisionMatch,
    responses((status = 200, description = "OK", body = TelevisionMatch)),
    extensions(("x-pureportal" = json!({"mcp": "catalog", "area": "library"})))
)]
pub async fn assign(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(id): Path<Uuid>,
    Json(input): Json<TelevisionMatch>,
) -> ApiResult<Json<TelevisionMatch>> {
    let saved = input.clone();
    let identity = auth::authenticate(&state, &headers).await?;
    identity.require_admin()?;
    let item = catalog::authorize_item(&state, &identity, id).await?;
    if !matches!(item["kind"].as_str(), Some("series" | "anime"))
        || input.series_id.is_some() == input.series_title.is_some()
    {
        return Err(ApiError(
            StatusCode::BAD_REQUEST,
            "invalid_television_match",
        ));
    }
    let mut metadata = item["metadata"].clone();
    for field in [
        "series_id",
        "series_title",
        "season",
        "episode_numbers",
        "absolute_episode_numbers",
        "episode_members",
    ] {
        metadata.as_object_mut().unwrap().remove(field);
    }
    if let Some(season) = input.season {
        metadata["season"] = json!(season);
    }
    if !input.episode_numbers.is_empty() {
        metadata["episode_numbers"] = json!(input.episode_numbers);
    }
    if !input.absolute_episode_numbers.is_empty() {
        metadata["absolute_episode_numbers"] = json!(input.absolute_episode_numbers);
    }
    if let Some(title) = &input.series_title {
        metadata["series_title"] = json!(title);
    }
    let numbering = super::numbering::parse(&metadata)
        .map_err(|_| ApiError(StatusCode::BAD_REQUEST, "invalid_television_match"))?;
    if numbering.episodes.is_empty() && numbering.absolute.is_empty() {
        return Err(ApiError(
            StatusCode::BAD_REQUEST,
            "invalid_television_match",
        ));
    }
    metadata.as_object_mut().unwrap().extend(
        super::numbering::fields(&numbering.members())
            .map_err(|_| ApiError(StatusCode::BAD_REQUEST, "invalid_television_match"))?
            .as_object()
            .unwrap()
            .clone(),
    );
    let library: Uuid = item["library_id"].as_str().unwrap().parse().unwrap();
    let mut tx = state.db.begin().await?;
    let (series, title, ids): (Uuid, String, Value) = if let Some(series) = input.series_id {
        sqlx::query_as(
            "SELECT id,title,external_ids FROM tv_series WHERE id=$1 AND library_id=$2 AND kind=$3",
        )
        .bind(series)
        .bind(library)
        .bind(item["kind"].as_str())
        .fetch_one(&mut *tx)
        .await?
    } else {
        let series = Uuid::new_v4();
        let title = input.series_title.unwrap().trim().to_owned();
        sqlx::query("INSERT INTO tv_series(id,library_id,identity_key,title,sort_title,kind) VALUES($1,$2,$3,$4,lower($4),$5)").bind(series).bind(library).bind(format!("user:{series}")).bind(&title).bind(item["kind"].as_str()).execute(&mut *tx).await?;
        (series, title, json!({}))
    };
    metadata["series_id"] = json!(series);
    metadata["series_title"] = json!(title);
    let mut external_ids = item["external_ids"].as_object().unwrap().clone();
    external_ids.retain(|_, v| !matches!(v["entity"].as_str(), Some("tv" | "anime")));
    external_ids.extend(ids.as_object().unwrap().clone());
    let mut locked: Vec<String> = sqlx::query_scalar("SELECT locked_fields FROM items WHERE id=$1")
        .bind(id)
        .fetch_one(&mut *tx)
        .await?;
    for field in [
        "series_id",
        "series_title",
        "season",
        "episode_numbers",
        "absolute_episode_numbers",
        "episode_members",
    ] {
        if !locked.iter().any(|f| f == field) {
            locked.push(field.to_owned());
        }
    }
    if metadata.as_object().unwrap().len() > 64 || locked.len() > 64 {
        return Err(ApiError(
            StatusCode::BAD_REQUEST,
            "invalid_television_match",
        ));
    }
    crate::metadata::edit(
        &mut tx,
        id,
        item["title"].as_str().unwrap().to_owned(),
        metadata,
        Some(Value::Object(external_ids)),
        locked,
    )
    .await
    .map_err(|_| ApiError(StatusCode::INTERNAL_SERVER_ERROR, "metadata_update_failed"))?;
    let unresolved: bool =
        sqlx::query_scalar("SELECT EXISTS(SELECT 1 FROM tv_match_reviews WHERE item_id=$1)")
            .bind(id)
            .fetch_one(&mut *tx)
            .await?;
    if unresolved {
        return Err(ApiError(
            StatusCode::CONFLICT,
            "conflicting_television_match",
        ));
    }
    tx.commit().await?;
    Ok(Json(saved))
}
