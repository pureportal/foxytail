use crate::{
    error::{ApiError, ApiResult},
    integrations::indexer::{
        SelectRelease, judge, models::IndexedRelease, release_name::ReleaseTraits,
    },
};
use axum::http::StatusCode;
use uuid::Uuid;

pub(crate) async fn target(
    connection: &mut sqlx::PgConnection,
    library: Uuid,
    kind: &str,
    protected: bool,
    profile: Uuid,
) -> ApiResult<()> {
    let (holds_kind, managed, permitted, available): (bool, bool, bool, bool) = sqlx::query_as(
        "SELECT EXISTS(SELECT 1 FROM library_folders f WHERE f.library_id=l.id AND f.kind=$2 AND f.available),l.managed,l.protected=$3 AND (NOT l.protected OR EXISTS(SELECT 1 FROM library_grants g WHERE g.library_id=l.id AND g.profile_id=$4)),l.available FROM libraries l WHERE l.id=$1 FOR SHARE",
    )
    .bind(library)
    .bind(kind)
    .bind(protected)
    .bind(profile)
    .fetch_one(connection)
    .await?;
    if !permitted {
        return Err(ApiError(StatusCode::NOT_FOUND, "unavailable"));
    }
    if !managed {
        return Err(ApiError(StatusCode::BAD_REQUEST, "read_only_library"));
    }
    if !holds_kind {
        return Err(ApiError(StatusCode::BAD_REQUEST, "import_library_mismatch"));
    }
    if !available {
        return Err(ApiError(StatusCode::CONFLICT, "import_library_unavailable"));
    }
    Ok(())
}

pub(crate) async fn authorize(
    connection: &mut sqlx::PgConnection,
    id: Uuid,
    request: Uuid,
    profile: Uuid,
    downloader: Uuid,
    library: Uuid,
    acquisition: Option<Uuid>,
) -> ApiResult<()> {
    let actor:Option<(String,bool)>=sqlx::query_as("SELECT r.kind,r.protected FROM automatic_acquisitions selected JOIN request_search_monitors m ON m.request_id=selected.request_id AND m.generation=selected.generation JOIN requests r ON r.id=m.request_id JOIN profiles p ON p.id=m.profile_id JOIN accounts a ON a.id=p.account_id WHERE selected.id=$1 AND selected.request_id=$2 AND selected.profile_id=$3 AND m.profile_id=$3 AND selected.downloader_id=$4 AND m.automatic_downloader_id=$4 AND selected.library_id=$5 AND m.automatic_library_id=$5 AND selected.category=m.automatic_category AND m.enabled AND (NOT r.protected OR r.profile_id=m.profile_id) AND a.adult AND a.admin AND (($6::uuid IS NULL AND selected.state='queued' AND selected.acquisition_id IS NULL) OR ($6 IS NOT NULL AND selected.state='staged' AND selected.acquisition_id=$6)) FOR SHARE OF m,p,a")
        .bind(id).bind(request).bind(profile).bind(downloader).bind(library).bind(acquisition).fetch_optional(&mut *connection).await?;
    let (kind, protected) = actor.ok_or(ApiError(
        StatusCode::FORBIDDEN,
        "automatic_authorization_expired",
    ))?;
    target(connection, library, &kind, protected, profile).await
}

pub(crate) async fn configuration(
    connection: &mut sqlx::PgConnection,
    target: &SelectRelease,
    kind: &str,
    protected: bool,
    profile: Uuid,
) -> ApiResult<()> {
    crate::integrations::submissions::validate_category(&target.category)?;
    self::target(connection, target.library_id, kind, protected, profile).await?;
    let configured:bool=sqlx::query_scalar("SELECT kind IN ('foxytail','sabnzbd') AND enabled AND options ? 'download_path' FROM integrations WHERE id=$1 FOR SHARE")
        .bind(target.downloader_id).fetch_one(connection).await?;
    if !configured {
        return Err(ApiError(StatusCode::BAD_REQUEST, "import_not_configured"));
    }
    Ok(())
}

pub(crate) async fn needed(
    connection: &mut sqlx::PgConnection,
    request: Uuid,
    release: Uuid,
) -> ApiResult<()> {
    if crate::requests::coverage::link_in(connection, request).await? == Some(true) {
        return Err(ApiError(StatusCode::CONFLICT, "automatic_coverage_changed"));
    }
    let (kind, candidate, assessment): (String, serde_json::Value, serde_json::Value) =
        sqlx::query_as("SELECT r.kind,c.release,c.assessment FROM requests r JOIN release_candidates c ON c.id=$2 WHERE r.id=$1")
            .bind(request)
            .bind(release)
            .fetch_one(&mut *connection)
            .await?;
    if !matches!(kind.as_str(), "series" | "anime") {
        return Ok(());
    }
    let invalid = || {
        ApiError(
            StatusCode::INTERNAL_SERVER_ERROR,
            "invalid_release_candidate",
        )
    };
    let candidate: IndexedRelease = serde_json::from_value(candidate).map_err(|_| invalid())?;
    let traits: ReleaseTraits =
        serde_json::from_value(assessment["traits"].clone()).map_err(|_| invalid())?;
    let needed = crate::requests::coverage::episode_states(connection, request)
        .await?
        .iter()
        .any(|episode| {
            episode.wanted() && judge::covers(&candidate, &traits, episode.season, episode.episode)
        });
    if !needed {
        return Err(ApiError(StatusCode::CONFLICT, "automatic_coverage_changed"));
    }
    Ok(())
}
