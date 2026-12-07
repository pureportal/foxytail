use crate::catalog::ITEM_VALUE;
use crate::{
    AppState, auth,
    error::{ApiError, ApiResult},
};
use axum::{
    Json,
    extract::{Path, State},
    http::{HeaderMap, StatusCode},
    response::sse::{Event, KeepAlive, Sse},
};
use futures_util::{Stream, stream};
use serde::Deserialize;
use serde_json::{Value, json};
use std::{convert::Infallible, time::Duration};
use uuid::Uuid;
pub(crate) mod coverage;
pub(crate) mod creation;
mod history;
pub mod policy;
pub(crate) mod recovery;
pub mod scope;
pub(crate) use history::record_change;

#[derive(Deserialize, utoipa::ToSchema)]
#[serde(deny_unknown_fields)]
pub struct RequestInput {
    kind: String,
    title: String,
    #[serde(default)]
    scope: scope::RequestScope,
    #[serde(default)]
    episode_numbers: Vec<u32>,
    #[serde(default)]
    protected: bool,
    #[serde(default)]
    languages: Vec<String>,
}
#[utoipa::path(post, path = "/api/v1/requests", operation_id = "requests_create", tag = "requests", request_body = RequestInput, responses((status = 200, body = crate::api::models::RequestCreated), (status = "default", body = crate::api::models::Error)), security(("bearer" = []), ("cookie" = [], "csrf" = [])))]
pub async fn create(
    State(state): State<AppState>,
    headers: HeaderMap,
    Json(input): Json<RequestInput>,
) -> ApiResult<Json<crate::api::models::RequestCreated>> {
    let identity = auth::authenticate(&state, &headers).await?;
    identity.require_grown_up()?;
    auth::throttle(&state, &format!("request:{}", identity.profile_id), 20).await?;
    if input.title.trim().is_empty()
        || input.title.len() > 300
        || !matches!(
            input.kind.as_str(),
            "movie"
                | "series"
                | "anime"
                | "music"
                | "adult"
                | "book"
                | "children"
                | "comic"
                | "manga"
        )
        || (input.kind == "adult" && !input.protected)
        || input.title.chars().any(char::is_control)
        || input.scope.validate(&input.kind).is_err()
    {
        return Err(ApiError(StatusCode::BAD_REQUEST, "invalid_request"));
    }
    if input.protected && !identity.unlocked {
        return Err(ApiError(StatusCode::NOT_FOUND, "unavailable"));
    }
    let episodes = input
        .scope
        .manual_episodes(input.episode_numbers)
        .map_err(|_| ApiError(StatusCode::BAD_REQUEST, "invalid_request_episodes"))?;
    let languages = creation::languages(&input.kind, &input.languages)?;
    let request = creation::ResolvedRequest {
        title: input.title,
        kind: input.kind,
        protected: input.protected,
        scope: input.scope,
        source: None,
        episodes,
        languages,
        resolution: None,
        upgrade_files: Vec::new(),
    };
    Ok(Json(creation::create(&state, &identity, &request).await?))
}
const LIBRARY_LANGUAGES: &str = "ARRAY(SELECT DISTINCT language FROM request_items ri JOIN book_entries b ON b.item_id=ri.item_id CROSS JOIN unnest(b.languages) AS language WHERE ri.request_id=r.id ORDER BY 1)";
const ASSISTANT_NOTE: &str = "(SELECT jsonb_build_object('task',a.task,'result',a.result,'summary',a.summary,'created_at',a.created_at) FROM ai_runs a WHERE a.request_id=r.id AND a.state='answered' AND a.summary IS NOT NULL AND a.created_at>=coalesce((SELECT max(h.created_at) FROM request_history h WHERE h.request_id=r.id AND h.status='monitoring'),'-infinity') AND ((r.status='monitoring' AND a.task IN ('release_names','release_identity')) OR (r.status='needs_attention' AND ((a.task='request_recovery' AND a.result='waiting') OR (a.task='import_identity' AND a.result IN ('review','rejected') AND r.reason IN ('import_identity_review','import_identity_mismatch')))) OR (r.status IN ('selected','submitted','downloading') AND a.task='release_pick')) ORDER BY a.created_at DESC,a.id DESC LIMIT 1)";
const RELEASE: &str = "(SELECT jsonb_build_object('date',d.details->>'release_date','home_date',d.details->>'home_release_date') FROM title_details d WHERE d.provider='tmdb' AND r.provider IN ('tmdb:movie','tmdb:tv') AND d.entity=split_part(r.provider,':',2) AND d.provider_id=r.external_id AND d.details IS NOT NULL)";

pub(crate) fn automatic_sql(request: &str) -> String {
    format!(
        "({request}.upgrade OR EXISTS(SELECT 1 FROM auto_requested_titles automatic WHERE automatic.request_id={request}.id))"
    )
}

fn request_sql(profile: &str, admin: &str, session: &str) -> String {
    format!(
        "(to_jsonb(r)-'source_metadata')||jsonb_build_object('automatic_acquisition',r.status NOT IN ('cancelled','rejected') AND EXISTS(SELECT 1 FROM request_search_monitors m WHERE m.request_id=r.id AND m.enabled AND m.automatic_library_id IS NOT NULL),'automatic',{AUTOMATIC},'requested_by',CASE WHEN {admin} THEN (SELECT coalesce(jsonb_agg(p.name ORDER BY i.created_at,p.id),'[]'::jsonb) FROM request_interests i JOIN profiles p ON p.id=i.profile_id WHERE i.request_id=r.id) ELSE '[]'::jsonb END,'submission_pending',EXISTS(SELECT 1 FROM provider_operations o WHERE o.request_id=r.id AND o.operation='release_submit' AND o.state IN ('queued','running') AND o.expires_at>now()),'submission_operation_id',(SELECT o.id FROM provider_operations o WHERE o.request_id=r.id AND o.operation='release_submit' AND o.state IN ('queued','running') AND o.expires_at>now() AND {admin} AND o.profile_id={profile} AND o.session_id={session} LIMIT 1),'activity',(SELECT jsonb_build_object('monitor_error',m.last_error,'last_search_at',m.last_search_at,'next_search_at',m.next_search_at,'searching',r.status='monitoring' AND (m.active_search_id IS NOT NULL OR m.next_search_at<=clock_timestamp()),'target_library',(SELECT l.name FROM libraries l WHERE l.id=m.automatic_library_id),'policy',m.policy,'last_search',CASE WHEN r.status='monitoring' THEN {LAST_SEARCH_SUMMARY} END) FROM request_search_monitors m WHERE m.request_id=r.id AND m.enabled),'download',{DOWNLOAD},'episode_summary',{EPISODE_SUMMARY},'retry_at',{RETRY_AT},'assistant',{ASSISTANT_NOTE},'release',{RELEASE},'library_languages',{LIBRARY_LANGUAGES},'poster',r.source_metadata->'fields'->>'poster_file','year',CASE WHEN jsonb_typeof(r.source_metadata->'fields'->'year')='number' THEN r.source_metadata->'fields'->'year' END)",
        AUTOMATIC = automatic_sql("r"),
        DOWNLOAD = download_sql(),
        RETRY_AT = recovery::retry_at_sql()
    )
}
fn download_sql() -> String {
    format!(
        "(SELECT jsonb_build_object('status',a.status,'download_id',a.download_id,'percentage',a.details->'percentage','downloaded',a.details->'downloaded','size',a.details->'size','speed',a.details->'speed','waiting',a.details->'waiting','ahead',CASE WHEN a.status='queued' THEN (SELECT count(*) FROM acquisitions q JOIN requests queued ON queued.id=q.request_id WHERE q.id<>a.id AND ((q.status IN ('downloading','post_processing') AND (NOT {QUEUED_AUTOMATIC} OR {AUTOMATIC})) OR (q.status='queued' AND ({QUEUED_AUTOMATIC},q.submitted_at,q.id)<({AUTOMATIC},a.submitted_at,a.id)))) END,'release_title',c.release->>'title','release_size',c.release->'size','score',(c.assessment->>'score')::integer,'traits',c.assessment->'traits','library',l.name,'skipped',coalesce(a.details->'import_skipped','[]'::jsonb)) FROM acquisitions a LEFT JOIN release_candidates c ON c.id=a.release_id LEFT JOIN libraries l ON l.id=a.library_id WHERE a.request_id=r.id AND a.status<>'cancelled' ORDER BY a.submitted_at DESC NULLS LAST,a.id LIMIT 1)",
        QUEUED_AUTOMATIC = automatic_sql("queued"),
        AUTOMATIC = automatic_sql("r")
    )
}
const LAST_SEARCH_SUMMARY: &str = "(SELECT jsonb_build_object('found',s.total,'usable',(SELECT count(*) FROM release_candidates c WHERE c.search_id=s.id AND (c.assessment->>'eligible')::boolean),'rejected',(SELECT count(*) FROM release_candidates c WHERE c.search_id=s.id AND NOT (c.assessment->>'eligible')::boolean),'reason',(SELECT rejection.code FROM release_candidates c CROSS JOIN LATERAL jsonb_array_elements_text(c.assessment->'reasons') AS rejection(code) WHERE c.search_id=s.id AND NOT (c.assessment->>'eligible')::boolean AND rejection.code NOT IN ('identity_requires_review','provider_identity_matched','title_year_matched','title_author_matched','title_matched','preferred_book_format','preferred_format','preferred_language','requested_language','preferred_group') GROUP BY rejection.code ORDER BY count(*) DESC,rejection.code LIMIT 1)) FROM release_searches s WHERE s.request_id=r.id ORDER BY s.created_at DESC LIMIT 1)";
const EPISODE_SUMMARY: &str = "(SELECT jsonb_build_object('total',count(*),'released',count(*) FILTER (WHERE e.air_date IS NULL OR e.air_date<=CURRENT_DATE),'available',count(*) FILTER (WHERE EXISTS(SELECT 1 FROM request_episode_items linked JOIN items i ON i.id=linked.item_id JOIN libraries l ON l.id=i.library_id JOIN media_files f ON f.item_id=i.id WHERE linked.request_id=e.request_id AND linked.season=e.season AND linked.episode=e.episode AND l.available AND f.available AND (r.resolution IS NULL OR video_resolution_class(f.video_resolution)=r.resolution)))) FROM request_episodes e WHERE e.request_id=r.id HAVING count(*)>0)";
#[utoipa::path(get, path = "/api/v1/requests", operation_id = "requests_list", tag = "requests", responses((status = 200, body = Vec<crate::api::models::MediaRequest>), (status = "default", body = crate::api::models::Error)), security(("bearer" = []), ("cookie" = [])))]
pub async fn list(
    State(state): State<AppState>,
    headers: HeaderMap,
) -> ApiResult<Json<Vec<crate::api::models::MediaRequest>>> {
    let identity = auth::authenticate(&state, &headers).await?;
    let query = format!(
        "SELECT {} FROM requests r WHERE NOT (r.upgrade AND r.status='cancelled') AND (EXISTS(SELECT 1 FROM request_interests interested WHERE interested.request_id=r.id AND interested.profile_id=$1) OR $2) AND (NOT protected OR (profile_id=$1 AND $3)) ORDER BY r.status IN ('available','cancelled','rejected'),r.updated_at DESC,r.id LIMIT 300",
        request_sql("$1", "$2", "$4")
    );
    crate::api::response(json!(
        sqlx::query_scalar::<_, Value>(sqlx::AssertSqlSafe(query))
            .bind(identity.profile_id)
            .bind(identity.admin)
            .bind(identity.unlocked)
            .bind(identity.session_id)
            .fetch_all(&state.db)
            .await?
    ))
}
#[utoipa::path(get, path = "/api/v1/requests/summary", operation_id = "requests_summary", tag = "requests", responses((status = 200, body = crate::api::models::RequestSummary), (status = "default", body = crate::api::models::Error)), security(("bearer" = []), ("cookie" = [])))]
pub async fn summary(
    State(state): State<AppState>,
    headers: HeaderMap,
) -> ApiResult<Json<crate::api::models::RequestSummary>> {
    let identity = auth::authenticate(&state, &headers).await?;
    let query = format!(
        "SELECT jsonb_build_object('active',count(*) FILTER (WHERE r.status IN ('submitted','downloading','validating','importing')),'attention',count(*) FILTER (WHERE r.status='needs_attention' AND r.reason IS DISTINCT FROM 'import_quality_check' AND {} IS NULL),'approval',count(*) FILTER (WHERE r.status='awaiting_approval')) FROM requests r WHERE r.status IN ('submitted','downloading','validating','importing','needs_attention','awaiting_approval') AND (EXISTS(SELECT 1 FROM request_interests interested WHERE interested.request_id=r.id AND interested.profile_id=$1) OR $2) AND (NOT protected OR (profile_id=$1 AND $3))",
        recovery::retry_at_sql()
    );
    crate::api::response(
        sqlx::query_scalar::<_, Value>(sqlx::AssertSqlSafe(query))
            .bind(identity.profile_id)
            .bind(identity.admin)
            .bind(identity.unlocked)
            .fetch_one(&state.db)
            .await?,
    )
}
#[utoipa::path(get, path = "/api/v1/requests/{id}", operation_id = "requests_detail", tag = "requests", params(("id" = Uuid, Path)), responses((status = 200, body = crate::api::models::RequestDetail), (status = "default", body = crate::api::models::Error)), security(("bearer" = []), ("cookie" = [])))]
pub async fn detail(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(id): Path<Uuid>,
) -> ApiResult<Json<crate::api::models::RequestDetail>> {
    let identity = auth::authenticate(&state, &headers).await?;
    let query = format!(
        "SELECT {} FROM requests r WHERE id=$1 AND (EXISTS(SELECT 1 FROM request_interests interested WHERE interested.request_id=r.id AND interested.profile_id=$2) OR $3) AND (NOT protected OR (profile_id=$2 AND $4))",
        request_sql("$2", "$3", "$5")
    );
    let request: Value = sqlx::query_scalar(sqlx::AssertSqlSafe(query))
        .bind(id)
        .bind(identity.profile_id)
        .bind(identity.admin)
        .bind(identity.unlocked)
        .bind(identity.session_id)
        .fetch_one(&state.db)
        .await?;
    let history: Vec<Value> = sqlx::query_scalar(
        "SELECT to_jsonb(h) FROM request_history h WHERE request_id=$1 ORDER BY id",
    )
    .bind(id)
    .fetch_all(&state.db)
    .await?;
    let query = format!(
        "SELECT {ITEM_VALUE}||jsonb_build_object('release_id',t.release_id,'parent_title',r.title) FROM request_items ri JOIN items i ON i.id=ri.item_id JOIN libraries l ON l.id=i.library_id LEFT JOIN progress p ON p.item_id=i.id AND p.profile_id=$2 LEFT JOIN music_tracks t ON t.item_id=i.id LEFT JOIN music_releases r ON r.id=t.release_id WHERE {} AND l.available AND ri.request_id=$4 AND EXISTS(SELECT 1 FROM media_files f WHERE f.item_id=i.id AND f.available) ORDER BY i.sort_title,i.id LIMIT 1000",
        crate::catalog::ACCESS
    );
    let items: Vec<Value> = sqlx::query_scalar(sqlx::AssertSqlSafe(query))
        .bind(identity.age_limit)
        .bind(identity.profile_id)
        .bind(identity.unlocked)
        .bind(id)
        .fetch_all(&state.db)
        .await?;
    let episodes:Vec<Value>=sqlx::query_scalar("SELECT jsonb_build_object('season',e.season,'episode',e.episode,'title',e.title,'air_date',e.air_date,'available',EXISTS(SELECT 1 FROM request_episode_items linked JOIN items i ON i.id=linked.item_id JOIN libraries l ON l.id=i.library_id WHERE linked.request_id=e.request_id AND linked.season=e.season AND linked.episode=e.episode AND l.available AND (NOT l.protected OR $2) AND EXISTS(SELECT 1 FROM media_files f WHERE f.item_id=i.id AND f.available))) FROM request_episodes e WHERE request_id=$1 ORDER BY season,episode")
        .bind(id).bind(identity.unlocked).fetch_all(&state.db).await?;
    crate::api::response(
        json!({"request":request,"history":history,"items":items,"episodes":episodes}),
    )
}
#[derive(Deserialize, utoipa::ToSchema)]
pub struct Transition {
    status: String,
    reason: Option<String>,
}
#[utoipa::path(patch, path = "/api/v1/requests/{id}", operation_id = "requests_transition", tag = "requests", request_body = Transition, params(("id" = Uuid, Path)), responses((status = 204), (status = "default", body = crate::api::models::Error)), security(("bearer" = []), ("cookie" = [], "csrf" = [])))]
pub async fn transition(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(id): Path<Uuid>,
    Json(input): Json<Transition>,
) -> ApiResult<StatusCode> {
    let identity = auth::authenticate(&state, &headers).await?;
    let mut tx = state.db.begin().await?;
    let (owner, old, protected): (Uuid, String, bool) =
        sqlx::query_as("SELECT profile_id,status,protected FROM requests WHERE id=$1 FOR UPDATE")
            .bind(id)
            .fetch_one(&mut *tx)
            .await?;
    let interested: bool = sqlx::query_scalar(
        "SELECT EXISTS(SELECT 1 FROM request_interests WHERE request_id=$1 AND profile_id=$2)",
    )
    .bind(id)
    .bind(identity.profile_id)
    .fetch_one(&mut *tx)
    .await?;
    if !interested && !identity.admin
        || protected && (!identity.unlocked || owner != identity.profile_id)
    {
        return Err(ApiError(StatusCode::NOT_FOUND, "unavailable"));
    }
    let permitted = if input.status == "cancelled" {
        matches!(
            old.as_str(),
            "awaiting_approval" | "monitoring" | "needs_attention"
        )
    } else {
        identity.admin
            && matches!(
                (old.as_str(), input.status.as_str()),
                ("awaiting_approval", "monitoring" | "rejected")
                    | ("needs_attention" | "monitoring", "monitoring")
            )
    };
    if !permitted {
        return Err(ApiError(StatusCode::CONFLICT, "invalid_transition"));
    }
    if input
        .reason
        .as_ref()
        .is_some_and(|reason| reason.len() > 1000 || reason.chars().any(char::is_control))
    {
        return Err(ApiError(StatusCode::BAD_REQUEST, "invalid_reason"));
    }
    if input.status == "cancelled" && interested {
        let others: bool = sqlx::query_scalar(
            "SELECT EXISTS(SELECT 1 FROM request_interests WHERE request_id=$1 AND profile_id<>$2)",
        )
        .bind(id)
        .bind(identity.profile_id)
        .fetch_one(&mut *tx)
        .await?;
        if others {
            sqlx::query("DELETE FROM request_interests WHERE request_id=$1 AND profile_id=$2")
                .bind(id)
                .bind(identity.profile_id)
                .execute(&mut *tx)
                .await?;
            sqlx::query("INSERT INTO events(profile_id,protected,kind,payload) VALUES($1,$2,'request_withdrawn',$3)")
                .bind(identity.profile_id).bind(protected).bind(json!({"request_id":id}))
                .execute(&mut *tx).await?;
            sqlx::query("INSERT INTO audit_events(account_id,action,object_id) VALUES($1,'request_withdrawn',$2)")
                .bind(identity.account_id).bind(id).execute(&mut *tx).await?;
            tx.commit().await?;
            return Ok(StatusCode::NO_CONTENT);
        }
    }
    if old == "needs_attention" && input.status == "monitoring" {
        let reason: Option<String> = sqlx::query_scalar("SELECT reason FROM requests WHERE id=$1")
            .bind(id)
            .fetch_one(&mut *tx)
            .await?;
        if matches!(
            reason.as_deref(),
            Some("import_failed" | "import_storage_full")
        ) && crate::acquisition_import::requeue(&mut tx, id).await?
        {
            tx.commit().await?;
            return Ok(StatusCode::NO_CONTENT);
        }
        crate::acquisition_import::discard_latest(&mut tx, id).await?;
        crate::integrations::indexer::monitor::search_now(&mut tx, id).await?;
    }
    if old == "monitoring" && input.status == "monitoring" {
        crate::integrations::indexer::identity::forget_unsure(&mut tx, id).await?;
        if crate::integrations::indexer::monitor::search_now(&mut tx, id).await? {
            crate::jobs::enqueue_in(
                &mut tx,
                "release_search",
                json!({"request_id": id}),
                format!("release_search:{id}"),
            )
            .await?;
        } else {
            crate::integrations::indexer::monitor::automate(&mut tx, id).await?;
        }
        tx.commit().await?;
        return Ok(StatusCode::NO_CONTENT);
    }
    record_change(&mut tx, id, &input.status, input.reason.as_deref()).await?;
    if input.status == "monitoring" && !coverage::refresh_in(&mut tx, id).await? {
        crate::integrations::indexer::monitor::automate(&mut tx, id).await?;
    }
    tx.commit().await?;
    Ok(StatusCode::NO_CONTENT)
}
#[utoipa::path(get, path = "/api/v1/events", operation_id = "requests_events", tag = "requests", params(("Last-Event-ID" = Option<i64>, Header)), responses((status = 200, body = String, content_type = "text/event-stream"), (status = "default", body = crate::api::models::Error)), security(("bearer" = []), ("cookie" = [])))]
pub async fn events(
    State(state): State<AppState>,
    headers: HeaderMap,
) -> ApiResult<Sse<impl Stream<Item = Result<Event, Infallible>>>> {
    let identity = auth::authenticate(&state, &headers).await?;
    let cursor = headers
        .get("last-event-id")
        .and_then(|v| v.to_str().ok())
        .and_then(|v| v.parse::<i64>().ok())
        .unwrap_or(0)
        .max(0);
    let stream = stream::unfold(
        (state, identity, headers, cursor),
        |(state, identity, headers, mut cursor)| async move {
            loop {
                let fresh = match auth::authenticate(&state, &headers).await {
                    Ok(fresh)
                        if fresh.profile_id == identity.profile_id
                            && fresh.permissions_version == identity.permissions_version
                            && fresh.admin == identity.admin
                            && fresh.adult == identity.adult
                            && (!identity.unlocked || fresh.unlocked) =>
                    {
                        fresh
                    }
                    _ => return None,
                };
                let row = sqlx::query_as::<_, (i64, String, Value)>(
                    "SELECT e.id,e.kind,e.payload FROM events e
                    JOIN sessions s ON s.id=$4 AND s.profile_id=e.profile_id
                    JOIN profiles p ON p.id=s.profile_id
                    JOIN accounts a ON a.id=s.account_id
                    WHERE e.id>$1 AND e.profile_id=$2 AND p.permissions_version=$5
                        AND NOT s.revoked AND s.expires_at>now()
                        AND (NOT e.protected OR ($3 AND a.adult AND s.unlocked_until>now()))
                    ORDER BY e.id LIMIT 1",
                )
                .bind(cursor)
                .bind(fresh.profile_id)
                .bind(fresh.unlocked)
                .bind(fresh.session_id)
                .bind(fresh.permissions_version)
                .fetch_optional(&state.db)
                .await;
                let row = match row {
                    Ok(row) => row,
                    Err(_) => {
                        tracing::warn!("event_poll_failed");
                        return None;
                    }
                };
                if let Some((id, kind, payload)) = row {
                    cursor = id;
                    let event = Event::default()
                        .id(id.to_string())
                        .event(kind)
                        .data(payload.to_string());
                    return Some((Ok(event), (state, identity, headers, cursor)));
                }
                tokio::time::sleep(Duration::from_secs(2)).await;
            }
        },
    );
    Ok(Sse::new(stream).keep_alive(KeepAlive::new().interval(Duration::from_secs(15))))
}
