use super::{catalog::limit, models::*};
use crate::{
    AppState, auth, catalog,
    error::{ApiError, ApiResult},
};
use axum::{
    Json,
    extract::{Path, Query, State},
    http::{HeaderMap, StatusCode},
};
use serde::Deserialize;
use serde_json::{Value, json};
use uuid::Uuid;

#[derive(Deserialize, utoipa::IntoParams)]
#[serde(deny_unknown_fields)]
#[into_params(rename_all = "camelCase", parameter_in=Query)]
pub struct ReviewQuery {
    pub cursor: Option<Uuid>,
    pub limit: Option<u32>,
}
#[derive(Deserialize, utoipa::ToSchema, serde::Serialize)]
#[schema(rename_all = "camelCase")]
#[serde(deny_unknown_fields)]
pub struct MovieMatch {
    pub movie_id: Uuid,
    #[schema(max_length = 100)]
    pub edition: Option<String>,
    pub extra_type: Option<ExtraType>,
}

#[utoipa::path(
    get,
    path = "/movies/reviews",
    operation_id = "list_movie_reviews",
    tag = "movies",
    summary = "List movies to identify",
    description = "Lists movie files the server could not identify with certainty and that wait for someone to pick the right title.",
    params(ReviewQuery),
    responses((status = 200, description = "OK", body = MovieReviewPage)),
    extensions(("x-pureportal" = json!({"mcp": "catalog", "area": "library", "synonyms": ["unmatched", "unknown movies", "fix match"]})))
)]
pub async fn reviews(
    State(state): State<AppState>,
    headers: HeaderMap,
    Query(input): Query<ReviewQuery>,
) -> ApiResult<Json<MovieReviewPage>> {
    let identity = auth::authenticate(&state, &headers).await?;
    identity.require_admin()?;
    let limit = limit(input.limit)?;
    let joins = "movie_match_reviews r JOIN items i ON i.id=r.item_id JOIN libraries l ON l.id=i.library_id LEFT JOIN progress p ON p.item_id=i.id AND p.profile_id=$2";
    if let Some(cursor) = input.cursor {
        let sql = format!(
            "SELECT EXISTS(SELECT 1 FROM {joins} WHERE {} AND r.item_id=$4)",
            catalog::ACCESS
        );
        if !sqlx::query_scalar::<_, bool>(sqlx::AssertSqlSafe(sql))
            .bind(identity.age_limit)
            .bind(identity.profile_id)
            .bind(identity.unlocked)
            .bind(cursor)
            .fetch_one(&state.db)
            .await?
        {
            return Err(ApiError(StatusCode::NOT_FOUND, "invalid_cursor"));
        }
    }
    let sql = format!(
        "SELECT jsonb_build_object('item',{},'reason',r.reason) FROM {joins} WHERE {} AND ($4::uuid IS NULL OR r.item_id>$4) ORDER BY r.item_id LIMIT $5",
        catalog::ITEM_VALUE,
        catalog::ACCESS
    );
    let mut rows: Vec<Value> = sqlx::query_scalar(sqlx::AssertSqlSafe(sql))
        .bind(identity.age_limit)
        .bind(identity.profile_id)
        .bind(identity.unlocked)
        .bind(input.cursor)
        .bind(limit + 1)
        .fetch_all(&state.db)
        .await?;
    let more = rows.len() as i64 > limit;
    rows.truncate(limit as usize);
    crate::api::response(
        json!({"items":rows,"next_cursor":more.then(||&rows.last().unwrap()["item"]["id"])}),
    )
}

#[utoipa::path(
    post,
    path = "/items/{id}/match-movie",
    operation_id = "match_movie",
    tag = "movies",
    summary = "Identify a movie file",
    description = "Sets which movie a library item is, using a provider reference from `find_titles`.",
    params(("id"=Uuid,Path)),
    request_body=MovieMatch,
    responses((status = 200, description = "OK", body = MovieMatch)),
    extensions(("x-pureportal" = json!({"mcp": "catalog", "area": "library", "synonyms": ["fix match", "identify"]})))
)]
pub async fn assign(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(id): Path<Uuid>,
    Json(input): Json<MovieMatch>,
) -> ApiResult<Json<MovieMatch>> {
    let identity = auth::authenticate(&state, &headers).await?;
    identity.require_admin()?;
    let item = catalog::authorize_item(&state, &identity, id).await?;
    if item["kind"] != "movie" {
        return Err(ApiError(StatusCode::NOT_FOUND, "unavailable"));
    }
    let mut tx = state.db.begin().await?;
    let identity =
        auth::session_identity(&mut tx, identity.session_id, identity.profile_id).await?;
    identity.require_admin()?;
    let library: Uuid = serde_json::from_value(item["library_id"].clone())
        .map_err(|_| ApiError(StatusCode::INTERNAL_SERVER_ERROR, "invalid_movie_data"))?;
    let sql = format!(
        "SELECT l.id FROM libraries l WHERE {} AND l.id=$4 FOR SHARE",
        catalog::ACCESS
    );
    if sqlx::query_scalar::<_, Uuid>(sqlx::AssertSqlSafe(sql))
        .bind(identity.age_limit)
        .bind(identity.profile_id)
        .bind(identity.unlocked)
        .bind(library)
        .fetch_optional(&mut *tx)
        .await?
        .is_none()
    {
        return Err(ApiError(StatusCode::NOT_FOUND, "unavailable"));
    }
    let target: Option<Uuid> = sqlx::query_scalar(
        "SELECT id FROM movie_works WHERE id=$1 AND library_id=$2 FOR KEY SHARE",
    )
    .bind(input.movie_id)
    .bind(library)
    .fetch_optional(&mut *tx)
    .await?;
    if target.is_none() {
        return Err(ApiError(StatusCode::NOT_FOUND, "unavailable"));
    }
    let (title, mut metadata, locked): (String, Value, Vec<String>) = sqlx::query_as(
        "SELECT title,metadata,locked_fields FROM items WHERE id=$1 AND library_id=$2 FOR UPDATE",
    )
    .bind(id)
    .bind(library)
    .fetch_one(&mut *tx)
    .await?;
    metadata["movie_id"] = json!(input.movie_id);
    metadata["edition"] = json!(input.edition);
    metadata["extra_type"] = json!(input.extra_type);
    super::local::validate(&metadata)
        .map_err(|_| ApiError(StatusCode::BAD_REQUEST, "invalid_movie_metadata"))?;
    crate::metadata::edit(&mut tx, id, title, metadata, None, locked)
        .await
        .map_err(|_| ApiError(StatusCode::INTERNAL_SERVER_ERROR, "metadata_update_failed"))?;
    super::index::sync(&mut tx, id)
        .await
        .map_err(|_| ApiError(StatusCode::INTERNAL_SERVER_ERROR, "metadata_update_failed"))?;
    let linked: Option<Uuid> =
        sqlx::query_scalar("SELECT movie_id FROM movie_items WHERE item_id=$1")
            .bind(id)
            .fetch_optional(&mut *tx)
            .await?;
    if linked != Some(input.movie_id) {
        return Err(ApiError(StatusCode::CONFLICT, "movie_match_conflict"));
    }
    tx.commit().await?;
    Ok(Json(input))
}
