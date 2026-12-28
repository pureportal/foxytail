use super::detection;
use crate::{
    AppState, auth,
    error::{ApiError, ApiResult},
};
use axum::{
    Json,
    extract::{Path, State},
    http::{HeaderMap, StatusCode},
};
use serde::{Deserialize, Serialize};
use utoipa::ToSchema;
use uuid::Uuid;

const CLOCK_ROUNDING: f64 = 1.;

#[derive(Clone, Copy, Deserialize, Serialize, ToSchema)]
#[serde(deny_unknown_fields)]
pub struct SegmentTimes {
    start: f64,
    end: f64,
}

#[derive(Deserialize, Serialize, ToSchema)]
#[serde(deny_unknown_fields)]
pub struct SegmentCorrection {
    intro: Option<SegmentTimes>,
    credits: Option<SegmentTimes>,
}

impl SegmentTimes {
    fn within(&self, duration: Option<f64>) -> bool {
        self.start >= 0.
            && self.end > self.start
            && self.end <= duration.map_or(f64::MAX, |duration| duration + CLOCK_ROUNDING)
    }
}

struct CorrectedFile {
    fingerprint: String,
    duration: Option<String>,
}

async fn corrected_file(
    state: &AppState,
    headers: &HeaderMap,
    id: Uuid,
) -> ApiResult<CorrectedFile> {
    let identity = auth::authenticate(state, headers).await?;
    identity.require_admin()?;
    let (item, fingerprint, duration): (Uuid, String, Option<String>) = sqlx::query_as(
        "SELECT item_id,fingerprint,probe->'format'->>'duration' FROM media_files WHERE id=$1",
    )
    .bind(id)
    .fetch_optional(&state.db)
    .await?
    .ok_or(ApiError(StatusCode::NOT_FOUND, "unavailable"))?;
    crate::catalog::authorize_item(state, &identity, item).await?;
    Ok(CorrectedFile {
        fingerprint,
        duration,
    })
}

#[utoipa::path(
    put,
    path = "/media-files/{id}/segments",
    operation_id = "correct_segments",
    tag = "playback",
    summary = "Correct intro and credits times",
    description = "Sets where the intro and the credits of a file start and end, in seconds. A missing part means the file has none. Administrators only.",
    params(("id" = Uuid, Path)),
    request_body = SegmentCorrection,
    responses((status = 200, description = "OK", body = SegmentCorrection)),
    extensions(("x-pureportal" = json!({"mcp": "catalog", "area": "playback", "synonyms": ["skip intro", "opening", "ending", "end credits"]})))
)]
pub async fn save(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(id): Path<Uuid>,
    Json(input): Json<SegmentCorrection>,
) -> ApiResult<Json<SegmentCorrection>> {
    let CorrectedFile {
        fingerprint,
        duration,
    } = corrected_file(&state, &headers, id).await?;
    let duration = duration.and_then(|duration| duration.parse().ok());
    if [input.intro, input.credits]
        .iter()
        .flatten()
        .any(|times| !times.within(duration))
    {
        return Err(ApiError(StatusCode::BAD_REQUEST, "invalid_segment_times"));
    }
    let intro = input.intro.map(|times| (times.start, times.end)).unzip();
    let credits = input.credits.map(|times| (times.start, times.end)).unzip();
    sqlx::query("INSERT INTO media_segments(file_id,fingerprint,intro_start,intro_end,credits_start,credits_end,corrected) VALUES($1,$2,$3,$4,$5,$6,true) ON CONFLICT(file_id) DO UPDATE SET fingerprint=$2,intro_start=$3,intro_end=$4,credits_start=$5,credits_end=$6,corrected=true,retry_at=NULL")
        .bind(id)
        .bind(fingerprint)
        .bind(intro.0)
        .bind(intro.1)
        .bind(credits.0)
        .bind(credits.1)
        .execute(&state.db)
        .await?;
    Ok(Json(input))
}

#[utoipa::path(
    delete,
    path = "/media-files/{id}/segments",
    operation_id = "detect_segments",
    tag = "playback",
    summary = "Find intro and credits times automatically",
    description = "Discards corrected intro and credits times of a file and looks for them automatically again. Administrators only.",
    params(("id" = Uuid, Path)),
    responses((status = 204, description = "No content")),
    extensions(("x-pureportal" = json!({"mcp": "catalog", "area": "playback", "synonyms": ["skip intro", "reset", "detect"]})))
)]
pub async fn discard(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(id): Path<Uuid>,
) -> ApiResult<StatusCode> {
    corrected_file(&state, &headers, id).await?;
    sqlx::query("DELETE FROM media_segments WHERE file_id=$1 AND corrected")
        .bind(id)
        .execute(&state.db)
        .await?;
    detection::schedule(&state).await?;
    Ok(StatusCode::NO_CONTENT)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn times_stay_inside_the_file() {
        let times = |start, end| SegmentTimes { start, end };
        assert!(times(0., 90.).within(Some(1400.)));
        assert!(times(1300., 1401.).within(Some(1400.2)));
        assert!(times(1300., 1500.).within(None));
        assert!(!times(90., 90.).within(None));
        assert!(!times(-1., 90.).within(None));
        assert!(!times(1300., 1500.).within(Some(1400.)));
        assert!(!times(f64::NAN, 90.).within(None));
    }
}
