use super::models::{BookProgress, BookProgressInput};
use crate::{
    AppState, auth, catalog,
    error::{ApiError, ApiResult},
    media::file_revision,
};
use axum::{
    Json,
    body::Body,
    extract::{Path, Query, State},
    http::{HeaderMap, HeaderValue, Method, StatusCode, header},
    response::Response,
};
use serde::Deserialize;
use serde_json::Value;
use std::path::PathBuf;
use uuid::Uuid;

#[derive(Deserialize, utoipa::IntoParams)]
#[serde(deny_unknown_fields)]
#[into_params(parameter_in = Query)]
pub struct FileQuery {
    #[serde(default)]
    pub download: bool,
}

struct Authorized {
    path: PathBuf,
    library_id: Uuid,
    title: String,
    format: String,
    probe: Value,
    snapshot: file_revision::Snapshot,
    file: tokio::fs::File,
}

async fn open(
    state: &AppState,
    headers: &HeaderMap,
    id: Uuid,
    file: Uuid,
) -> ApiResult<Authorized> {
    let identity = auth::authenticate(state, headers).await?;
    let row: (String, i64, Option<String>, Value, Uuid, String) = sqlx::query_as(sqlx::AssertSqlSafe(format!(
        "SELECT f.path,f.size,f.file_revision,f.probe,i.library_id,i.title FROM media_files f JOIN book_entries b ON b.item_id=f.item_id JOIN items i ON i.id=b.item_id JOIN libraries l ON l.id=i.library_id WHERE {} AND f.id=$4 AND f.item_id=$5 AND f.available AND l.available AND f.probe->'book' ? 'format'",
        catalog::ACCESS
    )))
    .bind(identity.age_limit)
    .bind(identity.profile_id)
    .bind(identity.unlocked)
    .bind(file)
    .bind(id)
    .fetch_optional(&state.db)
    .await?
    .ok_or(ApiError(StatusCode::NOT_FOUND, "unavailable"))?;
    let (path, size, revision, probe, library_id, title) = row;
    let path = catalog::roots::resolve_library(&state.config, std::path::Path::new(&path))
        .await
        .map_err(|_| ApiError(StatusCode::NOT_FOUND, "unavailable"))?;
    let (opened, snapshot) = file_revision::open(&path).await?;
    if snapshot.size != size || revision.as_deref() != Some(snapshot.revision.as_str()) {
        crate::jobs::enqueue(
            state,
            "scan",
            serde_json::json!({"library_id": library_id}),
            format!("scan:{library_id}"),
        )
        .await?;
        return Err(ApiError(StatusCode::CONFLICT, "source_changed"));
    }
    Ok(Authorized {
        format: probe["book"]["format"]
            .as_str()
            .unwrap_or_default()
            .to_owned(),
        path,
        library_id,
        title,
        probe,
        snapshot,
        file: opened,
    })
}

fn attachment(title: &str, format: &str) -> HeaderValue {
    let extension = match format {
        "fbz" => "fb2.zip",
        other => other,
    };
    let safe: String = title
        .chars()
        .map(|character| match character {
            '"' | '\\' | '/' | ':' | '*' | '?' | '<' | '>' | '|' => '_',
            other if other.is_control() => '_',
            other => other,
        })
        .collect();
    let ascii: String = safe
        .chars()
        .map(|character| if character.is_ascii() { character } else { '_' })
        .collect();
    let encoded: String = format!("{safe}.{extension}")
        .bytes()
        .map(|byte| match byte {
            b'A'..=b'Z' | b'a'..=b'z' | b'0'..=b'9' | b'-' | b'.' | b'_' | b'~' => {
                (byte as char).to_string()
            }
            other => format!("%{other:02X}"),
        })
        .collect();
    HeaderValue::from_str(&format!(
        "attachment; filename=\"{ascii}.{extension}\"; filename*=UTF-8''{encoded}"
    ))
    .unwrap_or_else(|_| HeaderValue::from_static("attachment"))
}

#[utoipa::path(method(get, head), path = "/api/v1/books/{id}/files/{file}", operation_id = "books_file", tag = "books", params(("id" = Uuid, Path), ("file" = Uuid, Path), FileQuery, ("Range" = Option<String>, Header), ("If-Range" = Option<String>, Header), ("If-None-Match" = Option<String>, Header)), responses((status = 200, body = String, content_type = "application/octet-stream"), (status = 206, body = String, content_type = "application/octet-stream"), (status = 304), (status = 416), (status = "default", body = crate::api::models::Error)), security(("bearer" = []), ("cookie" = [])))]
pub async fn file(
    State(state): State<AppState>,
    headers: HeaderMap,
    method: Method,
    Path((id, file)): Path<(Uuid, Uuid)>,
    Query(input): Query<FileQuery>,
) -> ApiResult<Response> {
    let authorized = open(&state, &headers, id, file).await?;
    let mut response = crate::playback::ranged_response(
        authorized.file,
        authorized.snapshot,
        super::mime(&authorized.format),
        &headers,
        method,
    )
    .await?;
    let response_headers = response.headers_mut();
    response_headers.insert(
        header::CACHE_CONTROL,
        HeaderValue::from_static("private, no-cache"),
    );
    response_headers.insert(
        header::HeaderName::from_static("x-content-type-options"),
        HeaderValue::from_static("nosniff"),
    );
    if input.download {
        response_headers.insert(
            header::CONTENT_DISPOSITION,
            attachment(&authorized.title, &authorized.format),
        );
    }
    Ok(response)
}

#[utoipa::path(get, path = "/api/v1/books/{id}/files/{file}/pages/{page}", operation_id = "books_page", tag = "books", params(("id" = Uuid, Path), ("file" = Uuid, Path), ("page" = u32, Path), ("If-None-Match" = Option<String>, Header)), responses((status = 200, body = String, content_type = "image/jpeg"), (status = 304), (status = "default", body = crate::api::models::Error)), security(("bearer" = []), ("cookie" = [])))]
pub async fn page(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path((id, file, page)): Path<(Uuid, Uuid, u32)>,
) -> ApiResult<Response> {
    let authorized = open(&state, &headers, id, file).await?;
    if super::reader(&authorized.format) != super::Reader::Pages {
        return Err(ApiError(StatusCode::NOT_FOUND, "unavailable"));
    }
    let name = authorized.probe["book"]["entries"]
        .get(page as usize)
        .and_then(Value::as_str)
        .ok_or(ApiError(StatusCode::NOT_FOUND, "unavailable"))?
        .to_owned();
    let content_type =
        super::archive::image_type(&name).ok_or(ApiError(StatusCode::NOT_FOUND, "unavailable"))?;
    let etag = format!("\"{}-{page}\"", authorized.snapshot.revision);
    let mut response = Response::new(Body::empty());
    if headers
        .get(header::IF_NONE_MATCH)
        .and_then(|value| value.to_str().ok())
        == Some(etag.as_str())
    {
        *response.status_mut() = StatusCode::NOT_MODIFIED;
    } else {
        drop(authorized.file);
        let bytes = super::archive::read(&state, &authorized.path, &authorized.format, &name)
            .await
            .map_err(|_| {
                tracing::warn!(library_id=%authorized.library_id, error_code = "book_page_unreadable", "Book page unavailable");
                ApiError(StatusCode::UNPROCESSABLE_ENTITY, "book_page_unreadable")
            })?;
        if file_revision::capture(&authorized.path).await? != authorized.snapshot {
            return Err(ApiError(StatusCode::CONFLICT, "source_changed"));
        }
        *response.body_mut() = Body::from(bytes);
        response
            .headers_mut()
            .insert(header::CONTENT_TYPE, HeaderValue::from_static(content_type));
    }
    let response_headers = response.headers_mut();
    response_headers.insert(
        header::ETAG,
        HeaderValue::from_str(&etag)
            .map_err(|_| ApiError(StatusCode::INTERNAL_SERVER_ERROR, "invalid_etag"))?,
    );
    response_headers.insert(
        header::CACHE_CONTROL,
        HeaderValue::from_static("private, max-age=86400"),
    );
    response_headers.insert(
        header::HeaderName::from_static("x-content-type-options"),
        HeaderValue::from_static("nosniff"),
    );
    Ok(response)
}

#[utoipa::path(put, path = "/api/v1/books/{id}/progress", operation_id = "books_save_progress", tag = "books", params(("id" = Uuid, Path)), request_body = BookProgressInput, responses((status = 200, body = BookProgress), (status = "default", body = crate::api::models::Error)), security(("bearer" = []), ("cookie" = [], "csrf" = [])))]
pub async fn save_progress(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(id): Path<Uuid>,
    Json(input): Json<BookProgressInput>,
) -> ApiResult<Json<BookProgress>> {
    let identity = auth::authenticate(&state, &headers).await?;
    if input.locator.len() > 2048
        || input.locator.chars().any(char::is_control)
        || !(0.0..=1.0).contains(&input.fraction)
    {
        return Err(ApiError(StatusCode::BAD_REQUEST, "invalid_progress"));
    }
    super::catalog::authorize(&state, &identity, id).await?;
    let saved: Option<Value> = sqlx::query_scalar("INSERT INTO book_progress(profile_id,item_id,locator,fraction,finished,file_id) SELECT $1,$2,$3,$4,$5,$6 WHERE $6::uuid IS NULL OR EXISTS(SELECT 1 FROM media_files f WHERE f.id=$6 AND f.item_id=$2) ON CONFLICT(profile_id,item_id) DO UPDATE SET locator=excluded.locator,fraction=excluded.fraction,finished=excluded.finished,file_id=coalesce(excluded.file_id,book_progress.file_id),updated_at=clock_timestamp() RETURNING jsonb_build_object('locator',locator,'fraction',fraction,'finished',finished,'updated_at',updated_at,'file_id',file_id)")
        .bind(identity.profile_id)
        .bind(id)
        .bind(&input.locator)
        .bind(input.fraction)
        .bind(input.finished)
        .bind(input.file_id)
        .fetch_optional(&state.db)
        .await?;
    crate::api::response(saved.ok_or(ApiError(StatusCode::NOT_FOUND, "unavailable"))?)
}

#[utoipa::path(delete, path = "/api/v1/books/{id}/progress", operation_id = "books_clear_progress", tag = "books", params(("id" = Uuid, Path)), responses((status = 204), (status = "default", body = crate::api::models::Error)), security(("bearer" = []), ("cookie" = [], "csrf" = [])))]
pub async fn clear_progress(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(id): Path<Uuid>,
) -> ApiResult<StatusCode> {
    let identity = auth::authenticate(&state, &headers).await?;
    sqlx::query("DELETE FROM book_progress WHERE profile_id=$1 AND item_id=$2")
        .bind(identity.profile_id)
        .bind(id)
        .execute(&state.db)
        .await?;
    Ok(StatusCode::NO_CONTENT)
}
