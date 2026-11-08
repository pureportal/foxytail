use super::super::{
    FileBinding, Source, Ticket, cache, file_response, manifest_response, verify_source,
};
use crate::{
    AppState,
    error::{ApiError, ApiResult},
    security,
};
use axum::{
    Json,
    extract::{Path as AxumPath, Query, State},
    http::{HeaderMap, Method, StatusCode, header},
    response::{IntoResponse, Response},
};
use serde_json::{Value, json};
use std::path::Path;
use tokio::io::AsyncReadExt;
use uuid::Uuid;

#[derive(sqlx::FromRow)]
struct AuthorizedGrant {
    item_id: Uuid,
    profile_id: Uuid,
    delivery: String,
    playback_session_id: Option<Uuid>,
    #[sqlx(flatten)]
    source: Source,
}

async fn authorized(state: &AppState, id: Uuid, ticket: &str) -> ApiResult<AuthorizedGrant> {
    let grant: AuthorizedGrant = sqlx::query_as("SELECT o.item_id,o.profile_id,o.delivery,o.playback_session_id,f.id,f.path,f.probe,f.size,f.fingerprint,f.file_revision,i.library_id,l.protected FROM offline_downloads o JOIN sessions s ON s.id=o.session_id JOIN accounts a ON a.id=s.account_id JOIN media_files f ON f.id=o.file_id JOIN items i ON i.id=o.item_id JOIN libraries l ON l.id=i.library_id WHERE o.id=$1 AND o.ticket_hash=$2 AND o.expires_at>now() AND o.source_fingerprint=f.fingerprint AND NOT s.revoked AND NOT s.temporary AND s.expires_at>now() AND f.available AND l.available AND NOT l.protected AND ((s.administration AND a.admin AND a.adult) OR EXISTS(SELECT 1 FROM library_grants g WHERE g.library_id=l.id AND g.profile_id=o.profile_id))")
        .bind(id)
        .bind(security::digest(ticket))
        .fetch_optional(&state.db)
        .await?
        .ok_or(ApiError(StatusCode::NOT_FOUND, "unavailable"))?;
    verify_source(state, &grant.source).await?;
    Ok(grant)
}

async fn library_path(state: &AppState, source: &Source) -> ApiResult<std::path::PathBuf> {
    crate::catalog::roots::resolve_library(&state.config, Path::new(&source.path))
        .await
        .map_err(|_| ApiError(StatusCode::NOT_FOUND, "unavailable"))
}

#[utoipa::path(method(get, head), path = "/api/v1/offline/downloads/{id}/media", operation_id = "offline_media", tag = "offline", params(("id" = Uuid, Path), ("ticket" = String, Query), ("Range" = Option<String>, Header), ("If-Range" = Option<String>, Header), ("If-None-Match" = Option<String>, Header)), responses((status = 200, body = String, content_type = "application/octet-stream"), (status = 206, body = String, content_type = "application/octet-stream"), (status = 304), (status = 416), (status = "default", body = crate::api::models::Error)), security(("ticket" = [])))]
pub async fn media(
    State(state): State<AppState>,
    AxumPath(id): AxumPath<Uuid>,
    Query(ticket): Query<Ticket>,
    headers: HeaderMap,
    method: Method,
) -> ApiResult<Response> {
    let grant = authorized(&state, id, &ticket.ticket).await?;
    if grant.delivery != "original" {
        return Err(ApiError(StatusCode::NOT_FOUND, "unavailable"));
    }
    let path = library_path(&state, &grant.source).await?;
    file_response(
        &path,
        &headers,
        method,
        FileBinding::Original(&grant.source),
        &state,
    )
    .await
}

#[utoipa::path(method(get, head), path = "/api/v1/offline/downloads/{id}/hls/{asset}", operation_id = "offline_hls", tag = "offline", params(("id" = Uuid, Path), ("asset" = String, Path), ("ticket" = String, Query), ("Range" = Option<String>, Header), ("If-Range" = Option<String>, Header), ("If-None-Match" = Option<String>, Header)), responses((status = 200, body = String, content_type = "application/octet-stream"), (status = 206, body = String, content_type = "application/octet-stream"), (status = 304), (status = 416), (status = 503), (status = "default", body = crate::api::models::Error)), security(("ticket" = [])))]
pub async fn hls(
    State(state): State<AppState>,
    AxumPath((id, asset)): AxumPath<(Uuid, String)>,
    Query(ticket): Query<Ticket>,
    headers: HeaderMap,
    method: Method,
) -> ApiResult<Response> {
    let grant = authorized(&state, id, &ticket.ticket).await?;
    let playback = grant
        .playback_session_id
        .filter(|_| grant.delivery == "converted" && asset != "subtitles.vtt")
        .ok_or(ApiError(StatusCode::NOT_FOUND, "unavailable"))?;
    let renewed = sqlx::query("UPDATE playback_sessions SET expires_at=GREATEST(expires_at,now()+interval '30 minutes') WHERE id=$1 AND NOT cancelled")
        .bind(playback)
        .execute(&state.db)
        .await?;
    if renewed.rows_affected() != 1 {
        return Err(ApiError(StatusCode::NOT_FOUND, "unavailable"));
    }
    let Some(prepared) = cache::asset(&state, playback, &asset).await? else {
        return Ok((
            StatusCode::SERVICE_UNAVAILABLE,
            [(header::RETRY_AFTER, "2")],
            Json(json!({"error":"media_preparing"})),
        )
            .into_response());
    };
    if asset.ends_with(".m3u8") {
        let manifest = cache::read_manifest(&state, &prepared).await?;
        return Ok(manifest_response(&manifest, &ticket.ticket, &method));
    }
    file_response(
        &prepared.path,
        &headers,
        method,
        FileBinding::Generated(&prepared),
        &state,
    )
    .await
}

#[utoipa::path(get, path = "/api/v1/offline/downloads/{id}/subtitles/{subtitle}", operation_id = "offline_subtitle", tag = "offline", params(("id" = Uuid, Path), ("subtitle" = Uuid, Path), ("ticket" = String, Query)), responses((status = 200, body = String, content_type = "text/plain"), (status = "default", body = crate::api::models::Error)), security(("ticket" = [])))]
pub async fn subtitle(
    State(state): State<AppState>,
    AxumPath((id, subtitle)): AxumPath<(Uuid, Uuid)>,
    Query(ticket): Query<Ticket>,
) -> ApiResult<Response> {
    let grant = authorized(&state, id, &ticket.ticket).await?;
    let record = crate::media::subtitles::selected(&state, grant.source.id, subtitle)
        .await?
        .ok_or(ApiError(StatusCode::NOT_FOUND, "unavailable"))?;
    let media = library_path(&state, &grant.source).await?;
    let path = crate::media::subtitles::validate(&record, &media)
        .await
        .map_err(|_| ApiError(StatusCode::NOT_FOUND, "unavailable"))?;
    let mut bytes = Vec::new();
    tokio::fs::File::open(&path)
        .await?
        .take(crate::media::subtitles::MAX_BYTES + 1)
        .read_to_end(&mut bytes)
        .await?;
    if bytes.len() as u64 != record.size as u64 {
        return Err(ApiError(StatusCode::CONFLICT, "source_changed"));
    }
    let content_type = match record.codec.as_str() {
        "webvtt" => "text/vtt; charset=utf-8",
        "subrip" => "application/x-subrip; charset=utf-8",
        _ => "text/x-ssa; charset=utf-8",
    };
    Ok((
        [
            (header::CONTENT_TYPE, content_type),
            (header::CACHE_CONTROL, "no-store"),
        ],
        bytes,
    )
        .into_response())
}

#[utoipa::path(get, path = "/api/v1/offline/downloads/{id}/artwork", operation_id = "offline_artwork", tag = "offline", params(("id" = Uuid, Path), ("ticket" = String, Query)), responses((status = 200, body = String, content_type = "image/jpeg"), (status = "default", body = crate::api::models::Error)), security(("ticket" = [])))]
pub async fn artwork(
    State(state): State<AppState>,
    AxumPath(id): AxumPath<Uuid>,
    Query(ticket): Query<Ticket>,
) -> ApiResult<Response> {
    let grant = authorized(&state, id, &ticket.ticket).await?;
    let sql = format!(
        "SELECT ({})->'artwork' FROM items i JOIN libraries l ON l.id=i.library_id LEFT JOIN progress p ON p.item_id=i.id AND p.profile_id=$2 WHERE i.id=$1",
        crate::catalog::ITEM_VALUE
    );
    let artwork: Option<Value> = sqlx::query_scalar(sqlx::AssertSqlSafe(sql))
        .bind(grant.item_id)
        .bind(grant.profile_id)
        .fetch_optional(&state.db)
        .await?
        .flatten();
    let target = artwork
        .as_ref()
        .and_then(|artwork| {
            Some((
                artwork["kind"].as_str()?,
                artwork["id"].as_str()?.parse::<Uuid>().ok()?,
            ))
        })
        .ok_or(ApiError(StatusCode::NOT_FOUND, "unavailable"))?;
    let bytes = crate::artwork::stored(&state, grant.source.library_id, target.0, target.1)
        .await
        .map_err(|_| ApiError(StatusCode::SERVICE_UNAVAILABLE, "artwork_unavailable"))?
        .ok_or(ApiError(StatusCode::NOT_FOUND, "unavailable"))?;
    Ok((
        [
            (header::CONTENT_TYPE, "image/jpeg"),
            (header::CACHE_CONTROL, "no-store"),
        ],
        bytes,
    )
        .into_response())
}
