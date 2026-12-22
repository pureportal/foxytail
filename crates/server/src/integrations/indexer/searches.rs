use crate::{
    AppState, auth,
    error::{ApiError, ApiResult},
};
use axum::{
    Json,
    extract::{Path, Query, State},
    http::{HeaderMap, StatusCode},
};
use chrono::{DateTime, Utc};
use pureportal_api::cursor::Page;
use serde::{Deserialize, Serialize};
use serde_json::Value;
use uuid::Uuid;

#[derive(Deserialize, Serialize, utoipa::ToSchema)]
#[schema(rename_all = "camelCase")]
pub struct ReasonCount {
    pub reason: String,
    pub count: i64,
}

#[derive(Deserialize, Serialize, utoipa::ToSchema)]
#[schema(rename_all = "camelCase")]
pub struct FoundRelease {
    #[schema(schema_with = crate::api::untrusted_text)]
    pub title: String,
    pub usable: bool,
    pub score: i64,
    pub reasons: Vec<String>,
    pub size: Option<i64>,
}

#[derive(Serialize, utoipa::ToSchema)]
#[schema(rename_all = "camelCase")]
pub struct RequestSearch {
    pub id: Uuid,
    pub created_at: DateTime<Utc>,
    pub indexer: String,
    pub queries: Vec<String>,
    pub found: i64,
    pub usable: i64,
    #[schema(schema_with = crate::api::untrusted_optional_text)]
    pub chosen: Option<String>,
    pub reasons: Vec<ReasonCount>,
    pub releases: Vec<FoundRelease>,
}

type SearchRow = (
    Uuid,
    DateTime<Utc>,
    String,
    Vec<String>,
    i64,
    i64,
    Option<String>,
    Value,
    Value,
);

#[utoipa::path(
    get,
    path = "/requests/{id}/release-searches",
    operation_id = "list_release_searches",
    tag = "releases",
    summary = "List release searches of a request",
    description = "Lists the indexer searches made for a request, newest first, with how many releases each found.",
    params(("id" = Uuid, Path, description = "Request ID"), crate::api::Pagination),
    responses((status = 200, description = "OK", body = Page<RequestSearch>)),
    extensions(("x-pureportal" = json!({"mcp": "catalog", "area": "downloads"})))
)]
pub async fn list(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(id): Path<Uuid>,
    Query(page): Query<crate::api::Pagination>,
) -> ApiResult<Json<Page<RequestSearch>>> {
    let identity = auth::authenticate(&state, &headers).await?;
    identity.require_admin()?;
    let (protected, owner): (bool, Uuid) =
        sqlx::query_as("SELECT protected,profile_id FROM requests WHERE id=$1")
            .bind(id)
            .fetch_optional(&state.db)
            .await?
            .ok_or(ApiError(StatusCode::NOT_FOUND, "unavailable"))?;
    identity.require_private_access(protected, owner)?;
    let rows: Vec<SearchRow> = sqlx::query_as("SELECT s.id,s.created_at,coalesce(i.name,'Indexer'),s.queries,s.total,(SELECT count(*) FROM release_candidates c WHERE c.search_id=s.id AND (c.assessment->>'eligible')::boolean),(SELECT c.release->>'title' FROM release_candidates c WHERE c.search_id=s.id AND (EXISTS(SELECT 1 FROM acquisitions a WHERE a.release_id=c.id) OR EXISTS(SELECT 1 FROM automatic_acquisitions a WHERE a.release_id=c.id)) LIMIT 1),coalesce((SELECT jsonb_agg(jsonb_build_object('reason',counted.code,'count',counted.total) ORDER BY counted.total DESC,counted.code) FROM (SELECT rejection.code,count(*) total FROM release_candidates c CROSS JOIN LATERAL jsonb_array_elements_text(c.assessment->'reasons') AS rejection(code) WHERE c.search_id=s.id AND NOT (c.assessment->>'eligible')::boolean AND rejection.code NOT IN ('identity_requires_review','provider_identity_matched','title_year_matched','title_author_matched','title_matched','preferred_book_format','preferred_format','preferred_language','requested_language','required_words_matched','preferred_group') GROUP BY rejection.code ORDER BY count(*) DESC,rejection.code LIMIT 6) counted),'[]'::jsonb),coalesce((SELECT jsonb_agg(jsonb_build_object('title',ranked.release->>'title','usable',(ranked.assessment->>'eligible')::boolean,'score',coalesce((ranked.assessment->>'score')::bigint,0),'reasons',coalesce(ranked.assessment->'reasons','[]'::jsonb),'size',CASE WHEN jsonb_typeof(ranked.release->'size')='number' THEN ranked.release->'size' END) ORDER BY (ranked.assessment->>'eligible')::boolean DESC,(ranked.assessment->>'score')::bigint DESC) FROM (SELECT c.release,c.assessment FROM release_candidates c WHERE c.search_id=s.id ORDER BY (c.assessment->>'eligible')::boolean DESC,(c.assessment->>'score')::bigint DESC,c.id LIMIT 8) ranked),'[]'::jsonb) FROM release_searches s LEFT JOIN integrations i ON i.id=s.indexer_id WHERE s.request_id=$1 ORDER BY s.created_at DESC,s.id DESC LIMIT 12")
        .bind(id)
        .fetch_all(&state.db)
        .await?;
    let invalid = || {
        ApiError(
            StatusCode::INTERNAL_SERVER_ERROR,
            "response_contract_failure",
        )
    };
    let searches = rows
        .into_iter()
        .map(
            |(id, created_at, indexer, queries, found, usable, chosen, reasons, releases)| {
                Ok(RequestSearch {
                    id,
                    created_at,
                    indexer,
                    queries,
                    found,
                    usable,
                    chosen,
                    reasons: serde_json::from_value(reasons).map_err(|_| invalid())?,
                    releases: serde_json::from_value(releases).map_err(|_| invalid())?,
                })
            },
        )
        .collect::<ApiResult<Vec<_>>>()?;
    Ok(Json(page.apply(searches, |search| search.id)?))
}
