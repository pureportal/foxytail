use crate::{
    AppState, auth,
    error::{ApiError, ApiResult},
};
use axum::{
    Json,
    extract::{Path, State},
    http::{HeaderMap, StatusCode},
};
use serde::Deserialize;
use uuid::Uuid;

#[derive(Deserialize, utoipa::ToSchema, Clone, serde::Serialize)]
#[schema(rename_all = "camelCase")]
#[serde(deny_unknown_fields)]
pub struct TitleStateInput {
    #[serde(default)]
    pub favorite: Option<bool>,
    #[serde(default)]
    pub watched: Option<bool>,
}

const MOVIE_ITEMS: &str = "SELECT item_id FROM movie_items WHERE movie_id=ANY($2)";
const MOVIE_MAIN_ITEMS: &str =
    "SELECT DISTINCT item_id FROM movie_items WHERE movie_id=ANY($2) AND edition_id IS NOT NULL";
const SERIES_ITEMS: &str = "SELECT item_id FROM catalog_imports WHERE series_id=ANY($2) UNION SELECT m.item_id FROM tv_episode_items m JOIN tv_episodes e ON e.id=m.episode_id WHERE e.series_id=ANY($2)";
const SERIES_MAIN_ITEMS: &str = "SELECT DISTINCT m.item_id FROM tv_episode_items m JOIN tv_episodes e ON e.id=m.episode_id WHERE e.series_id=ANY($2)";
pub(crate) const EPISODE_ITEMS: &str =
    "SELECT DISTINCT item_id FROM tv_episode_items WHERE episode_id=ANY($2)";

pub(crate) async fn apply(
    state: &AppState,
    profile: Uuid,
    titles: &[Uuid],
    (all, main): (&str, &str),
    input: TitleStateInput,
) -> ApiResult<StatusCode> {
    if input.favorite.is_none() && input.watched.is_none() {
        return Err(ApiError(StatusCode::BAD_REQUEST, "invalid_title_state"));
    }
    let mut tx = state.db.begin().await?;
    match input.favorite {
        Some(true) => {
            sqlx::query(sqlx::AssertSqlSafe(format!(
                "INSERT INTO favorites(profile_id,item_id) SELECT $1,item_id FROM ({main}) items ON CONFLICT DO NOTHING"
            )))
            .bind(profile)
            .bind(titles)
            .execute(&mut *tx)
            .await?;
        }
        Some(false) => {
            sqlx::query(sqlx::AssertSqlSafe(format!(
                "DELETE FROM favorites WHERE profile_id=$1 AND item_id IN ({all})"
            )))
            .bind(profile)
            .bind(titles)
            .execute(&mut *tx)
            .await?;
        }
        None => {}
    }
    match input.watched {
        Some(true) => {
            sqlx::query(sqlx::AssertSqlSafe(format!(
                "INSERT INTO progress(profile_id,item_id,watched) SELECT $1,item_id,true FROM ({main}) items ON CONFLICT(profile_id,item_id) DO UPDATE SET watched=true,position=0,revision=progress.revision+1,updated_at=now()"
            )))
            .bind(profile)
            .bind(titles)
            .execute(&mut *tx)
            .await?;
        }
        Some(false) => {
            sqlx::query(sqlx::AssertSqlSafe(format!(
                "UPDATE progress SET watched=false,position=0,revision=revision+1,updated_at=now() WHERE profile_id=$1 AND item_id IN ({all}) AND (watched OR position>0)"
            )))
            .bind(profile)
            .bind(titles)
            .execute(&mut *tx)
            .await?;
        }
        None => {}
    }
    tx.commit().await?;
    Ok(StatusCode::NO_CONTENT)
}

#[utoipa::path(
    put,
    path = "/movies/{id}/state",
    operation_id = "update_movie_state",
    tag = "movies",
    summary = "Mark a movie watched or unwatched",
    description = "Sets whether the caller has watched a movie, including all its versions.",
    params(("id" = Uuid, Path)),
    request_body = TitleStateInput,
    responses((status = 200, description = "OK", body = crate::catalog::title_state::TitleStateInput)),
    extensions(("x-pureportal" = json!({"mcp": "catalog", "area": "library", "synonyms": ["seen", "unseen"]})))
)]
pub async fn movie(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(id): Path<Uuid>,
    Json(input): Json<TitleStateInput>,
) -> ApiResult<Json<TitleStateInput>> {
    let identity = auth::authenticate(&state, &headers).await?;
    crate::movies::catalog::authorize(&state, &identity, id).await?;
    apply(
        &state,
        identity.profile_id,
        &[id],
        (MOVIE_ITEMS, MOVIE_MAIN_ITEMS),
        input.clone(),
    )
    .await?;
    Ok(Json(input))
}

#[utoipa::path(
    put,
    path = "/series/{id}/state",
    operation_id = "update_series_state",
    tag = "series",
    summary = "Mark a series watched or unwatched",
    description = "Sets whether the caller has watched every episode of a series.",
    params(("id" = Uuid, Path)),
    request_body = TitleStateInput,
    responses((status = 200, description = "OK", body = crate::catalog::title_state::TitleStateInput)),
    extensions(("x-pureportal" = json!({"mcp": "catalog", "area": "library"})))
)]
pub async fn series(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(id): Path<Uuid>,
    Json(input): Json<TitleStateInput>,
) -> ApiResult<Json<TitleStateInput>> {
    let identity = auth::authenticate(&state, &headers).await?;
    crate::television::catalog::authorize(&state, &identity, id).await?;
    apply(
        &state,
        identity.profile_id,
        &[id],
        (SERIES_ITEMS, SERIES_MAIN_ITEMS),
        input.clone(),
    )
    .await?;
    Ok(Json(input))
}
