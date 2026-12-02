use super::{
    JOB_KEY,
    titles::{self, Progress},
};
use crate::{
    AppState, auth,
    error::{ApiError, ApiResult},
    franchises::{models::FranchiseAutoRequest, resolve},
    jobs,
    metadata::discover,
};
use axum::{
    Json,
    extract::{Path, State},
    http::{HeaderMap, StatusCode},
};
use chrono::{DateTime, Utc};
use serde::Deserialize;
use serde_json::json;
use uuid::Uuid;

#[derive(Deserialize, utoipa::ToSchema)]
#[serde(deny_unknown_fields)]
pub struct FranchiseAutoRequestInput {
    pub enabled: bool,
}

pub(crate) async fn status(
    connection: &mut sqlx::PgConnection,
    franchise: &str,
) -> ApiResult<FranchiseAutoRequest> {
    let saved: Option<(i32, Option<DateTime<Utc>>, Option<String>)> = sqlx::query_as(
        "SELECT requested,last_run_at,last_error FROM auto_request_franchises WHERE franchise_id=$1",
    )
    .bind(franchise)
    .fetch_optional(connection)
    .await?;
    Ok(match saved {
        Some((requested, last_run_at, last_error)) => FranchiseAutoRequest {
            enabled: true,
            requested: u32::try_from(requested).unwrap_or(0),
            last_run_at,
            last_error,
        },
        None => FranchiseAutoRequest {
            enabled: false,
            requested: 0,
            last_run_at: None,
            last_error: None,
        },
    })
}

#[utoipa::path(put, path = "/api/v1/franchises/{id}/auto-request", operation_id = "franchises_auto_request", tag = "franchises", params(("id" = String, Path)), request_body = FranchiseAutoRequestInput, responses((status = 200, body = FranchiseAutoRequest), (status = "default", body = crate::api::models::Error)), security(("bearer" = []), ("cookie" = [], "csrf" = [])))]
pub async fn update(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(id): Path<String>,
    Json(input): Json<FranchiseAutoRequestInput>,
) -> ApiResult<Json<FranchiseAutoRequest>> {
    let identity = auth::authenticate(&state, &headers).await?;
    identity.require_admin()?;
    if input.enabled && !identity.adult {
        return Err(ApiError(
            StatusCode::FORBIDDEN,
            "monitor_authorization_required",
        ));
    }
    if resolve::dated_parts(&state, &id).await?.is_none() {
        return Err(ApiError(StatusCode::NOT_FOUND, "unavailable"));
    }
    let mut tx = state.db.begin().await?;
    if input.enabled {
        sqlx::query("INSERT INTO auto_request_franchises(franchise_id,profile_id) VALUES($1,$2) ON CONFLICT(franchise_id) DO UPDATE SET profile_id=excluded.profile_id,last_error=NULL")
            .bind(&id)
            .bind(identity.profile_id)
            .execute(&mut *tx)
            .await?;
        jobs::enqueue_in(&mut tx, "auto_requests", json!({}), JOB_KEY.into()).await?;
    } else {
        sqlx::query("DELETE FROM auto_request_franchises WHERE franchise_id=$1")
            .bind(&id)
            .execute(&mut *tx)
            .await?;
    }
    let saved = status(&mut tx, &id).await?;
    tx.commit().await?;
    Ok(Json(saved))
}

pub(super) async fn apply(state: &AppState, franchise: &str, profile: Uuid) -> Progress {
    let parts = match resolve::dated_parts(state, franchise).await {
        Ok(Some(parts)) => parts,
        Ok(None) => return Progress::failed("unavailable"),
        Err(ApiError(_, code)) => return Progress::failed(code),
    };
    let integration = match discover::tmdb_integration(state).await {
        Ok(integration) => integration,
        Err(ApiError(_, code)) => return Progress::failed(code),
    };
    let mut progress = Progress::default();
    for (key, title) in &parts {
        let Some((entity, id)) = key.split_once(':') else {
            continue;
        };
        let result = async {
            if titles::known(state, entity, id).await? {
                return Ok(false);
            }
            titles::request(state, &integration, profile, (entity, id), title).await
        }
        .await;
        if !progress.record(result) {
            break;
        }
    }
    progress
}
