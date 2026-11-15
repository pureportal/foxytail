use crate::{
    AppState, auth,
    error::{ApiError, ApiResult},
    integrations::indexer::{self, models::ReleaseFormat, monitor},
    jobs,
    metadata::{
        discover,
        providers::{ContentScope, Reference},
        transport,
    },
    requests::{creation, scope::RequestScope},
};
use axum::{
    Json,
    extract::{Path, State},
    http::{HeaderMap, StatusCode},
};
use chrono::{DateTime, Utc};
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};
use std::time::Duration;
use uuid::Uuid;

const INTERVAL: Duration = Duration::from_secs(6 * 3600);
const JOB_KEY: &str = "auto-requests";

#[derive(Clone, Copy, Debug, PartialEq, Eq, Deserialize, Serialize, utoipa::ToSchema)]
#[serde(rename_all = "snake_case")]
pub enum AutoRequestKind {
    Movie,
    AnimeMovie,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Deserialize, Serialize, utoipa::ToSchema)]
#[serde(rename_all = "snake_case")]
pub enum AutoRequestList {
    Trending,
    Popular,
}

impl AutoRequestKind {
    fn value(self) -> &'static str {
        match self {
            Self::Movie => "movie",
            Self::AnimeMovie => "anime_movie",
        }
    }
}

impl AutoRequestList {
    fn value(self) -> &'static str {
        match self {
            Self::Trending => "trending",
            Self::Popular => "popular",
        }
    }
}

#[derive(Deserialize, Serialize, utoipa::ToSchema)]
pub struct AutoRequestRule {
    pub kind: AutoRequestKind,
    pub list: AutoRequestList,
    pub enabled: bool,
    pub top: u8,
    pub requested: u32,
    pub last_run_at: Option<DateTime<Utc>>,
    pub last_error: Option<String>,
}

#[derive(Deserialize, utoipa::ToSchema)]
#[serde(deny_unknown_fields)]
pub struct AutoRequestInput {
    pub enabled: bool,
    pub top: u8,
}

const RULE: &str = "jsonb_build_object('kind',kind,'list',list,'enabled',enabled,'top',top,'requested',requested,'last_run_at',last_run_at,'last_error',last_error)";

async fn rules(connection: &mut sqlx::PgConnection) -> ApiResult<Vec<AutoRequestRule>> {
    let values: Vec<Value> = sqlx::query_scalar(sqlx::AssertSqlSafe(format!(
        "SELECT {RULE} FROM auto_request_rules ORDER BY kind,list"
    )))
    .fetch_all(connection)
    .await?;
    values
        .into_iter()
        .map(|value| {
            serde_json::from_value(value).map_err(|_| {
                ApiError(
                    StatusCode::INTERNAL_SERVER_ERROR,
                    "response_contract_failure",
                )
            })
        })
        .collect()
}

#[utoipa::path(get, path = "/api/v1/auto-requests", operation_id = "auto_requests", tag = "requests", responses((status = 200, body = Vec<AutoRequestRule>), (status = "default", body = crate::api::models::Error)), security(("bearer" = []), ("cookie" = [])))]
pub async fn inspect(
    State(state): State<AppState>,
    headers: HeaderMap,
) -> ApiResult<Json<Vec<AutoRequestRule>>> {
    auth::authenticate(&state, &headers)
        .await?
        .require_admin()?;
    Ok(Json(rules(&mut *state.db.acquire().await?).await?))
}

#[utoipa::path(put, path = "/api/v1/auto-requests/{kind}/{list}", operation_id = "auto_requests_update", tag = "requests", params(("kind" = AutoRequestKind, Path), ("list" = AutoRequestList, Path)), request_body = AutoRequestInput, responses((status = 200, body = Vec<AutoRequestRule>), (status = "default", body = crate::api::models::Error)), security(("bearer" = []), ("cookie" = [], "csrf" = [])))]
pub async fn update(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path((kind, list)): Path<(AutoRequestKind, AutoRequestList)>,
    Json(input): Json<AutoRequestInput>,
) -> ApiResult<Json<Vec<AutoRequestRule>>> {
    let identity = auth::authenticate(&state, &headers).await?;
    identity.require_admin()?;
    if input.enabled && !identity.adult {
        return Err(ApiError(
            StatusCode::FORBIDDEN,
            "monitor_authorization_required",
        ));
    }
    if !(1..=20).contains(&input.top) {
        return Err(ApiError(StatusCode::BAD_REQUEST, "invalid_auto_request"));
    }
    let mut tx = state.db.begin().await?;
    sqlx::query("INSERT INTO auto_request_rules(kind,list,enabled,top,profile_id) VALUES($1,$2,$3,$4,$5) ON CONFLICT(kind,list) DO UPDATE SET enabled=excluded.enabled,top=excluded.top,profile_id=excluded.profile_id,last_error=NULL,updated_at=now()")
        .bind(kind.value())
        .bind(list.value())
        .bind(input.enabled)
        .bind(i32::from(input.top))
        .bind(identity.profile_id)
        .execute(&mut *tx)
        .await?;
    if input.enabled {
        jobs::enqueue_in(&mut tx, "auto_requests", json!({}), JOB_KEY.into()).await?;
    }
    let saved = rules(&mut tx).await?;
    tx.commit().await?;
    Ok(Json(saved))
}

pub async fn run(state: &AppState) -> anyhow::Result<Option<Duration>> {
    let pending: Vec<(String, String, i32, Uuid, bool)> = sqlx::query_as("SELECT r.kind,r.list,r.top,r.profile_id,a.admin AND a.adult FROM auto_request_rules r JOIN profiles p ON p.id=r.profile_id JOIN accounts a ON a.id=p.account_id WHERE r.enabled ORDER BY r.kind,r.list")
        .fetch_all(&state.db)
        .await?;
    if pending.is_empty() {
        return Ok(None);
    }
    for (kind, list, top, profile, authorized) in pending {
        let outcome = if authorized {
            apply(state, &kind, &list, top, profile).await
        } else {
            Err(ApiError(
                StatusCode::FORBIDDEN,
                "monitor_authorization_required",
            ))
        };
        let (requested, error) = match outcome {
            Ok(requested) => (requested, None),
            Err(ApiError(_, code)) => (0, Some(code)),
        };
        sqlx::query("UPDATE auto_request_rules SET last_run_at=now(),last_error=$3,requested=requested+$4 WHERE kind=$1 AND list=$2")
            .bind(&kind)
            .bind(&list)
            .bind(error)
            .bind(requested)
            .execute(&state.db)
            .await?;
    }
    Ok(Some(INTERVAL))
}

async fn known(state: &AppState, tmdb: &str) -> ApiResult<bool> {
    Ok(sqlx::query_scalar("SELECT EXISTS(SELECT 1 FROM auto_requested_titles WHERE entity='movie' AND tmdb_id=$1) OR EXISTS(SELECT 1 FROM requests WHERE provider='tmdb:movie' AND external_id=$1 AND resolution IS NULL AND upgrade_of IS NULL AND status NOT IN ('cancelled','rejected')) OR EXISTS(SELECT 1 FROM movie_works w JOIN libraries l ON l.id=w.library_id WHERE NOT l.protected AND w.external_ids->'tmdb:movie'->>'id'=$1 AND EXISTS(SELECT 1 FROM movie_items m WHERE m.movie_id=w.id))")
        .bind(tmdb)
        .fetch_one(&state.db)
        .await?)
}

async fn apply(
    state: &AppState,
    kind: &str,
    list: &str,
    top: i32,
    profile: Uuid,
) -> ApiResult<i32> {
    let chart = discover::titles::chart(state, kind, list).await?;
    let integration = discover::tmdb_integration(state).await?;
    let mut requested = 0;
    for item in chart.into_iter().take(usize::try_from(top).unwrap_or(0)) {
        if item.entity != "movie" || known(state, &item.id).await? {
            continue;
        }
        let reference = Reference {
            entity: "movie".into(),
            id: item.id.clone(),
            locale: "en-US".into(),
        };
        let source =
            transport::fetch(state, &integration, &reference, ContentScope::General).await?;
        let title = source.fields["title"]
            .as_str()
            .map(str::trim)
            .filter(|title| {
                !title.is_empty() && title.len() <= 300 && !title.chars().any(char::is_control)
            })
            .unwrap_or(&item.title)
            .to_owned();
        let request = creation::ResolvedRequest {
            title,
            kind: "movie".into(),
            protected: false,
            scope: RequestScope::Title,
            source: Some(source),
            episodes: Vec::new(),
            languages: Vec::new(),
            resolution: None,
            upgrade_of: None,
        };
        let mut tx = state.db.begin().await?;
        let created = creation::create_automatic(&mut tx, profile, &request).await?;
        sqlx::query("INSERT INTO auto_requested_titles(entity,tmdb_id,request_id) VALUES('movie',$1,$2) ON CONFLICT DO NOTHING")
            .bind(&item.id)
            .bind(created.id)
            .execute(&mut *tx)
            .await?;
        if created.status == "monitoring" {
            automate(&mut tx, created.id, profile).await?;
        }
        tx.commit().await?;
        requested += 1;
    }
    Ok(requested)
}

async fn automate(
    connection: &mut sqlx::PgConnection,
    request: Uuid,
    profile: Uuid,
) -> ApiResult<()> {
    let order = indexer::priority::ordered(connection).await?;
    if indexer::priority::current(&order, None).is_none() {
        return Ok(());
    }
    let now: DateTime<Utc> = sqlx::query_scalar("SELECT clock_timestamp()")
        .fetch_one(&mut *connection)
        .await?;
    monitor::store(
        connection,
        request,
        profile,
        monitor::Schedule {
            enabled: true,
            interval_seconds: 3600,
            next_search_at: now,
            automatic: true,
            language: None,
            format: ReleaseFormat::default(),
        },
    )
    .await
}
