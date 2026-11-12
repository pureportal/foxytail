use super::{
    access, cleanup,
    models::{
        ArtworkCandidate, ArtworkCandidateQuery, ArtworkCandidates, ArtworkCredit,
        ArtworkImageInput, ArtworkKind, ArtworkRef, ArtworkVariant, Target,
    },
    render, selection, storage,
    writer::Writer,
};
use crate::{
    AppState,
    auth::{self, Identity},
    error::{ApiError, ApiResult},
    integrations,
    metadata::{discover::images::valid_image_file, providers::Reference},
};
use axum::{
    Json,
    body::Bytes,
    extract::{Path, Query, State},
    http::{HeaderMap, StatusCode},
};
use serde_json::{Value, json};
use uuid::Uuid;

pub(crate) const UPLOAD_LIMIT: usize = 16 * 1024 * 1024;
const CANDIDATE_LIMIT: usize = 60;

fn storage_unavailable<E>(_: E) -> ApiError {
    ApiError(
        StatusCode::SERVICE_UNAVAILABLE,
        "artwork_storage_unavailable",
    )
}

fn candidates_from(values: &Value) -> Vec<ArtworkCandidate> {
    let dimension = |value: &Value| {
        value
            .as_u64()
            .and_then(|value| u32::try_from(value).ok())
            .filter(|value| (1..=20_000).contains(value))
    };
    let mut candidates: Vec<ArtworkCandidate> = values
        .as_array()
        .into_iter()
        .flatten()
        .filter_map(|value| {
            let file = value["file_path"].as_str()?.strip_prefix('/')?;
            (valid_image_file(file) && !file.ends_with(".webp")).then_some(())?;
            Some(ArtworkCandidate {
                file: file.to_owned(),
                width: dimension(&value["width"])?,
                height: dimension(&value["height"])?,
                language: value["iso_639_1"]
                    .as_str()
                    .filter(|language| {
                        language.len() == 2
                            && language.bytes().all(|byte| byte.is_ascii_lowercase())
                    })
                    .map(str::to_owned),
                rating: value["vote_average"]
                    .as_f64()
                    .filter(|rating| (0.0..=10.0).contains(rating))
                    .unwrap_or(0.0),
            })
        })
        .collect();
    candidates.sort_by(|left, right| right.rating.total_cmp(&left.rating));
    candidates.truncate(CANDIDATE_LIMIT);
    candidates
}

async fn remote_library(
    state: &AppState,
    identity: &Identity,
    target: Target,
    reference: &Reference,
) -> ApiResult<Uuid> {
    let mut connection = state.db.acquire().await?;
    selection::authorize_remote(&mut connection, identity, target, "tmdb", reference).await
}

#[utoipa::path(get, path = "/api/v1/artwork/{kind}/{id}/images", operation_id = "artwork_candidates", tag = "metadata", params(("kind" = ArtworkKind, Path), ("id" = Uuid, Path), ArtworkCandidateQuery), responses((status = 200, body = ArtworkCandidates), (status = "default", body = crate::api::models::Error)), security(("bearer" = []), ("cookie" = [])))]
pub async fn candidates(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path((kind, id)): Path<(ArtworkKind, Uuid)>,
    Query(query): Query<ArtworkCandidateQuery>,
) -> ApiResult<Json<ArtworkCandidates>> {
    let identity = auth::authenticate(&state, &headers).await?;
    identity.require_admin()?;
    let integration = integrations::get(&state, query.integration_id).await?;
    let reference = Reference {
        entity: query.entity,
        id: query.provider_id,
        locale: "en".into(),
    };
    remote_library(&state, &identity, Target { kind, id }, &reference).await?;
    let value = crate::metadata::artwork::tmdb_images(&state, &integration, &reference).await?;
    Ok(Json(ArtworkCandidates {
        posters: candidates_from(&value["posters"]),
        backdrops: candidates_from(&value["backdrops"]),
    }))
}

async fn link(
    state: &AppState,
    target: Target,
    library: Uuid,
    variant: ArtworkVariant,
    fingerprint: Option<&str>,
    credit: Option<&ArtworkCredit>,
) -> ApiResult<Vec<String>> {
    let (table, _, column) = target.kind.relation();
    let mut tx = state.db.begin().await?;
    sqlx::query("UPDATE provider_operations SET state='cancelled',result=NULL,error_code=NULL WHERE artwork_kind=$1 AND artwork_id=$2 AND state IN ('queued','running')")
        .bind(target.kind.value())
        .bind(target.id)
        .execute(&mut *tx)
        .await?;
    let sql = format!(
        "INSERT INTO artwork_selections({column},library_id,mode,generation) VALUES($1,$2,'custom',$3) ON CONFLICT(target_kind,target_id) DO UPDATE SET mode='custom',generation=excluded.generation,integration_id=NULL,reference=NULL,configuration_signature=NULL,scan_job_id=NULL"
    );
    sqlx::query(sqlx::AssertSqlSafe(sql))
        .bind(target.id)
        .bind(library)
        .bind(Uuid::new_v4())
        .execute(&mut *tx)
        .await?;
    let previous: Option<(String, Option<String>)> = sqlx::query_as("SELECT fingerprint,backdrop_fingerprint FROM artwork_links WHERE target_kind=$1 AND target_id=$2 FOR UPDATE")
        .bind(target.kind.value())
        .bind(target.id)
        .fetch_optional(&mut *tx)
        .await?;
    let credit = credit.map(|credit| json!(credit));
    match (variant, fingerprint) {
        (ArtworkVariant::Poster, Some(fingerprint)) => {
            let sql = format!(
                "INSERT INTO artwork_links({column},library_id,fingerprint,source_key,source_revision,credit) SELECT id,library_id,$3,'custom',$3,$4 FROM {table} WHERE id=$1 AND library_id=$2 ON CONFLICT(target_kind,target_id) DO UPDATE SET library_id=excluded.library_id,fingerprint=excluded.fingerprint,source_key=excluded.source_key,source_revision=excluded.source_revision,credit=coalesce(excluded.credit,artwork_links.credit),refreshed_at=now()"
            );
            sqlx::query(sqlx::AssertSqlSafe(sql))
                .bind(target.id)
                .bind(library)
                .bind(fingerprint)
                .bind(credit)
                .execute(&mut *tx)
                .await?;
        }
        (ArtworkVariant::Poster, None) => {
            return Err(ApiError(StatusCode::BAD_REQUEST, "invalid_artwork_variant"));
        }
        (ArtworkVariant::Backdrop, fingerprint) => {
            if previous.is_none() {
                return Err(ApiError(StatusCode::CONFLICT, "artwork_poster_required"));
            }
            sqlx::query("UPDATE artwork_links SET backdrop_fingerprint=$3,credit=coalesce($4,credit),refreshed_at=now() WHERE target_kind=$1 AND target_id=$2")
                .bind(target.kind.value())
                .bind(target.id)
                .bind(fingerprint)
                .bind(credit)
                .execute(&mut *tx)
                .await?;
        }
    }
    tx.commit().await?;
    Ok(previous
        .map(|(poster, backdrop)| match variant {
            ArtworkVariant::Poster => Some(poster),
            ArtworkVariant::Backdrop => backdrop,
        })
        .into_iter()
        .flatten()
        .collect())
}

async fn current(state: &AppState, target: Target) -> ApiResult<ArtworkRef> {
    let row: (String, Option<String>) = sqlx::query_as(
        "SELECT fingerprint,backdrop_fingerprint FROM artwork_links WHERE target_kind=$1 AND target_id=$2",
    )
    .bind(target.kind.value())
    .bind(target.id)
    .fetch_one(&state.db)
    .await?;
    Ok(ArtworkRef {
        kind: target.kind,
        id: target.id,
        fingerprint: row.0,
        backdrop_fingerprint: row.1,
    })
}

async fn replace(
    state: &AppState,
    target: Target,
    library: Uuid,
    variant: ArtworkVariant,
    bytes: Option<Vec<u8>>,
    credit: Option<ArtworkCredit>,
) -> ApiResult<ArtworkRef> {
    let image = match bytes {
        Some(bytes) => Some(
            match variant {
                ArtworkVariant::Poster => render::image(state, bytes).await,
                ArtworkVariant::Backdrop => render::backdrop(state, bytes).await,
            }
            .map_err(|_| ApiError(StatusCode::BAD_REQUEST, "invalid_artwork_image"))?,
        ),
        None => None,
    };
    let writer = Writer::acquire(state).await.map_err(storage_unavailable)?;
    let outcome = async {
        let blob = match image {
            Some(image) => Some(
                storage::store(state, library, image)
                    .await
                    .map_err(storage_unavailable)?,
            ),
            None => None,
        };
        let replaced = link(
            state,
            target,
            library,
            variant,
            blob.as_ref().map(|blob| blob.fingerprint.as_str()),
            credit.as_ref(),
        )
        .await;
        let mut candidates = replaced.as_ref().cloned().unwrap_or_default();
        candidates.extend(blob.map(|blob| blob.fingerprint));
        cleanup::collect(state, library, Some(&candidates))
            .await
            .map_err(storage_unavailable)?;
        replaced
    }
    .await;
    writer.release().await.map_err(storage_unavailable)?;
    outcome?;
    current(state, target).await
}

#[utoipa::path(put, path = "/api/v1/artwork/{kind}/{id}/images/{variant}", operation_id = "artwork_choose_image", tag = "metadata", params(("kind" = ArtworkKind, Path), ("id" = Uuid, Path), ("variant" = ArtworkVariant, Path)), request_body = ArtworkImageInput, responses((status = 200, body = ArtworkRef), (status = "default", body = crate::api::models::Error)), security(("bearer" = []), ("cookie" = [], "csrf" = [])))]
pub async fn choose(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path((kind, id, variant)): Path<(ArtworkKind, Uuid, ArtworkVariant)>,
    Json(input): Json<ArtworkImageInput>,
) -> ApiResult<Json<ArtworkRef>> {
    let identity = auth::authenticate(&state, &headers).await?;
    identity.require_admin()?;
    if !valid_image_file(&input.file) || input.file.ends_with(".webp") {
        return Err(ApiError(StatusCode::BAD_REQUEST, "invalid_artwork_image"));
    }
    auth::throttle(
        &state,
        &format!("artwork_selection:{}", identity.profile_id),
        30,
    )
    .await?;
    let target = Target { kind, id };
    let integration = integrations::get(&state, input.integration_id).await?;
    let library = remote_library(&state, &identity, target, &input.reference).await?;
    let (bytes, credit) = crate::metadata::artwork::tmdb_image(
        &state,
        &integration,
        &input.reference,
        &input.file,
        variant == ArtworkVariant::Backdrop,
    )
    .await?;
    remote_library(&state, &identity, target, &input.reference).await?;
    Ok(Json(
        replace(&state, target, library, variant, Some(bytes), Some(credit)).await?,
    ))
}

#[utoipa::path(put, path = "/api/v1/artwork/{kind}/{id}/images/{variant}/upload", operation_id = "artwork_upload_image", tag = "metadata", params(("kind" = ArtworkKind, Path), ("id" = Uuid, Path), ("variant" = ArtworkVariant, Path)), request_body(content = Vec<u8>, content_type = "application/octet-stream"), responses((status = 200, body = ArtworkRef), (status = "default", body = crate::api::models::Error)), security(("bearer" = []), ("cookie" = [], "csrf" = [])))]
pub async fn upload(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path((kind, id, variant)): Path<(ArtworkKind, Uuid, ArtworkVariant)>,
    body: Bytes,
) -> ApiResult<Json<ArtworkRef>> {
    let identity = auth::authenticate(&state, &headers).await?;
    identity.require_admin()?;
    if body.is_empty() || body.len() > UPLOAD_LIMIT {
        return Err(ApiError(StatusCode::BAD_REQUEST, "invalid_artwork_image"));
    }
    let target = Target { kind, id };
    let library = {
        let mut connection = state.db.acquire().await?;
        access::authorize(&mut connection, &identity, target).await?
    };
    Ok(Json(
        replace(&state, target, library, variant, Some(body.to_vec()), None).await?,
    ))
}

#[utoipa::path(delete, path = "/api/v1/artwork/{kind}/{id}/images/{variant}", operation_id = "artwork_remove_image", tag = "metadata", params(("kind" = ArtworkKind, Path), ("id" = Uuid, Path), ("variant" = ArtworkVariant, Path)), responses((status = 200, body = ArtworkRef), (status = "default", body = crate::api::models::Error)), security(("bearer" = []), ("cookie" = [], "csrf" = [])))]
pub async fn remove(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path((kind, id, variant)): Path<(ArtworkKind, Uuid, ArtworkVariant)>,
) -> ApiResult<Json<ArtworkRef>> {
    let identity = auth::authenticate(&state, &headers).await?;
    identity.require_admin()?;
    if variant != ArtworkVariant::Backdrop {
        return Err(ApiError(StatusCode::BAD_REQUEST, "invalid_artwork_variant"));
    }
    let target = Target { kind, id };
    let library = {
        let mut connection = state.db.acquire().await?;
        access::authorize(&mut connection, &identity, target).await?
    };
    Ok(Json(
        replace(&state, target, library, variant, None, None).await?,
    ))
}
