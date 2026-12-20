pub mod franchises;
mod titles;

use crate::{
    AppState, auth,
    error::{ApiError, ApiResult},
    jobs,
    metadata::{
        discover::{self, DiscoverItem},
        ratings::{self, TitleRating},
    },
};
use axum::{
    Json,
    extract::{Query, State},
    http::{HeaderMap, StatusCode},
};
use chrono::{DateTime, Utc};
use pureportal_api::cursor::Page;
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};
use std::time::Duration;
use titles::Progress;
use uuid::Uuid;

const INTERVAL: Duration = Duration::from_secs(6 * 3600);
const JOB_KEY: &str = "auto-requests";

#[derive(Clone, Copy, Debug, PartialEq, Eq, Deserialize, Serialize, utoipa::ToSchema)]
#[serde(rename_all = "snake_case")]
pub enum AutoRequestKind {
    Movie,
    AnimeMovie,
    Series,
    Anime,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Deserialize, Serialize, utoipa::ToSchema)]
#[serde(rename_all = "snake_case")]
pub enum AutoRequestList {
    Trending,
    Popular,
    New,
    Upcoming,
    TopRated,
}

impl AutoRequestKind {
    fn value(self) -> &'static str {
        match self {
            Self::Movie => "movie",
            Self::AnimeMovie => "anime_movie",
            Self::Series => "series",
            Self::Anime => "anime",
        }
    }
}

impl AutoRequestList {
    fn value(self) -> &'static str {
        match self {
            Self::Trending => "trending",
            Self::Popular => "popular",
            Self::New => "new",
            Self::Upcoming => "upcoming",
            Self::TopRated => "top_rated",
        }
    }
}

#[derive(Deserialize, Serialize, utoipa::ToSchema)]
#[schema(rename_all = "camelCase")]
pub struct AutoRequestRule {
    pub kind: AutoRequestKind,
    pub list: AutoRequestList,
    pub enabled: bool,
    pub top: u8,
    pub minimum_rating: Option<f32>,
    pub requested: u32,
    pub last_run_at: Option<DateTime<Utc>>,
    pub last_error: Option<String>,
}

#[derive(Deserialize, utoipa::ToSchema)]
#[schema(rename_all = "camelCase")]
#[serde(deny_unknown_fields)]
pub struct AutoRequestRuleInput {
    pub kind: AutoRequestKind,
    pub list: AutoRequestList,
    pub enabled: bool,
    pub top: u8,
    pub minimum_rating: Option<f32>,
}

const RULE: &str = "jsonb_build_object('kind',kind,'list',list,'enabled',enabled,'top',top,'minimum_rating',minimum_rating,'requested',requested,'last_run_at',last_run_at,'last_error',last_error)";
const AUTHORIZED: &str =
    "JOIN profiles p ON p.id=r.profile_id JOIN accounts a ON a.id=p.account_id";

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

#[utoipa::path(
    get,
    path = "/auto-request-rules",
    operation_id = "list_auto_request_rules",
    tag = "auto-requests",
    summary = "List automatic request rules",
    description = "Lists the rules that request titles from trending, popular, new, upcoming and top-rated lists automatically.",
    params(crate::api::Pagination),
    responses((status = 200, description = "OK", body = Page<AutoRequestRule>)),
    extensions(("x-pureportal" = json!({"mcp": "catalog", "area": "requests", "synonyms": ["auto requests", "automatic downloads"]})))
)]
pub async fn inspect(
    State(state): State<AppState>,
    headers: HeaderMap,
    Query(page): Query<crate::api::Pagination>,
) -> ApiResult<Json<Page<AutoRequestRule>>> {
    auth::authenticate(&state, &headers)
        .await?
        .require_admin()?;
    Ok(Json(page.apply(
        rules(&mut *state.db.acquire().await?).await?,
        |rule| (rule.kind, rule.list),
    )?))
}

#[utoipa::path(
    post,
    path = "/auto-request-rules",
    operation_id = "save_auto_request_rule",
    tag = "auto-requests",
    summary = "Change an automatic request rule",
    description = "Turns automatic requests from one list on or off and sets how many top titles and which minimum rating it takes. Administrators with approved settings access only.",
    request_body = AutoRequestRuleInput,
    responses((status = 200, description = "OK", body = AutoRequestRule)),
    extensions(("x-pureportal" = json!({"mcp": "catalog", "area": "requests"})))
)]
pub async fn update(
    State(state): State<AppState>,
    headers: HeaderMap,
    Json(input): Json<AutoRequestRuleInput>,
) -> ApiResult<Json<AutoRequestRule>> {
    let identity = auth::authenticate(&state, &headers).await?;
    identity.require_admin()?;
    if input.enabled && !identity.adult {
        return Err(ApiError(
            StatusCode::FORBIDDEN,
            "monitor_authorization_required",
        ));
    }
    if !(1..=20).contains(&input.top)
        || input
            .minimum_rating
            .is_some_and(|rating| !(rating > 0.0 && rating <= 10.0))
    {
        return Err(ApiError(StatusCode::BAD_REQUEST, "invalid_auto_request"));
    }
    let mut tx = state.db.begin().await?;
    sqlx::query("INSERT INTO auto_request_rules(kind,list,enabled,top,minimum_rating,profile_id) VALUES($1,$2,$3,$4,$5,$6) ON CONFLICT(kind,list) DO UPDATE SET enabled=excluded.enabled,top=excluded.top,minimum_rating=excluded.minimum_rating,profile_id=excluded.profile_id,last_error=NULL,updated_at=now()")
        .bind(input.kind.value())
        .bind(input.list.value())
        .bind(input.enabled)
        .bind(i32::from(input.top))
        .bind(input.minimum_rating)
        .bind(identity.profile_id)
        .execute(&mut *tx)
        .await?;
    if input.enabled {
        jobs::enqueue_in(&mut tx, "auto_requests", json!({}), JOB_KEY.into()).await?;
    }
    let saved = rules(&mut tx)
        .await?
        .into_iter()
        .find(|rule| rule.kind == input.kind && rule.list == input.list)
        .ok_or(ApiError(
            StatusCode::INTERNAL_SERVER_ERROR,
            "response_contract_failure",
        ))?;
    tx.commit().await?;
    Ok(Json(saved))
}

pub async fn run(state: &AppState) -> anyhow::Result<Option<Duration>> {
    let rules: Vec<(String, String, i32, Option<f32>, Uuid, bool)> = sqlx::query_as(sqlx::AssertSqlSafe(format!("SELECT r.kind,r.list,r.top,r.minimum_rating,r.profile_id,a.admin AND a.adult FROM auto_request_rules r {AUTHORIZED} WHERE r.enabled ORDER BY r.kind,r.list")))
        .fetch_all(&state.db)
        .await?;
    let franchises: Vec<(String, Uuid, bool)> = sqlx::query_as(sqlx::AssertSqlSafe(format!("SELECT r.franchise_id,r.profile_id,a.admin AND a.adult FROM auto_request_franchises r {AUTHORIZED} ORDER BY r.created_at,r.franchise_id")))
        .fetch_all(&state.db)
        .await?;
    if rules.is_empty() && franchises.is_empty() {
        return Ok(None);
    }
    for (kind, list, top, minimum_rating, profile, authorized) in rules {
        let progress = if authorized {
            apply(state, &kind, &list, top, minimum_rating, profile).await
        } else {
            Progress::failed("monitor_authorization_required")
        };
        sqlx::query("UPDATE auto_request_rules SET last_run_at=now(),last_error=$3,requested=requested+$4 WHERE kind=$1 AND list=$2")
            .bind(&kind)
            .bind(&list)
            .bind(progress.error)
            .bind(progress.requested)
            .execute(&state.db)
            .await?;
    }
    for (franchise, profile, authorized) in franchises {
        let progress = if authorized {
            franchises::apply(state, &franchise, profile).await
        } else {
            Progress::failed("monitor_authorization_required")
        };
        sqlx::query("UPDATE auto_request_franchises SET last_run_at=now(),last_error=$2,requested=requested+$3 WHERE franchise_id=$1")
            .bind(&franchise)
            .bind(progress.error)
            .bind(progress.requested)
            .execute(&state.db)
            .await?;
    }
    Ok(Some(INTERVAL))
}

fn minimum_met(mut ratings: Vec<TitleRating>, item: &DiscoverItem, minimum: f32) -> bool {
    ratings.retain(|rating| rating.source != "tmdb");
    if let Some(rating) = item.rating {
        ratings.push(TitleRating {
            source: "tmdb".into(),
            value: f64::from(rating),
            scale: 10,
            votes: Some(item.votes),
        });
    }
    let minimum = f64::from((minimum * 10.0).round()) / 10.0;
    ratings::median(&ratings).is_some_and(|score| score >= minimum)
}

async fn apply(
    state: &AppState,
    kind: &str,
    list: &str,
    top: i32,
    minimum_rating: Option<f32>,
    profile: Uuid,
) -> Progress {
    let chart = match discover::titles::chart(state, kind, list).await {
        Ok(chart) => chart,
        Err(ApiError(_, code)) => return Progress::failed(code),
    };
    let integration = match discover::tmdb_integration(state).await {
        Ok(integration) => integration,
        Err(ApiError(_, code)) => return Progress::failed(code),
    };
    let mut progress = Progress::default();
    for item in chart.iter().take(usize::try_from(top).unwrap_or(0)) {
        let result = async {
            if titles::known(state, &item.entity, &item.id).await? {
                return Ok(false);
            }
            if let Some(minimum) = minimum_rating {
                let ratings = ratings::provider_ratings(state, &item.entity, &item.id).await?;
                if !minimum_met(ratings, item, minimum) {
                    return Ok(false);
                }
            }
            titles::request(
                state,
                &integration,
                profile,
                (&item.entity, &item.id),
                &item.title,
            )
            .await
        }
        .await;
        if !progress.record(result) {
            break;
        }
    }
    progress
}

#[cfg(test)]
mod tests {
    use super::*;

    fn item(rating: Option<f32>) -> DiscoverItem {
        DiscoverItem {
            rating,
            votes: 100,
            ..DiscoverItem::new("603".into(), "movie", "movie", "The Matrix".into())
        }
    }

    fn rating(source: &str, value: f64, scale: u32) -> TitleRating {
        TitleRating {
            source: source.into(),
            value,
            scale,
            votes: None,
        }
    }

    #[test]
    fn minimum_rating_uses_the_median_of_every_source() {
        let sources = vec![
            rating("imdb", 6.0, 10),
            rating("rotten_tomatoes", 90.0, 100),
            rating("tmdb", 1.0, 10),
        ];
        assert!(minimum_met(sources.clone(), &item(Some(7.0)), 7.0));
        assert!(!minimum_met(sources, &item(Some(7.0)), 7.5));
        assert!(minimum_met(Vec::new(), &item(Some(6.5)), 6.5));
        assert!(!minimum_met(Vec::new(), &item(None), 5.0));
    }
}
