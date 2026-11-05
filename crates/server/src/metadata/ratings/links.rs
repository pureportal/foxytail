use super::{imdb_sql, valid_imdb};
use crate::{
    AppState, auth,
    error::{ApiError, ApiResult},
    metadata::matching,
};
use axum::{
    Json,
    extract::{Path, State},
    http::{HeaderMap, StatusCode},
};
use serde::{Deserialize, Serialize};
use serde_json::json;
use uuid::Uuid;

#[derive(Serialize, Deserialize, utoipa::ToSchema, sqlx::FromRow)]
pub struct MovieMetadataLinks {
    pub tmdb_id: Option<String>,
    pub imdb_id: Option<String>,
    pub manual: bool,
}

#[derive(Deserialize, utoipa::ToSchema)]
#[serde(deny_unknown_fields)]
pub struct MovieMetadataLinkInput {
    pub tmdb_id: Option<String>,
    pub imdb_id: Option<String>,
}

#[utoipa::path(get,path="/api/v1/movies/{id}/metadata-links",operation_id="movie_metadata_links",tag="metadata",params(("id"=Uuid,Path)),responses((status=200,body=MovieMetadataLinks),(status="default",body=crate::api::models::Error)),security(("bearer"=[]),("cookie"=[])))]
pub async fn inspect(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(id): Path<Uuid>,
) -> ApiResult<Json<MovieMetadataLinks>> {
    let identity = auth::authenticate(&state, &headers).await?;
    let movie = crate::movies::catalog::authorize(&state, &identity, id).await?;
    if movie["protected"] == true {
        return Err(ApiError(StatusCode::FORBIDDEN, "local_metadata_only"));
    }
    let imdb = imdb_sql("movie", "w.external_ids", "w.id");
    let sql = format!(
        "SELECT w.external_ids->'tmdb:movie'->>'id' AS tmdb_id,{imdb} AS imdb_id,EXISTS(SELECT 1 FROM movie_metadata_links m WHERE m.movie_id=w.id) AS manual FROM movie_works w WHERE w.id=$1"
    );
    Ok(Json(
        sqlx::query_as(sqlx::AssertSqlSafe(sql))
            .bind(id)
            .fetch_one(&state.db)
            .await?,
    ))
}

async fn queue(
    tx: &mut sqlx::Transaction<'_, sqlx::Postgres>,
    movie: Uuid,
    library: Uuid,
) -> ApiResult<()> {
    sqlx::query("DELETE FROM title_match_attempts WHERE entity='movie' AND title_id=$1")
        .bind(movie)
        .execute(&mut **tx)
        .await?;
    crate::jobs::enqueue_in(
        tx,
        "title_details",
        json!({"library_id":library}),
        format!("title-details:{library}"),
    )
    .await?;
    Ok(())
}

async fn lock(tx: &mut sqlx::Transaction<'_, sqlx::Postgres>, id: Uuid) -> ApiResult<Uuid> {
    let (library,protected):(Uuid,bool)=sqlx::query_as("SELECT w.library_id,l.protected FROM movie_works w JOIN libraries l ON l.id=w.library_id WHERE w.id=$1 FOR UPDATE OF w FOR SHARE OF l")
        .bind(id).fetch_one(&mut **tx).await?;
    if protected {
        return Err(ApiError(StatusCode::FORBIDDEN, "local_metadata_only"));
    }
    Ok(library)
}

#[utoipa::path(put,path="/api/v1/movies/{id}/metadata-links",operation_id="movie_metadata_link",tag="metadata",params(("id"=Uuid,Path)),request_body=MovieMetadataLinkInput,responses((status=204),(status="default",body=crate::api::models::Error)),security(("bearer"=[]),("cookie"=[],"csrf"=[])))]
pub async fn update(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(id): Path<Uuid>,
    Json(input): Json<MovieMetadataLinkInput>,
) -> ApiResult<StatusCode> {
    let identity = auth::authenticate(&state, &headers).await?;
    identity.require_admin()?;
    crate::movies::catalog::authorize(&state, &identity, id).await?;
    if input
        .tmdb_id
        .as_deref()
        .is_some_and(|id| !matching::valid_tmdb(id))
        || input.imdb_id.as_deref().is_some_and(|id| !valid_imdb(id))
        || (input.tmdb_id.is_none() && input.imdb_id.is_none())
    {
        return Err(ApiError(
            StatusCode::BAD_REQUEST,
            "invalid_provider_reference",
        ));
    }
    let mut tx = state.db.begin().await?;
    let library = lock(&mut tx, id).await?;
    sqlx::query("INSERT INTO movie_metadata_links(movie_id,tmdb_id,imdb_id) VALUES($1,$2,$3) ON CONFLICT(movie_id) DO UPDATE SET tmdb_id=excluded.tmdb_id,imdb_id=excluded.imdb_id")
        .bind(id).bind(input.tmdb_id).bind(input.imdb_id).execute(&mut *tx).await?;
    sqlx::query(
        "UPDATE movie_works SET external_ids=external_ids-'tmdb:movie'-'imdb:movie' WHERE id=$1",
    )
    .bind(id)
    .execute(&mut *tx)
    .await?;
    matching::restore_movie_links(&mut tx, id).await?;
    queue(&mut tx, id, library).await?;
    tx.commit().await?;
    Ok(StatusCode::NO_CONTENT)
}

#[utoipa::path(delete,path="/api/v1/movies/{id}/metadata-links",operation_id="movie_metadata_automatic",tag="metadata",params(("id"=Uuid,Path)),responses((status=204),(status="default",body=crate::api::models::Error)),security(("bearer"=[]),("cookie"=[],"csrf"=[])))]
pub async fn automatic(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(id): Path<Uuid>,
) -> ApiResult<StatusCode> {
    let identity = auth::authenticate(&state, &headers).await?;
    identity.require_admin()?;
    crate::movies::catalog::authorize(&state, &identity, id).await?;
    let mut tx = state.db.begin().await?;
    let library = lock(&mut tx, id).await?;
    sqlx::query("DELETE FROM movie_metadata_links WHERE movie_id=$1")
        .bind(id)
        .execute(&mut *tx)
        .await?;
    sqlx::query("UPDATE movie_works w SET external_ids=(w.external_ids-'tmdb:movie'-'imdb:movie') || coalesce((SELECT jsonb_strip_nulls(jsonb_build_object('tmdb:movie',i.external_ids->'tmdb:movie','imdb:movie',i.external_ids->'imdb:movie')) FROM movie_items m JOIN items i ON i.id=m.item_id WHERE m.movie_id=w.id ORDER BY i.updated_at DESC,i.id LIMIT 1),'{}') WHERE w.id=$1")
        .bind(id).execute(&mut *tx).await?;
    queue(&mut tx, id, library).await?;
    tx.commit().await?;
    Ok(StatusCode::NO_CONTENT)
}
