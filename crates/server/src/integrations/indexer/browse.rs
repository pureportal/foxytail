use super::models::ReleasePage;
use crate::{
    AppState, auth,
    error::{ApiError, ApiResult},
    security,
};
use axum::{
    Json,
    extract::{Path, Query, State},
    http::{HeaderMap, StatusCode},
};
use chrono::{DateTime, Utc};
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};
use uuid::Uuid;

#[derive(Default, Deserialize, utoipa::IntoParams)]
#[serde(deny_unknown_fields)]
#[into_params(rename_all = "camelCase", parameter_in = Query)]
pub struct ReleaseQuery {
    search_id: Option<Uuid>,
    #[param(max_length = 500)]
    cursor: Option<String>,
    limit: Option<u32>,
}

#[derive(Deserialize, Serialize)]
#[serde(deny_unknown_fields)]
struct Continuation {
    scope: String,
    watermark: i64,
    snapshot: String,
    after: Option<Position>,
}

#[derive(Deserialize, Serialize)]
#[serde(deny_unknown_fields)]
struct Position {
    created_at: DateTime<Utc>,
    search: Uuid,
    eligible: bool,
    score: i32,
    id: Uuid,
}

#[derive(sqlx::FromRow)]
struct Row {
    created_at: DateTime<Utc>,
    search_id: Uuid,
    eligible: bool,
    score: i32,
    id: Uuid,
    value: Value,
}

#[utoipa::path(
    get,
    path = "/requests/{id}/releases",
    operation_id = "list_releases",
    tag = "releases",
    summary = "List releases found for a request",
    description = "Lists the releases found for a request, best first, with size, quality, language and why a release would not be chosen.",
    params(("id" = Uuid, Path), ReleaseQuery),
    responses((status = 200, description = "OK", body = ReleasePage)),
    extensions(("x-pureportal" = json!({"mcp": "catalog", "area": "downloads", "synonyms": ["search results", "candidates", "torrents", "nzbs"]})))
)]
pub async fn list(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(request): Path<Uuid>,
    Query(input): Query<ReleaseQuery>,
) -> ApiResult<Json<ReleasePage>> {
    let identity = auth::authenticate(&state, &headers).await?;
    identity.require_admin()?;
    let limit = input.limit.unwrap_or(50);
    if !(1..=100).contains(&limit) {
        return Err(ApiError(StatusCode::BAD_REQUEST, "invalid_release_query"));
    }
    let mut tx = state.db.begin().await?;
    let visible: Option<Uuid> =
        sqlx::query_scalar("SELECT id FROM requests WHERE id=$1 AND (NOT protected OR (profile_id=$2 AND $3)) FOR SHARE")
            .bind(request)
            .bind(identity.profile_id)
            .bind(identity.unlocked)
            .fetch_optional(&mut *tx)
            .await?;
    visible.ok_or(ApiError(StatusCode::NOT_FOUND, "unavailable"))?;
    let identity =
        auth::session_identity(&mut tx, identity.session_id, identity.profile_id).await?;
    identity.require_admin()?;
    let scope = security::digest(&json!({"operation":"request_releases","server":state.server_id,"session":identity.session_id,"profile":identity.profile_id,"permissions":identity.permissions_version,"request":request,"search":input.search_id}).to_string());
    let invalid = || ApiError(StatusCode::BAD_REQUEST, "invalid_cursor");
    let anchor: Option<Continuation> = match &input.cursor {
        None => None,
        Some(cursor) => {
            if cursor.len() > 2048 {
                return Err(invalid());
            }
            let clear =
                security::decrypt(cursor, &state.config.master_key).map_err(|_| invalid())?;
            let value: Continuation = serde_json::from_str(&clear).map_err(|_| invalid())?;
            if value.scope != scope || value.watermark < 0 {
                return Err(invalid());
            }
            Some(value)
        }
    };
    let (watermark, snapshot): (i64, String) = match &anchor {
        Some(value) => (value.watermark, value.snapshot.clone()),
        None => sqlx::query_as("SELECT COALESCE(max(c.ordinal),0),pg_current_snapshot()::text FROM release_candidates c JOIN release_searches s ON s.id=c.search_id WHERE s.request_id=$1 AND ($2::uuid IS NULL OR s.id=$2)")
            .bind(request).bind(input.search_id).fetch_one(&mut *tx).await?,
    };
    let position = anchor.as_ref().and_then(|value| value.after.as_ref());
    let mut rows: Vec<Row> = sqlx::query_as("SELECT s.created_at,s.id search_id,(c.assessment->>'eligible')::boolean eligible,(c.assessment->>'score')::integer score,c.id,jsonb_build_object('id',c.id,'search_id',s.id,'indexer_id',s.indexer_id,'release',c.release,'assessment',c.assessment,'created_at',s.created_at) value FROM release_candidates c JOIN release_searches s ON s.id=c.search_id WHERE s.request_id=$1 AND ($2::uuid IS NULL OR s.id=$2) AND c.ordinal<=$3 AND pg_visible_in_snapshot(c.inserted_xid,$10::pg_snapshot) AND ($4::timestamptz IS NULL OR (s.created_at,s.id,(c.assessment->>'eligible')::boolean,(c.assessment->>'score')::integer,c.id)<($4,$5,$6,$7,$8)) ORDER BY s.created_at DESC,s.id DESC,(c.assessment->>'eligible')::boolean DESC,(c.assessment->>'score')::integer DESC,c.id DESC LIMIT $9")
        .bind(request).bind(input.search_id).bind(watermark)
        .bind(position.map(|v|v.created_at)).bind(position.map(|v|v.search))
        .bind(position.map(|v|v.eligible)).bind(position.map(|v|v.score)).bind(position.map(|v|v.id))
        .bind(i64::from(limit)+1).bind(&snapshot).fetch_all(&mut *tx).await?;
    let more = rows.len() > limit as usize;
    rows.truncate(limit as usize);
    let next_cursor = if let Some(last) = rows.last().filter(|_| more) {
        let clear = serde_json::to_string(&Continuation {
            scope: scope.clone(),
            watermark,
            snapshot: snapshot.clone(),
            after: Some(Position {
                created_at: last.created_at,
                search: last.search_id,
                eligible: last.eligible,
                score: last.score,
                id: last.id,
            }),
        })
        .map_err(|_| ApiError(StatusCode::INTERNAL_SERVER_ERROR, "release_page_failed"))?;
        Some(
            security::encrypt(&clear, &state.config.master_key)
                .map_err(|_| ApiError(StatusCode::INTERNAL_SERVER_ERROR, "release_page_failed"))?,
        )
    } else {
        None
    };
    let cursor = match input.cursor {
        Some(cursor) => cursor,
        None => {
            let clear = serde_json::to_string(&Continuation {
                scope,
                watermark,
                snapshot,
                after: None,
            })
            .map_err(|_| ApiError(StatusCode::INTERNAL_SERVER_ERROR, "release_page_failed"))?;
            security::encrypt(&clear, &state.config.master_key)
                .map_err(|_| ApiError(StatusCode::INTERNAL_SERVER_ERROR, "release_page_failed"))?
        }
    };
    let summary: Option<Value> = sqlx::query_scalar("SELECT jsonb_build_object('id',s.id,'indexer_id',s.indexer_id,'total',s.total,'loaded',(SELECT count(*) FROM release_candidates c WHERE c.search_id=s.id),'next_offset',CASE WHEN s.created_at>clock_timestamp()-interval '24 hours' THEN s.next_offset END,'expires_at',s.created_at+interval '24 hours') FROM release_searches s WHERE s.request_id=$1 AND ($2::uuid IS NULL OR s.id=$2) ORDER BY s.created_at DESC,s.id DESC LIMIT 1")
        .bind(request).bind(input.search_id).fetch_optional(&mut *tx).await?;
    tx.commit().await?;
    crate::api::response(
        json!({"items":rows.into_iter().map(|row|row.value).collect::<Vec<_>>(),"cursor":cursor,"next_cursor":next_cursor,"search":summary}),
    )
}
