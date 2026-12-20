use super::{catalog, models::*};
use crate::{
    AppState, auth,
    error::{ApiError, ApiResult},
    playback::{
        self,
        planner::{Capabilities, Decision},
    },
};
use axum::{
    Json,
    extract::{Path, State},
    http::{HeaderMap, StatusCode},
};
use futures_util::TryStreamExt;
use serde::{Deserialize, Serialize};
use uuid::Uuid;

#[derive(Deserialize, utoipa::ToSchema)]
#[schema(rename_all = "camelCase")]
#[serde(deny_unknown_fields)]
pub struct MoviePlaybackInput {
    pub edition_id: Option<Uuid>,
    pub file_id: Option<Uuid>,
    #[schema(max_length = 128)]
    pub expected_fingerprint: Option<String>,
    pub resolution: Option<i16>,
    pub capabilities: Capabilities,
    #[serde(default = "resume_default")]
    pub resume: bool,
    pub start_position: Option<f64>,
}
fn resume_default() -> bool {
    true
}
#[derive(Serialize, Deserialize, utoipa::ToSchema)]
#[schema(rename_all = "camelCase")]
pub struct MoviePlayback {
    pub version: MovieVersion,
    pub position: f64,
    pub plan: Decision,
}

#[utoipa::path(
    post,
    path = "/movies/{id}/play",
    operation_id = "resolve_movie_playback",
    tag = "movies",
    summary = "Pick a movie file to play",
    description = "Chooses the file and edition of a movie to play on the caller's device.",
    params(("id"=Uuid,Path)),
    request_body=MoviePlaybackInput,
    responses((status = 200, description = "OK", body = MoviePlayback)),
    extensions(("x-pureportal" = json!({"mcp": "excluded", "area": "playback", "reason": "Returns streams for the caller's player"})))
)]
pub async fn resolve(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(id): Path<Uuid>,
    Json(input): Json<MoviePlaybackInput>,
) -> ApiResult<Json<MoviePlayback>> {
    let identity = auth::authenticate(&state, &headers).await?;
    playback::validate_capabilities(&input.capabilities)?;
    playback::validate_fingerprint(input.file_id, input.expected_fingerprint.as_deref())?;
    crate::catalog::filters::validate_resolution(input.resolution)?;
    if input.resolution.is_some() && input.file_id.is_some() {
        return Err(ApiError(StatusCode::BAD_REQUEST, "invalid_resolution"));
    }
    if input
        .start_position
        .is_some_and(|position| !position.is_finite() || position < 0.)
        || input.start_position.is_some() && input.file_id.is_none()
    {
        return Err(ApiError(StatusCode::BAD_REQUEST, "invalid_movie_position"));
    }
    catalog::authorize(&state, &identity, id).await?;
    let edition = if input.edition_id.is_some() || input.file_id.is_some() {
        input.edition_id
    } else {
        catalog::selected_edition(&state, &identity, id).await?
    };
    if input.file_id.is_none() && edition.is_none() {
        return Err(ApiError(StatusCode::NOT_FOUND, "unavailable"));
    }
    let sql = format!(
        "SELECT {} FROM {} WHERE {} AND {} AND m.movie_id=$4 AND ($5::uuid IS NULL OR m.edition_id=$5) AND ($6::uuid IS NULL OR f.id=$6) AND ($6::uuid IS NOT NULL OR m.extra_type IS NULL) AND ($7::smallint IS NULL OR f.video_resolution=$7) AND f.available AND l.available ORDER BY f.size DESC,f.id",
        catalog::file_columns(),
        catalog::FILE_JOINS,
        crate::catalog::ACCESS,
        crate::catalog::AGE_ALLOWED
    );
    let mut rows = sqlx::query_as::<_, catalog::FileRow>(sqlx::AssertSqlSafe(sql))
        .bind(identity.age_limit)
        .bind(identity.profile_id)
        .bind(identity.unlocked)
        .bind(id)
        .bind(edition)
        .bind(input.file_id)
        .bind(input.resolution)
        .fetch(&state.db);
    let mut chosen = None;
    while let Some(row) = rows.try_next().await? {
        if input
            .expected_fingerprint
            .as_ref()
            .is_some_and(|fingerprint| *fingerprint != row.fingerprint)
        {
            return Err(ApiError(StatusCode::CONFLICT, "source_changed"));
        }
        let plan = match playback::planner::decide(
            &row.probe,
            &input.capabilities,
            playback::Selection::default(),
        ) {
            Ok(plan) => plan,
            Err(error) if input.file_id.is_some() => return Err(error),
            Err(_) => {
                tracing::warn!(file_id=%row.file_id,error_code="invalid_movie_version","Movie version excluded from playback selection");
                continue;
            }
        };
        let keeps_video = !playback::planner::converts_video(&plan);
        if chosen.is_none() || keeps_video {
            chosen = Some((row, plan));
        }
        if keeps_video {
            break;
        }
    }
    drop(rows);
    let (row, plan) = chosen.ok_or(ApiError(StatusCode::NOT_FOUND, "unavailable"))?;
    let position = if let Some(position) = input.start_position {
        if position >= plan.duration {
            return Err(ApiError(StatusCode::BAD_REQUEST, "invalid_movie_position"));
        }
        position
    } else if !input.resume {
        0.
    } else if let Some(edition) = row.edition_id {
        let previous:Option<(f64,f64,bool)>=sqlx::query_as("SELECT p.position,p.duration,p.watched FROM movie_items m JOIN progress p ON p.item_id=m.item_id AND p.profile_id=$1 WHERE m.edition_id=$2 ORDER BY p.updated_at DESC,p.item_id LIMIT 1").bind(identity.profile_id).bind(edition).fetch_optional(&state.db).await?;
        match previous {
            Some((_, _, true)) | None => 0.,
            Some((position, duration, false)) => {
                if position > 0.
                    && (duration - plan.duration).abs() > (plan.duration * 0.01).max(1.)
                {
                    return Err(ApiError(StatusCode::CONFLICT, "movie_timeline_mismatch"));
                }
                position.clamp(0., plan.duration)
            }
        }
    } else if row.item["watched"] == true {
        0.
    } else {
        row.item["position"]
            .as_f64()
            .unwrap_or(0.)
            .clamp(0., plan.duration)
    };
    Ok(Json(MoviePlayback {
        version: catalog::version(row)?,
        position,
        plan,
    }))
}
