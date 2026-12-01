use super::{
    LanguageCategory, LanguageDefaults, PlaybackLanguages, SubtitleMode, Title, TitleLanguages,
    defaults,
};
use crate::{
    AppState, auth, catalog,
    error::{ApiError, ApiResult},
    playback::tracks,
};
use axum::{
    Json,
    extract::{Path, State},
    http::{HeaderMap, StatusCode},
};
use serde::Deserialize;
use serde_json::Value;
use uuid::Uuid;

#[derive(Deserialize, utoipa::ToSchema)]
#[serde(deny_unknown_fields)]
pub struct SubtitleChoice {
    pub track: Option<u32>,
    pub subtitle_file_id: Option<Uuid>,
}

#[derive(Deserialize, utoipa::ToSchema)]
#[serde(deny_unknown_fields)]
pub struct TrackChoice {
    pub file_id: Uuid,
    pub audio_track: Option<u32>,
    pub subtitles: Option<SubtitleChoice>,
}

enum Remembered {
    Audio(String),
    Subtitles(SubtitleMode, Option<String>),
}

fn invalid_track() -> ApiError {
    ApiError(StatusCode::BAD_REQUEST, "invalid_track")
}

#[utoipa::path(get, path = "/api/v1/profile/playback-languages", operation_id = "profile_playback_languages", tag = "playback", responses((status = 200, body = PlaybackLanguages), (status = "default", body = crate::api::models::Error)), security(("bearer" = []), ("cookie" = [])))]
pub async fn inspect(
    State(state): State<AppState>,
    headers: HeaderMap,
) -> ApiResult<Json<PlaybackLanguages>> {
    let identity = auth::authenticate(&state, &headers).await?;
    let profile = identity.profile_id;
    Ok(Json(PlaybackLanguages {
        movies: defaults(&state, profile, LanguageCategory::Movies).await?,
        series: defaults(&state, profile, LanguageCategory::Series).await?,
        anime: defaults(&state, profile, LanguageCategory::Anime).await?,
    }))
}

#[utoipa::path(put, path = "/api/v1/profile/playback-languages", operation_id = "profile_playback_languages_update", tag = "playback", request_body = PlaybackLanguages, responses((status = 204), (status = "default", body = crate::api::models::Error)), security(("bearer" = []), ("cookie" = [], "csrf" = [])))]
pub async fn update(
    State(state): State<AppState>,
    headers: HeaderMap,
    Json(input): Json<PlaybackLanguages>,
) -> ApiResult<StatusCode> {
    let identity = auth::authenticate(&state, &headers).await?;
    let entries: [(LanguageCategory, &LanguageDefaults); 3] = [
        (LanguageCategory::Movies, &input.movies),
        (LanguageCategory::Series, &input.series),
        (LanguageCategory::Anime, &input.anime),
    ];
    for (_, languages) in &entries {
        languages.validate()?;
    }
    let mut transaction = state.db.begin().await?;
    for (category, languages) in entries {
        sqlx::query("INSERT INTO profile_playback_languages(profile_id,category,audio_languages,subtitle_mode,subtitle_languages,hearing_impaired) VALUES($1,$2,$3,$4,$5,$6) ON CONFLICT(profile_id,category) DO UPDATE SET audio_languages=excluded.audio_languages,subtitle_mode=excluded.subtitle_mode,subtitle_languages=excluded.subtitle_languages,hearing_impaired=excluded.hearing_impaired,updated_at=now()")
            .bind(identity.profile_id)
            .bind(category)
            .bind(&languages.audio_languages)
            .bind(languages.subtitle_mode)
            .bind(&languages.subtitle_languages)
            .bind(languages.hearing_impaired)
            .execute(&mut *transaction)
            .await?;
    }
    transaction.commit().await?;
    Ok(StatusCode::NO_CONTENT)
}

async fn title_languages(
    state: &AppState,
    headers: &HeaderMap,
    title: Title,
) -> ApiResult<Json<TitleLanguages>> {
    let identity = auth::authenticate(state, headers).await?;
    Ok(Json(title.languages(state, identity.profile_id).await?))
}

async fn forget(state: &AppState, headers: &HeaderMap, title: Title) -> ApiResult<StatusCode> {
    let identity = auth::authenticate(state, headers).await?;
    let sql = format!(
        "DELETE FROM profile_title_languages WHERE profile_id=$1 AND {}=$2",
        title.column()
    );
    sqlx::query(sqlx::AssertSqlSafe(sql.as_str()))
        .bind(identity.profile_id)
        .bind(title.id())
        .execute(&state.db)
        .await?;
    Ok(StatusCode::NO_CONTENT)
}

#[utoipa::path(get, path = "/api/v1/movies/{id}/languages", operation_id = "movie_languages", tag = "playback", params(("id" = Uuid, Path)), responses((status = 200, body = TitleLanguages), (status = "default", body = crate::api::models::Error)), security(("bearer" = []), ("cookie" = [])))]
pub async fn movie(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(id): Path<Uuid>,
) -> ApiResult<Json<TitleLanguages>> {
    title_languages(&state, &headers, Title::Movie(id)).await
}

#[utoipa::path(delete, path = "/api/v1/movies/{id}/languages", operation_id = "movie_languages_forget", tag = "playback", params(("id" = Uuid, Path)), responses((status = 204), (status = "default", body = crate::api::models::Error)), security(("bearer" = []), ("cookie" = [], "csrf" = [])))]
pub async fn forget_movie(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(id): Path<Uuid>,
) -> ApiResult<StatusCode> {
    forget(&state, &headers, Title::Movie(id)).await
}

#[utoipa::path(get, path = "/api/v1/television/series/{id}/languages", operation_id = "series_languages", tag = "playback", params(("id" = Uuid, Path)), responses((status = 200, body = TitleLanguages), (status = "default", body = crate::api::models::Error)), security(("bearer" = []), ("cookie" = [])))]
pub async fn series(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(id): Path<Uuid>,
) -> ApiResult<Json<TitleLanguages>> {
    title_languages(&state, &headers, Title::Series(id)).await
}

#[utoipa::path(delete, path = "/api/v1/television/series/{id}/languages", operation_id = "series_languages_forget", tag = "playback", params(("id" = Uuid, Path)), responses((status = 204), (status = "default", body = crate::api::models::Error)), security(("bearer" = []), ("cookie" = [], "csrf" = [])))]
pub async fn forget_series(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(id): Path<Uuid>,
) -> ApiResult<StatusCode> {
    forget(&state, &headers, Title::Series(id)).await
}

async fn remembered(
    state: &AppState,
    probe: &Value,
    input: &TrackChoice,
) -> ApiResult<Option<Remembered>> {
    let tracks = tracks::inspect(probe);
    let track = |kind: &str, index: u32| {
        tracks
            .iter()
            .find(|track| track.kind == kind && track.index == index)
            .ok_or_else(invalid_track)
    };
    match (input.audio_track, &input.subtitles) {
        (Some(index), None) => Ok(track("audio", index)?
            .language
            .clone()
            .map(Remembered::Audio)),
        (None, Some(choice)) => {
            let (language, forced) = match (choice.track, choice.subtitle_file_id) {
                (None, None) => return Ok(Some(Remembered::Subtitles(SubtitleMode::Off, None))),
                (Some(index), None) => {
                    let track = track("subtitle", index)?;
                    (track.language.clone(), track.forced)
                }
                (None, Some(id)) => {
                    let sidecar = tracks::sidecars(state, &[input.file_id])
                        .await?
                        .remove(&input.file_id)
                        .unwrap_or_default()
                        .into_iter()
                        .find(|sidecar| sidecar.id == id)
                        .ok_or_else(invalid_track)?;
                    (sidecar.language, sidecar.forced)
                }
                (Some(_), Some(_)) => return Err(invalid_track()),
            };
            Ok(Some(if forced {
                Remembered::Subtitles(SubtitleMode::Forced, None)
            } else {
                Remembered::Subtitles(SubtitleMode::Always, language)
            }))
        }
        _ => Err(invalid_track()),
    }
}

#[utoipa::path(post, path = "/api/v1/items/{id}/languages", operation_id = "item_languages_remember", tag = "playback", params(("id" = Uuid, Path)), request_body = TrackChoice, responses((status = 204), (status = "default", body = crate::api::models::Error)), security(("bearer" = []), ("cookie" = [], "csrf" = [])))]
pub async fn remember(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(id): Path<Uuid>,
    Json(input): Json<TrackChoice>,
) -> ApiResult<StatusCode> {
    let identity = auth::authenticate(&state, &headers).await?;
    let item = catalog::authorize_item(&state, &identity, id).await?;
    let probe: Value = sqlx::query_scalar(
        "SELECT probe FROM media_files WHERE id=$1 AND item_id=$2 AND available",
    )
    .bind(input.file_id)
    .bind(id)
    .fetch_optional(&state.db)
    .await?
    .ok_or(ApiError(StatusCode::NOT_FOUND, "unavailable"))?;
    let choice = remembered(&state, &probe, &input).await?;
    let title = Title::of_item(&state, id).await?;
    let (Some(choice), Some(title), false) = (choice, title, item["protected"] == true) else {
        return Ok(StatusCode::NO_CONTENT);
    };
    let column = title.column();
    let (sql, language, mode) = match choice {
        Remembered::Audio(language) => (
            format!(
                "INSERT INTO profile_title_languages(profile_id,{column},audio_language) VALUES($1,$2,$3) ON CONFLICT(profile_id,{column}) WHERE {column} IS NOT NULL DO UPDATE SET audio_language=excluded.audio_language,updated_at=now()"
            ),
            Some(language),
            None,
        ),
        Remembered::Subtitles(mode, language) => (
            format!(
                "INSERT INTO profile_title_languages(profile_id,{column},subtitle_language,subtitle_mode) VALUES($1,$2,$3,$4) ON CONFLICT(profile_id,{column}) WHERE {column} IS NOT NULL DO UPDATE SET subtitle_language=excluded.subtitle_language,subtitle_mode=excluded.subtitle_mode,updated_at=now()"
            ),
            language,
            Some(mode),
        ),
    };
    let query = sqlx::query(sqlx::AssertSqlSafe(sql.as_str()))
        .bind(identity.profile_id)
        .bind(title.id())
        .bind(language);
    match mode {
        Some(mode) => query.bind(mode),
        None => query,
    }
    .execute(&state.db)
    .await?;
    Ok(StatusCode::NO_CONTENT)
}
