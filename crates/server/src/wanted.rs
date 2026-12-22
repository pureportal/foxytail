pub mod models;

use crate::{
    AppState, auth,
    catalog::sections::{self, Section},
    error::{ApiError, ApiResult},
    integrations::indexer::{automatic, models::ReleasePolicy, upgrade},
    jobs,
};
use axum::{
    Json,
    extract::State,
    http::{HeaderMap, StatusCode},
};
use models::{VideoCategory, WantedSettings};
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};
use uuid::Uuid;

#[derive(Serialize, Deserialize, utoipa::ToSchema)]
#[schema(rename_all = "camelCase")]
pub struct Wanted {
    pub settings: WantedSettings,
    pub revision: i64,
}

#[derive(Deserialize, utoipa::ToSchema)]
#[schema(rename_all = "camelCase")]
#[serde(deny_unknown_fields)]
pub struct WantedInput {
    pub settings: WantedSettings,
    pub revision: i64,
}

fn category(section: Section) -> Option<VideoCategory> {
    match section {
        Section::MoviesTv => Some(VideoCategory::Movies),
        Section::SeriesTv => Some(VideoCategory::Series),
        Section::MoviesAnime | Section::SeriesAnime => Some(VideoCategory::Anime),
        Section::MoviesAdult | Section::SeriesAdult => Some(VideoCategory::Adult),
        Section::MoviesHentai | Section::SeriesHentai => Some(VideoCategory::Hentai),
        Section::BooksBooks
        | Section::BooksChildren
        | Section::BooksComics
        | Section::BooksManga
        | Section::Music => None,
    }
}

fn policy(
    settings: &WantedSettings,
    category: Option<VideoCategory>,
    version: Option<u16>,
    language: Option<&str>,
) -> ReleasePolicy {
    let mut policy = ReleasePolicy {
        language: language.map(str::to_owned),
        preferences: settings.preferences.clone(),
        ..Default::default()
    };
    if let Some(category) = category {
        match version {
            Some(resolution) => {
                policy.resolution = Some(resolution);
                policy.fallback_resolution = Some(resolution);
            }
            None => {
                let choice = settings.versions.choice(category);
                policy.resolution = Some(choice.wanted);
                policy.fallback_resolution = Some(choice.fallback);
                policy.fallback_after_hours = choice.fallback_after_hours;
            }
        }
    }
    policy
}

pub(crate) async fn load(connection: &mut sqlx::PgConnection) -> ApiResult<(WantedSettings, i64)> {
    let (versions, preferences, upgrades, revision): (Value, Value, bool, i64) =
        sqlx::query_as("SELECT versions,preferences,upgrades,revision FROM wanted_settings")
            .fetch_one(connection)
            .await?;
    let invalid = |_| ApiError(StatusCode::INTERNAL_SERVER_ERROR, "invalid_wanted_settings");
    Ok((
        WantedSettings {
            versions: serde_json::from_value(versions).map_err(invalid)?,
            preferences: serde_json::from_value(preferences).map_err(invalid)?,
            upgrades,
        },
        revision,
    ))
}

async fn effective(
    connection: &mut sqlx::PgConnection,
    settings: &WantedSettings,
    request: Uuid,
    language: Option<&str>,
) -> ApiResult<ReleasePolicy> {
    let (version, upgrade): (Option<i16>, bool) =
        sqlx::query_as("SELECT resolution,upgrade FROM requests WHERE id=$1")
            .bind(request)
            .fetch_one(&mut *connection)
            .await?;
    let section = sections::of_request(connection, request).await?;
    let mut policy = policy(
        settings,
        section.and_then(category),
        version.map(|value| value as u16),
        language,
    );
    if upgrade {
        policy.upgrade = Some(upgrade::baseline(connection, request, &policy).await?);
    }
    Ok(policy)
}

pub(crate) async fn policy_for_request(
    connection: &mut sqlx::PgConnection,
    request: Uuid,
    language: Option<&str>,
) -> ApiResult<ReleasePolicy> {
    let (settings, _) = load(connection).await?;
    effective(connection, &settings, request, language).await
}

async fn refresh_monitors(
    connection: &mut sqlx::PgConnection,
    settings: &WantedSettings,
) -> ApiResult<()> {
    let monitors: Vec<(Uuid, Option<String>, String, Value)> = sqlx::query_as("SELECT m.request_id,m.language_override,r.status,m.policy FROM request_search_monitors m JOIN requests r ON r.id=m.request_id WHERE m.enabled AND (NOT r.upgrade OR EXISTS(SELECT 1 FROM request_upgrade_files s WHERE s.request_id=r.id)) FOR UPDATE OF m")
        .fetch_all(&mut *connection)
        .await?;
    for (request, language, status, current) in monitors {
        let mut policy = effective(connection, settings, request, language.as_deref()).await?;
        policy.format = serde_json::from_value(current["format"].clone()).unwrap_or_default();
        let policy = json!(policy);
        if policy == current {
            continue;
        }
        sqlx::query("UPDATE request_search_monitors SET policy=$2,generation=$3,next_search_at=clock_timestamp(),miss_streak=0,indexer_id=NULL,season_cursor=NULL,active_search_id=NULL,last_error=NULL,updated_at=now() WHERE request_id=$1")
            .bind(request)
            .bind(policy)
            .bind(Uuid::new_v4())
            .execute(&mut *connection)
            .await?;
        let cancelled =
            automatic::cancel_pending(connection, request, "automatic_acquisition_reconfigured")
                .await?;
        if status == "selected" && cancelled {
            crate::requests::record_change(
                connection,
                request,
                "monitoring",
                Some("automatic_acquisition_reconfigured"),
            )
            .await?;
        }
        if matches!(status.as_str(), "monitoring" | "selected") {
            let job = jobs::enqueue_in(
                connection,
                "release_search",
                json!({"request_id":request}),
                format!("release_search:{request}"),
            )
            .await?;
            sqlx::query(
                "UPDATE jobs SET available_at=clock_timestamp() WHERE id=$1 AND state='queued'",
            )
            .bind(job)
            .execute(&mut *connection)
            .await?;
        }
    }
    Ok(())
}

#[utoipa::path(
    get,
    path = "/settings/wanted",
    operation_id = "get_wanted_settings",
    tag = "settings",
    summary = "Get the wanted list settings",
    description = "Returns which kinds of media the server looks for on its own, such as upgrades and missing episodes, and in which quality.",
    responses((status = 200, description = "OK", body = Wanted)),
    extensions(("x-pureportal" = json!({"mcp": "tool", "area": "requests", "synonyms": ["wanted list", "monitor", "upgrades", "missing episodes"]})))
)]
pub async fn inspect(State(state): State<AppState>, headers: HeaderMap) -> ApiResult<Json<Wanted>> {
    auth::authenticate(&state, &headers)
        .await?
        .require_admin()?;
    let (settings, revision) = load(&mut *state.db.acquire().await?).await?;
    Ok(Json(Wanted { settings, revision }))
}

#[utoipa::path(
    put,
    path = "/settings/wanted",
    operation_id = "update_wanted_settings",
    tag = "settings",
    summary = "Change the wanted list settings",
    description = "Sets which kinds of media the server looks for on its own and in which quality. Send the `revision` from `get_wanted_settings`; a changed setting answers with a conflict. Administrators with approved settings access only.",
    request_body = WantedInput,
    responses((status = 200, description = "OK", body = Wanted)),
    extensions(("x-pureportal" = json!({"mcp": "excluded", "area": "requests", "reason": "Server settings take the administrator's PIN or password"})))
)]
pub async fn update(
    State(state): State<AppState>,
    headers: HeaderMap,
    entitlements: pureportal_billing::Entitlements,
    Json(input): Json<WantedInput>,
) -> ApiResult<Json<Wanted>> {
    let identity = auth::authenticate(&state, &headers).await?;
    identity.require_settings()?;
    if input.settings.validate().is_err() {
        return Err(ApiError(StatusCode::BAD_REQUEST, "invalid_wanted_settings"));
    }
    if input.settings.upgrades && !identity.adult {
        return Err(ApiError(
            StatusCode::FORBIDDEN,
            "monitor_authorization_required",
        ));
    }
    let mut tx = state.db.begin().await?;
    let (revision, upgrades): (i64, bool) =
        sqlx::query_as("SELECT revision,upgrades FROM wanted_settings FOR UPDATE")
            .fetch_one(&mut *tx)
            .await?;
    if revision != input.revision {
        return Err(ApiError(StatusCode::CONFLICT, "wanted_settings_changed"));
    }
    if input.settings.upgrades && !upgrades {
        entitlements.require(crate::billing::QUALITY_UPGRADES)?;
    }
    let revision: i64 = sqlx::query_scalar("UPDATE wanted_settings SET versions=$1,preferences=$2,upgrades=$3,upgrades_profile_id=CASE WHEN $3 THEN $4 END,revision=revision+1,updated_at=now() RETURNING revision")
        .bind(json!(input.settings.versions))
        .bind(json!(input.settings.preferences))
        .bind(input.settings.upgrades)
        .bind(identity.profile_id)
        .fetch_one(&mut *tx)
        .await?;
    if input.settings.upgrades {
        jobs::enqueue_in(
            &mut tx,
            "quality_upgrades",
            json!({}),
            upgrade::JOB_KEY.into(),
        )
        .await?;
    }
    refresh_monitors(&mut tx, &input.settings).await?;
    sqlx::query("INSERT INTO audit_events(account_id,action) VALUES($1,'wanted_settings_changed')")
        .bind(identity.account_id)
        .execute(&mut *tx)
        .await?;
    tx.commit().await?;
    Ok(Json(Wanted {
        settings: input.settings,
        revision,
    }))
}

#[cfg(test)]
mod tests {
    use super::*;
    use models::VersionChoice;

    #[test]
    fn categories_take_their_versions_and_extra_versions_stay_strict() {
        let mut settings = WantedSettings::default();
        settings.versions.anime = Some(VersionChoice {
            wanted: 720,
            fallback: 480,
            fallback_after_hours: 0,
        });
        let movie = policy(&settings, category(Section::MoviesTv), None, Some("de"));
        assert_eq!(
            (
                movie.resolution,
                movie.fallback_resolution,
                movie.fallback_after_hours
            ),
            (Some(1080), Some(720), 24)
        );
        assert_eq!(movie.language.as_deref(), Some("de"));
        let anime = policy(&settings, category(Section::SeriesAnime), None, None);
        assert_eq!(
            (anime.resolution, anime.fallback_resolution),
            (Some(720), Some(480))
        );
        let extra = policy(&settings, category(Section::MoviesTv), Some(2160), None);
        assert_eq!(
            (
                extra.resolution,
                extra.fallback_resolution,
                extra.fallback_after_hours
            ),
            (Some(2160), Some(2160), 0)
        );
        let music = policy(&settings, category(Section::Music), None, None);
        assert_eq!(music.resolution, None);
        assert_eq!(music.preferences, settings.preferences);
    }
}
