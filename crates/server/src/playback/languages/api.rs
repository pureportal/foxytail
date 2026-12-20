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

#[derive(Deserialize, serde::Serialize, utoipa::ToSchema)]
#[schema(rename_all = "camelCase")]
#[serde(deny_unknown_fields)]
pub struct SubtitleChoice {
    pub track: Option<u32>,
    pub subtitle_file_id: Option<Uuid>,
}

#[derive(Deserialize, utoipa::ToSchema, serde::Serialize)]
#[schema(rename_all = "camelCase")]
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

#[utoipa::path(
    get,
    path = "/settings/playback-languages",
    operation_id = "get_playback_languages",
    tag = "settings",
    summary = "Get preferred playback languages",
    description = "Returns the caller's preferred audio and subtitle languages.",
    responses((status = 200, description = "OK", body = PlaybackLanguages)),
    extensions(("x-pureportal" = json!({"mcp": "catalog", "area": "playback", "synonyms": ["subtitles", "audio language"]})))
)]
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

#[utoipa::path(
    put,
    path = "/settings/playback-languages",
    operation_id = "update_playback_languages",
    tag = "settings",
    summary = "Change preferred playback languages",
    description = "Sets the caller's preferred audio and subtitle languages.",
    request_body = PlaybackLanguages,
    responses((status = 200, description = "OK", body = PlaybackLanguages)),
    extensions(("x-pureportal" = json!({"mcp": "catalog", "area": "playback", "synonyms": ["subtitles", "audio language"]})))
)]
pub async fn update(
    State(state): State<AppState>,
    headers: HeaderMap,
    Json(input): Json<PlaybackLanguages>,
) -> ApiResult<Json<PlaybackLanguages>> {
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
    inspect(State(state), headers).await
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

#[utoipa::path(
    get,
    path = "/movies/{id}/languages",
    operation_id = "get_movie_languages",
    tag = "playback",
    summary = "Get a movie's chosen languages",
    description = "Returns the audio and subtitle languages remembered for a movie.",
    params(("id" = Uuid, Path)),
    responses((status = 200, description = "OK", body = TitleLanguages)),
    extensions(("x-pureportal" = json!({"mcp": "catalog", "area": "playback"})))
)]
pub async fn movie(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(id): Path<Uuid>,
) -> ApiResult<Json<TitleLanguages>> {
    title_languages(&state, &headers, Title::Movie(id)).await
}

#[utoipa::path(
    delete,
    path = "/movies/{id}/languages",
    operation_id = "forget_movie_languages",
    tag = "playback",
    summary = "Forget a movie's chosen languages",
    description = "Goes back to the preferred playback languages for a movie.",
    params(("id" = Uuid, Path)),
    responses((status = 204, description = "No Content")),
    extensions(("x-pureportal" = json!({"mcp": "catalog", "area": "playback"})))
)]
pub async fn forget_movie(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(id): Path<Uuid>,
) -> ApiResult<StatusCode> {
    forget(&state, &headers, Title::Movie(id)).await
}

#[utoipa::path(
    get,
    path = "/series/{id}/languages",
    operation_id = "get_series_languages",
    tag = "playback",
    summary = "Get a series' chosen languages",
    description = "Returns the audio and subtitle languages remembered for a series.",
    params(("id" = Uuid, Path)),
    responses((status = 200, description = "OK", body = TitleLanguages)),
    extensions(("x-pureportal" = json!({"mcp": "catalog", "area": "playback"})))
)]
pub async fn series(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(id): Path<Uuid>,
) -> ApiResult<Json<TitleLanguages>> {
    title_languages(&state, &headers, Title::Series(id)).await
}

#[utoipa::path(
    delete,
    path = "/series/{id}/languages",
    operation_id = "forget_series_languages",
    tag = "playback",
    summary = "Forget a series' chosen languages",
    description = "Goes back to the preferred playback languages for a series.",
    params(("id" = Uuid, Path)),
    responses((status = 204, description = "No Content")),
    extensions(("x-pureportal" = json!({"mcp": "catalog", "area": "playback"})))
)]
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

#[utoipa::path(
    put,
    path = "/items/{id}/languages",
    operation_id = "choose_item_languages",
    tag = "playback",
    summary = "Choose languages for a title",
    description = "Remembers the audio and subtitle language the caller picked for a title and its series or movie.",
    params(("id" = Uuid, Path)),
    request_body = TrackChoice,
    responses((status = 200, description = "OK", body = TrackChoice)),
    extensions(("x-pureportal" = json!({"mcp": "catalog", "area": "playback", "synonyms": ["subtitles", "audio language", "dub"]})))
)]
pub async fn remember(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(id): Path<Uuid>,
    Json(input): Json<TrackChoice>,
) -> ApiResult<Json<TrackChoice>> {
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
        return Ok(Json(input));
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
    Ok(Json(input))
}
