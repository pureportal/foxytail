mod access;
pub(crate) mod automatic;
mod cleanup;
mod entities;
pub(crate) mod images;
pub mod maintenance;
pub mod models;
pub(crate) mod provider;
pub(crate) mod reference;
pub mod refresh;
pub(crate) mod render;
pub(crate) mod repair;
mod scan;
pub(crate) mod selection;
pub(crate) mod source;
mod storage;
mod writer;

pub(crate) use scan::Scan;

use crate::{
    AppState, auth,
    error::{ApiError, ApiResult},
    jobs,
};
use axum::{
    extract::{Path, Query, State},
    http::{HeaderMap, StatusCode, header},
    response::{IntoResponse, Response},
};
use uuid::Uuid;

pub(crate) async fn stored(
    state: &AppState,
    library: Uuid,
    kind: &str,
    id: Uuid,
) -> anyhow::Result<Option<Vec<u8>>> {
    let blob: Option<storage::Blob> = sqlx::query_as("SELECT b.library_id,b.fingerprint,b.bytes FROM artwork_links a JOIN artwork_blobs b ON b.library_id=a.library_id AND b.fingerprint=a.fingerprint WHERE a.target_kind=$1 AND a.target_id=$2 AND a.library_id=$3 AND b.ready").bind(kind).bind(id).bind(library).fetch_optional(&state.db).await?;
    match blob {
        Some(blob) => Ok(Some(storage::read(state, &blob).await?)),
        None => Ok(None),
    }
}

#[utoipa::path(get, path = "/api/v1/artwork/{kind}/{id}", operation_id = "artwork_get", tag = "catalog", params(("kind" = models::ArtworkKind, Path), ("id" = Uuid, Path), models::ArtworkQuery), responses((status = 200, content_type = "image/jpeg", body = Vec<u8>), (status = "default", body = crate::api::models::Error)), security(("bearer" = []), ("cookie" = [])))]
pub async fn get(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path((kind, id)): Path<(models::ArtworkKind, Uuid)>,
    Query(query): Query<models::ArtworkQuery>,
) -> ApiResult<Response> {
    let target = models::Target { kind, id };
    let identity = auth::authenticate(&state, &headers).await?;
    let library = {
        let mut connection = state.db.acquire().await?;
        access::authorize(&mut connection, &identity, target).await?
    };
    let backdrop = matches!(query.variant, models::ArtworkVariant::Backdrop);
    let blob: Option<storage::Blob> = sqlx::query_as("SELECT b.library_id,b.fingerprint,b.bytes FROM artwork_links a JOIN artwork_blobs b ON b.library_id=a.library_id AND b.fingerprint=$5 WHERE a.target_kind=$1 AND a.target_id=$2 AND a.library_id=$3 AND $5=CASE WHEN $4 THEN a.backdrop_fingerprint ELSE a.fingerprint END AND b.ready").bind(kind.value()).bind(id).bind(library).bind(backdrop).bind(&query.fingerprint).fetch_optional(&state.db).await?;
    let blob = blob.ok_or(ApiError(StatusCode::NOT_FOUND, "artwork_unavailable"))?;
    let bytes = match storage::read(&state, &blob).await {
        Ok(bytes) => bytes,
        Err(_) => {
            let provider:bool=sqlx::query_scalar("SELECT EXISTS(SELECT 1 FROM artwork_selections WHERE target_kind=$1 AND target_id=$2 AND mode='provider')").bind(kind.value()).bind(id).fetch_one(&state.db).await?;
            jobs::enqueue(
                &state,
                if provider { "artwork_repair" } else { "scan" },
                serde_json::json!({"library_id":blob.library_id,"target":target}),
                if provider {
                    format!("artwork_repair:{}:{}", kind.value(), id)
                } else {
                    format!("scan:{}", blob.library_id)
                },
            )
            .await?;
            return Err(ApiError(
                StatusCode::SERVICE_UNAVAILABLE,
                "artwork_unavailable",
            ));
        }
    };
    Ok(([(header::CONTENT_TYPE, "image/jpeg")], bytes).into_response())
}
