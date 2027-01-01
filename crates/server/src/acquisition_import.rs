mod album;
pub(crate) mod autopilot;
pub(crate) mod book;
mod claims;
pub(crate) mod destination;
mod episode_identity;
mod files;
mod identity;
mod manual_metadata;
mod metadata;
pub(crate) mod naming;
mod pack_numbering;
pub(crate) mod reinspect;
pub mod review;
pub use identity::{ImportChoice, ImportConfirmation};

use crate::{
    AppState,
    auth::Identity,
    error::{ApiError, ApiResult},
    imports, jobs, requests,
};
use anyhow::{Result, ensure};
use axum::http::StatusCode;
use serde_json::{Value, json};
use sqlx::{Postgres, Transaction};
use std::path::Path;
use uuid::Uuid;

struct Target {
    holds_kind: bool,
    protected: bool,
}

async fn target(
    tx: &mut Transaction<'_, Postgres>,
    library: Uuid,
    kind: &str,
) -> ApiResult<Target> {
    let (holds_kind, protected): (bool, bool) =
        sqlx::query_as("SELECT EXISTS(SELECT 1 FROM library_folders f WHERE f.library_id=l.id AND f.kind=$2),l.protected FROM libraries l WHERE l.id=$1 FOR SHARE")
            .bind(library)
            .bind(kind)
            .fetch_one(&mut **tx)
            .await?;
    Ok(Target {
        holds_kind,
        protected,
    })
}

fn accepts(target: &Target) -> ApiResult<()> {
    if !target.holds_kind {
        return Err(ApiError(StatusCode::BAD_REQUEST, "import_library_mismatch"));
    }
    Ok(())
}

pub(crate) async fn authorize_target(
    tx: &mut Transaction<'_, Postgres>,
    identity: &Identity,
    library: Uuid,
    kind: &str,
    protected: bool,
) -> ApiResult<()> {
    identity.require_admin()?;
    let target = target(tx, library, kind).await?;
    if (target.protected && !protected) || (protected && !identity.unlocked) {
        return Err(ApiError(StatusCode::NOT_FOUND, "unavailable"));
    }
    accepts(&target)
}

#[derive(sqlx::FromRow)]
struct Acquisition {
    request_id: Uuid,
    library_id: Uuid,
    source_directory: Option<String>,
    status: String,
    request_status: String,
    kind: String,
    protected: bool,
}

struct Pending {
    id: Uuid,
    request: Uuid,
    kind: String,
    library: Option<Uuid>,
    details: Value,
}

fn ready_for_import(status: &str, request_status: &str, source: Option<&String>) -> ApiResult<()> {
    if !matches!(status, "validating" | "needs_attention")
        || !matches!(request_status, "validating" | "needs_attention")
        || source.is_none_or(String::is_empty)
    {
        return Err(ApiError(StatusCode::CONFLICT, "download_not_ready"));
    }
    Ok(())
}

pub(crate) async fn schedule(
    state: &AppState,
    identity: &Identity,
    download: Uuid,
    confirmation: Option<ImportConfirmation>,
) -> ApiResult<Uuid> {
    let download = download.to_string();
    let mut tx = state.db.begin().await?;
    let (request,request_status,kind,protected):(Uuid,String,String,bool)=sqlx::query_as("SELECT r.id,r.status,r.kind,r.protected FROM acquisitions a JOIN requests r ON r.id=a.request_id WHERE a.download_id=$1 AND (NOT r.protected OR ($2 AND r.profile_id=$3)) FOR UPDATE OF r")
        .bind(&download).bind(identity.unlocked).bind(identity.profile_id).fetch_one(&mut *tx).await?;
    let (id,status,source,previous,details):(Uuid,String,Option<String>,Option<Uuid>,Value)=sqlx::query_as("SELECT id,status,source_directory,library_id,details FROM acquisitions WHERE download_id=$1 FOR UPDATE").bind(&download).fetch_one(&mut *tx).await?;
    ready_for_import(&status, &request_status, source.as_ref())?;
    let library = match previous {
        Some(library) => library,
        None => {
            crate::catalog::destinations::for_request(&mut tx, request)
                .await?
                .library
        }
    };
    authorize_target(&mut tx, identity, library, &kind, protected).await?;
    let pending = Pending {
        id,
        request,
        kind,
        library: previous,
        details,
    };
    queue(&mut tx, pending, library, None, confirmation).await?;
    tx.commit().await?;
    Ok(id)
}

type StalledImport = (Uuid, String, Option<String>, Option<Uuid>, Value);

pub(crate) async fn requeue(tx: &mut Transaction<'_, Postgres>, request: Uuid) -> ApiResult<bool> {
    let row: Option<(String, String)> =
        sqlx::query_as("SELECT status,kind FROM requests WHERE id=$1 FOR UPDATE")
            .bind(request)
            .fetch_optional(&mut **tx)
            .await?;
    let Some((request_status, kind)) = row else {
        return Ok(false);
    };
    let latest: Option<StalledImport> = sqlx::query_as("SELECT id,status,source_directory,library_id,details FROM acquisitions WHERE request_id=$1 AND status='needs_attention' AND source_directory IS NOT NULL ORDER BY submitted_at DESC NULLS LAST,id DESC LIMIT 1 FOR UPDATE")
        .bind(request)
        .fetch_optional(&mut **tx)
        .await?;
    let Some((id, status, source, previous, details)) = latest else {
        return Ok(false);
    };
    if ready_for_import(&status, &request_status, source.as_ref()).is_err() {
        return Ok(false);
    }
    let library = match previous {
        Some(library) => library,
        None => {
            crate::catalog::destinations::for_request(tx, request)
                .await?
                .library
        }
    };
    accepts(&target(tx, library, &kind).await?)?;
    let pending = Pending {
        id,
        request,
        kind,
        library: previous,
        details,
    };
    match queue(tx, pending, library, None, None).await {
        Ok(()) => Ok(true),
        Err(ApiError(_, "import_not_ready" | "import_destination_locked")) => Ok(false),
        Err(error) => Err(error),
    }
}

pub(crate) async fn discard(
    connection: &mut sqlx::PgConnection,
    acquisition: Uuid,
) -> Result<(), sqlx::Error> {
    sqlx::query("UPDATE acquisitions SET status='cancelled',details=details||'{\"import_rejected\":true}' WHERE id=$1 AND status='needs_attention'")
        .bind(acquisition)
        .execute(connection)
        .await?;
    Ok(())
}

pub(crate) async fn discard_latest(
    connection: &mut sqlx::PgConnection,
    request: Uuid,
) -> Result<(), sqlx::Error> {
    let latest: Option<Uuid> = sqlx::query_scalar("SELECT id FROM acquisitions WHERE request_id=$1 AND status='needs_attention' AND NOT EXISTS(SELECT 1 FROM import_journal j WHERE j.acquisition_id=acquisitions.id) ORDER BY submitted_at DESC NULLS LAST,id DESC LIMIT 1 FOR UPDATE")
        .bind(request)
        .fetch_optional(&mut *connection)
        .await?;
    if let Some(acquisition) = latest {
        discard(connection, acquisition).await?;
    }
    Ok(())
}

pub(crate) async fn confirm_identity(
    state: &AppState,
    id: Uuid,
    confirmation: ImportConfirmation,
) -> ApiResult<()> {
    let mut tx = state.db.begin().await?;
    let (request,request_status,kind):(Uuid,String,String)=sqlx::query_as("SELECT r.id,r.status,r.kind FROM acquisitions a JOIN requests r ON r.id=a.request_id WHERE a.id=$1 FOR UPDATE OF r")
        .bind(id).fetch_one(&mut *tx).await?;
    let (status,source,library,details):(String,Option<String>,Option<Uuid>,Value)=sqlx::query_as("SELECT status,source_directory,library_id,details FROM acquisitions WHERE id=$1 FOR UPDATE").bind(id).fetch_one(&mut *tx).await?;
    ready_for_import(&status, &request_status, source.as_ref())?;
    let destination = library.ok_or(ApiError(StatusCode::CONFLICT, "import_library_required"))?;
    let target = target(&mut tx, destination, &kind).await?;
    accepts(&target)?;
    let pending = Pending {
        id,
        request,
        kind,
        library,
        details,
    };
    queue(&mut tx, pending, destination, None, Some(confirmation)).await?;
    tx.commit().await?;
    Ok(())
}

async fn queue(
    tx: &mut Transaction<'_, Postgres>,
    pending: Pending,
    library: Uuid,
    folder: Option<Uuid>,
    confirmation: Option<ImportConfirmation>,
) -> ApiResult<()> {
    let Pending {
        id,
        request,
        kind,
        library: previous,
        details,
    } = pending;
    if folder.is_some() {
        let section = crate::catalog::sections::of_request(tx, request).await?;
        crate::catalog::folders::destination(tx, library, &kind, section, folder).await?;
    }
    if details["import_reinspection"] == true {
        return Err(ApiError(StatusCode::CONFLICT, "import_not_ready"));
    }
    sqlx::query("SELECT id FROM jobs WHERE kind='acquisition_inspect' AND payload->>'acquisition_id'=$1::text FOR UPDATE").bind(id).fetch_all(&mut **tx).await?;
    let inspecting:bool=sqlx::query_scalar("SELECT EXISTS(SELECT 1 FROM jobs WHERE kind='acquisition_inspect' AND payload->>'acquisition_id'=$1::text AND state='running')").bind(id).fetch_one(&mut **tx).await?;
    if inspecting {
        return Err(ApiError(StatusCode::CONFLICT, "import_not_ready"));
    }
    sqlx::query("UPDATE jobs SET state='done' WHERE kind='acquisition_inspect' AND payload->>'acquisition_id'=$1::text AND state IN ('queued','failed')").bind(id).execute(&mut **tx).await?;
    let previous_folder: Option<Uuid> =
        sqlx::query_scalar("SELECT folder_id FROM acquisitions WHERE id=$1")
            .bind(id)
            .fetch_one(&mut **tx)
            .await?;
    if details.get("import_manifest").is_some()
        && (previous != Some(library)
            || folder.is_some_and(|folder| previous_folder != Some(folder)))
    {
        return Err(ApiError(StatusCode::CONFLICT, "import_destination_locked"));
    }
    if let Some(confirmation) = confirmation {
        review::confirmation(&details, &confirmation)?;
        sqlx::query("UPDATE acquisitions SET details=details || jsonb_build_object('import_confirmation',$2) WHERE id=$1").bind(id).bind(serde_json::json!(confirmation)).execute(&mut **tx).await?;
    }
    sqlx::query("UPDATE acquisitions SET folder_id=CASE WHEN $3::uuid IS NOT NULL THEN $3 WHEN library_id=$2 THEN folder_id END,library_id=$2,status='validating' WHERE id=$1")
        .bind(id)
        .bind(library)
        .bind(folder)
        .execute(&mut **tx)
        .await?;
    requests::record_change(tx, request, "validating", Some("import_queued")).await?;
    jobs::enqueue_in(
        tx,
        "acquisition_import",
        json!({"acquisition_id":id,"library_id":library}),
        format!("acquisition_import:{id}"),
    )
    .await?;
    Ok(())
}

pub async fn run(state: &AppState, id: Uuid) -> Result<()> {
    run_mode(state, id, false).await
}

pub(crate) async fn inspect(state: &AppState, id: Uuid) -> Result<()> {
    run_mode(state, id, true).await
}

#[derive(Debug, Clone, Copy)]
enum UnusableDownload {
    Missing,
    Damaged,
}

impl UnusableDownload {
    fn status(self) -> &'static str {
        match self {
            Self::Missing => "missing",
            Self::Damaged => "needs_attention",
        }
    }

    fn reason(self) -> &'static str {
        match self {
            Self::Missing => "download_missing",
            Self::Damaged => "download_failed",
        }
    }
}

impl std::fmt::Display for UnusableDownload {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.write_str(match self {
            Self::Missing => "Completed download no longer exists",
            Self::Damaged => "Downloaded media is incomplete or of the wrong kind",
        })
    }
}

impl std::error::Error for UnusableDownload {}

async fn discard_download(state: &AppState, id: Uuid, unusable: UnusableDownload) -> Result<()> {
    tracing::warn!(error_code = unusable.reason(), cause = %unusable, "Download replaced by a new search");
    let mut tx = state.db.begin().await?;
    let request: Uuid = sqlx::query_scalar("SELECT r.id FROM requests r JOIN acquisitions a ON a.request_id=r.id WHERE a.id=$1 FOR UPDATE OF r").bind(id).fetch_one(&mut *tx).await?;
    let changed = sqlx::query("UPDATE acquisitions SET status=$2,details=details-'import_reinspection' WHERE id=$1 AND status NOT IN ('imported','cancelled')").bind(id).bind(unusable.status()).execute(&mut *tx).await?.rows_affected();
    sqlx::query("UPDATE import_journal SET state='failed',error_code='import_failed',updated_at=now() WHERE acquisition_id=$1 AND state<>'published'")
        .bind(id).execute(&mut *tx).await?;
    if changed > 0 {
        requests::record_change(&mut tx, request, "needs_attention", Some(unusable.reason()))
            .await?;
    }
    tx.commit().await?;
    Ok(())
}

async fn run_mode(state: &AppState, id: Uuid, inspect_only: bool) -> Result<()> {
    let outcome = copy(state, id, inspect_only).await;
    if let Some(unusable) = outcome
        .as_ref()
        .err()
        .and_then(|error| error.downcast_ref::<UnusableDownload>())
    {
        return discard_download(state, id, *unusable).await;
    }
    if let Err(error) = &outcome {
        tracing::warn!(error_code = "import_failed", cause = %error, "Download import stopped");
    }
    if outcome.is_err() {
        let mut tx = state.db.begin().await?;
        let (request,request_status):(Uuid,String)=sqlx::query_as("SELECT r.id,r.status FROM requests r JOIN acquisitions a ON a.request_id=r.id WHERE a.id=$1 FOR UPDATE OF r").bind(id).fetch_one(&mut *tx).await?;
        let changed=sqlx::query("UPDATE acquisitions SET status='needs_attention',details=details-'import_reinspection' WHERE id=$1 AND status NOT IN ('imported','cancelled')").bind(id).execute(&mut *tx).await?.rows_affected();
        sqlx::query("UPDATE import_journal SET state='failed',error_code='import_failed',updated_at=now() WHERE acquisition_id=$1 AND state<>'published'")
            .bind(id).execute(&mut *tx).await?;
        if changed > 0
            && matches!(
                request_status.as_str(),
                "validating" | "importing" | "needs_attention"
            )
        {
            let mut reason = outcome.as_ref().err().map(failure_reason);
            if reason == Some("import_identity_review")
                && autopilot::takes_over(&mut tx, id).await?
            {
                reason = Some(autopilot::CHECKING);
            }
            requests::record_change(&mut tx, request, "needs_attention", reason).await?;
        }
        tx.commit().await?;
    }
    outcome
}

async fn source_bytes(source: &Path) -> Result<u64> {
    let mut total = 0;
    let mut pending = vec![source.to_path_buf()];
    while let Some(path) = pending.pop() {
        let metadata = tokio::fs::symlink_metadata(&path).await?;
        if metadata.is_dir() {
            let mut entries = tokio::fs::read_dir(&path).await?;
            while let Some(entry) = entries.next_entry().await? {
                pending.push(entry.path());
            }
        } else if metadata.is_file() {
            total += metadata.len();
        }
    }
    Ok(total)
}

fn failure_reason(error: &anyhow::Error) -> &'static str {
    if let Some(issue) = error.downcast_ref::<identity::IdentityIssue>() {
        return issue.0;
    }
    let storage_full = error.chain().any(|cause| {
        cause
            .downcast_ref::<std::io::Error>()
            .is_some_and(|io| io.kind() == std::io::ErrorKind::StorageFull)
    });
    if storage_full {
        "import_storage_full"
    } else {
        "import_failed"
    }
}

async fn copy(state: &AppState, id: Uuid, inspect_only: bool) -> Result<()> {
    let acquisition:Acquisition=sqlx::query_as("SELECT a.request_id,a.library_id,a.source_directory,a.status,r.status AS request_status,r.kind,r.protected FROM acquisitions a JOIN requests r ON r.id=a.request_id WHERE a.id=$1").bind(id).fetch_one(&state.db).await?;
    if matches!(acquisition.status.as_str(), "imported" | "cancelled")
        || matches!(
            acquisition.request_status.as_str(),
            "available" | "cancelled" | "rejected"
        )
    {
        return Ok(());
    }
    if !matches!(
        acquisition.request_status.as_str(),
        "validating" | "importing" | "needs_attention"
    ) {
        return Ok(());
    }
    ensure!(
        matches!(
            acquisition.status.as_str(),
            "validating" | "importing" | "needs_attention"
        ),
        "Acquisition not ready for import"
    );
    let local_root = std::path::absolute(state.config.downloads_directory())?;
    let source_directory = Path::new(
        acquisition
            .source_directory
            .as_deref()
            .ok_or_else(|| anyhow::anyhow!("Download directory unavailable"))?,
    );
    if tokio::fs::metadata(&local_root).await?.is_dir()
        && !tokio::fs::try_exists(source_directory).await?
    {
        return Err(UnusableDownload::Missing.into());
    }
    let source = jobs::safe_path(&local_root, source_directory).await?;
    ensure!(
        source.is_dir() || source.is_file(),
        "Completed download file or directory required"
    );
    let source_root = if source.is_file() {
        source
            .parent()
            .ok_or_else(|| anyhow::anyhow!("Invalid download directory"))?
    } else {
        source.as_path()
    };
    let (protected, folder): (bool, Option<Uuid>) = sqlx::query_as("SELECT l.protected,a.folder_id FROM acquisitions a JOIN libraries l ON l.id=a.library_id WHERE a.id=$1")
        .bind(id)
        .fetch_one(&state.db)
        .await?;
    ensure!(
        !protected || acquisition.protected,
        "Import destination changed"
    );
    let kind = acquisition.kind.clone();
    let destination = {
        let mut connection = state.db.acquire().await?;
        let section =
            crate::catalog::sections::of_request(&mut connection, acquisition.request_id).await?;
        let preferred = match folder {
            Some(folder) => Some(folder),
            None => {
                let title: Value = sqlx::query_scalar(
                    "SELECT coalesce(source_metadata,'null'::jsonb) FROM requests WHERE id=$1",
                )
                .bind(acquisition.request_id)
                .fetch_one(&mut *connection)
                .await?;
                match serde_json::from_value::<Option<crate::metadata::providers::Patch>>(title)? {
                    Some(title) => {
                        crate::catalog::folders::holding(
                            &mut connection,
                            acquisition.library_id,
                            &kind,
                            section,
                            &title,
                        )
                        .await?
                    }
                    None => None,
                }
            }
        };
        let landed: bool = sqlx::query_scalar("SELECT EXISTS(SELECT 1 FROM import_journal WHERE acquisition_id=$1 AND state IN ('copied','published'))")
            .bind(id)
            .fetch_one(&mut *connection)
            .await?;
        let chosen = if landed {
            crate::catalog::folders::destination(
                &mut connection,
                acquisition.library_id,
                &kind,
                section,
                preferred,
            )
            .await
        } else {
            crate::catalog::folders::with_room(
                &mut connection,
                acquisition.library_id,
                &kind,
                section,
                preferred,
                source_bytes(&source).await?,
            )
            .await
        };
        chosen.map_err(|error| match error.1 {
            "import_storage_full" => identity::reject("import_storage_full"),
            code => anyhow::anyhow!(code),
        })?
    };
    if folder != Some(destination.id) {
        let mut tx = state.db.begin().await?;
        sqlx::query("UPDATE acquisitions SET folder_id=$2 WHERE id=$1")
            .bind(id)
            .bind(destination.id)
            .execute(&mut *tx)
            .await?;
        sqlx::query("DELETE FROM import_journal WHERE acquisition_id=$1 AND state NOT IN ('copied','published')")
            .bind(id)
            .execute(&mut *tx)
            .await?;
        tx.commit().await?;
    }
    let root = jobs::safe_path(Path::new(&destination.path), Path::new(&destination.path)).await?;
    if crate::books::is_book_kind(&kind) {
        return book::import(
            state,
            id,
            &acquisition,
            &source,
            source_root,
            &root,
            inspect_only,
        )
        .await;
    }
    let selected_release = selected_release(state, id).await?;
    let verified_release = selected_release.as_ref().filter(|release| release.verified);
    let inspected = files::media_files(
        state,
        &source,
        &kind,
        kind == "movie" && verified_release.is_some(),
    )
    .await?;
    let television = matches!(kind.as_str(), "series" | "anime");
    let single_file = inspected.len() == 1;
    let requested_season: Option<u32> =
        sqlx::query_scalar("SELECT (scope->>'season')::integer FROM requests WHERE id=$1")
            .bind(acquisition.request_id)
            .fetch_one(&state.db)
            .await
            .map(|season: Option<i32>| season.map(|season| season as u32))?;
    let names = claims::NameContext {
        kind: &kind,
        pack_season: verified_release
            .filter(|release| release.traits.last_season.is_none())
            .and_then(|release| release.season)
            .or(requested_season),
        only_file_of: verified_release.filter(|_| single_file),
    };
    let mut manifest = Vec::with_capacity(inspected.len());
    let mut manifest_bytes = 0;
    for file in &inspected {
        let path = &file.path;
        let mut file_claims = claims::read(file.nfo.as_ref(), &file.probe)?;
        if television
            && verified_release.is_some()
            && file_claims.episodes.is_empty()
            && file_claims.absolute_episodes.is_empty()
        {
            claims::fill_from_names(&mut file_claims, path.strip_prefix(source_root)?, &names);
        }
        let mut entry = json!({
            "path": path.strip_prefix(source_root)?.to_str().ok_or_else(|| anyhow::anyhow!("Unsupported media filename"))?,
            "fingerprint": jobs::fingerprint(path).await?,
            "size": tokio::fs::metadata(path).await?.len(),
            "claims":file_claims,
            "streams":claims::streams(&file.probe),
            "subtitles":file.subtitles.iter().map(|caption| Ok(json!({
                "path":caption.path.strip_prefix(source_root)?.to_str().ok_or_else(|| anyhow::anyhow!("Unsupported subtitle filename"))?,
                "fingerprint":caption.fingerprint,
            }))).collect::<Result<Vec<_>>>()?,
        });
        if !file.metadata_files.is_empty() {
            entry["metadata_files"]=json!(file.metadata_files.iter().map(|metadata| Ok(json!({
                "path":metadata.path.strip_prefix(source_root)?.to_str().ok_or_else(|| anyhow::anyhow!("Unsupported NFO filename"))?,
                "fingerprint":metadata.fingerprint,
            }))).collect::<Result<Vec<_>>>()?);
            if let Some(nfo) = &file.nfo {
                for (field, target) in [
                    ("episode_details", "episode_metadata"),
                    ("episode_members", "episode_members"),
                ] {
                    if let Some(value) = nfo["fields"].get(field).filter(|value| !value.is_null()) {
                        entry[target] = value.clone();
                    }
                }
            }
        }
        manifest_bytes += entry.to_string().len();
        ensure!(
            manifest_bytes <= 16 * 1024 * 1024,
            "Download manifest size exceeded"
        );
        manifest.push(entry);
    }
    let mut tx = state.db.begin().await?;
    let request_status: String =
        sqlx::query_scalar("SELECT status FROM requests WHERE id=$1 FOR UPDATE")
            .bind(acquisition.request_id)
            .fetch_one(&mut *tx)
            .await?;
    if !matches!(
        request_status.as_str(),
        "validating" | "importing" | "needs_attention"
    ) {
        return Ok(());
    }
    let mut details: Value =
        sqlx::query_scalar("SELECT details FROM acquisitions WHERE id=$1 FOR UPDATE")
            .bind(id)
            .fetch_one(&mut *tx)
            .await?;
    if let Some(previous) = details.get("import_manifest")
        && previous != &json!(manifest)
    {
        return Err(identity::reject("import_manifest_changed"));
    }
    details["import_manifest"] = json!(manifest);
    let checked_by_assistant = kind == "movie"
        && details.get("import_confirmation").is_none()
        && crate::ai::autopilot_active(&mut tx).await?;
    if inspect_only || checked_by_assistant {
        details
            .as_object_mut()
            .unwrap()
            .remove("import_reinspection");
        sqlx::query("UPDATE acquisitions SET status='needs_attention',details=$2 WHERE id=$1")
            .bind(id)
            .bind(details)
            .execute(&mut *tx)
            .await?;
        requests::record_change(
            &mut tx,
            acquisition.request_id,
            "needs_attention",
            Some(if checked_by_assistant {
                autopilot::CHECKING
            } else {
                "import_identity_review"
            }),
        )
        .await?;
        tx.commit().await?;
        return Ok(());
    }
    sqlx::query("UPDATE acquisitions SET details=$2 WHERE id=$1")
        .bind(id)
        .bind(&details)
        .execute(&mut *tx)
        .await?;
    tx.commit().await?;
    let identity::Validated { matches, skipped } = identity::validate(
        state,
        acquisition.request_id,
        &manifest,
        &details,
        selected_release
            .as_ref()
            .is_some_and(|release| release.verified),
    )
    .await?;
    let plan = destination::plan(
        state,
        acquisition.request_id,
        &root,
        source_root,
        destination::Selection {
            files: &inspected,
            matches: &matches,
            manifest: &manifest,
            release: selected_release.as_ref(),
        },
    )
    .await?;
    let directory = plan.directory;
    let selection = json!(
        matches
            .iter()
            .map(|entry| json!({"file_index":entry.file_index,"episodes":entry.episodes,"members":entry.members}))
            .collect::<Vec<_>>()
    );
    if let Some(previous) = details.get("import_selection") {
        ensure!(
            previous == &selection,
            "Import selection changed after copying began"
        );
    }
    let mut tx = state.db.begin().await?;
    let current: String = sqlx::query_scalar("SELECT status FROM requests WHERE id=$1 FOR UPDATE")
        .bind(acquisition.request_id)
        .fetch_one(&mut *tx)
        .await?;
    if !matches!(
        current.as_str(),
        "validating" | "importing" | "needs_attention"
    ) {
        return Ok(());
    }
    let current_details: Value =
        sqlx::query_scalar("SELECT details FROM acquisitions WHERE id=$1 FOR UPDATE")
            .bind(id)
            .fetch_one(&mut *tx)
            .await?;
    ensure!(current_details == details, "Import approval changed");
    if details.get("import_selection").is_none() {
        details["import_skipped"] = json!(
            skipped
                .iter()
                .map(|file| json!({"path":manifest[file.file_index]["path"],"reason":file.reason}))
                .collect::<Vec<_>>()
        );
    }
    details["import_selection"] = selection;
    sqlx::query("UPDATE acquisitions SET status='importing',details=$2 WHERE id=$1")
        .bind(id)
        .bind(details)
        .execute(&mut *tx)
        .await?;
    requests::record_change(
        &mut tx,
        acquisition.request_id,
        "importing",
        Some("import_started"),
    )
    .await?;
    tx.commit().await?;
    let copied = files::copy_selected(
        state,
        files::Destination {
            acquisition: id,
            library: acquisition.library_id,
            root: &root,
            directory: &directory,
            source_root,
            renamed: plan.renamed,
        },
        &inspected,
        &matches,
        &manifest,
        &plan.names,
    )
    .await?;
    imports::publish_library(state, acquisition.library_id).await?;
    let mut tx = state.db.begin().await?;
    let request_status: String =
        sqlx::query_scalar("SELECT status FROM requests WHERE id=$1 FOR UPDATE")
            .bind(acquisition.request_id)
            .fetch_one(&mut *tx)
            .await?;
    ensure!(
        request_status == "importing",
        "Request import state changed"
    );
    let published: i64 = sqlx::query_scalar(
        "SELECT count(*) FROM import_journal WHERE acquisition_id=$1 AND state='published'",
    )
    .bind(id)
    .fetch_one(&mut *tx)
    .await?;
    ensure!(published == copied as i64, "Import manifest incomplete");
    let matched:i64=sqlx::query_scalar("SELECT count(DISTINCT j.id) FROM import_journal j JOIN media_files f ON f.path=j.destination AND f.available AND f.fingerprint=j.fingerprint JOIN items i ON i.id=f.item_id WHERE j.acquisition_id=$1 AND j.state='published' AND i.library_id=$2").bind(id).bind(acquisition.library_id).fetch_one(&mut *tx).await?;
    ensure!(
        matched == matches.len() as i64,
        "Imported media manifest mismatch"
    );
    let items:Vec<Uuid>=sqlx::query_scalar("SELECT DISTINCT f.item_id FROM import_journal j JOIN media_files f ON f.path=j.destination AND f.available AND f.fingerprint=j.fingerprint JOIN items i ON i.id=f.item_id WHERE j.acquisition_id=$1 AND j.state='published' AND i.library_id=$2")
        .bind(id).bind(acquisition.library_id).fetch_all(&mut *tx).await?;
    ensure!(!items.is_empty(), "Imported media unavailable");
    for entry in &matches {
        let destination = directory.join(&plan.names[&entry.file_index]);
        let item: Uuid =
            sqlx::query_scalar("SELECT item_id FROM media_files WHERE path=$1 AND available")
                .bind(destination.to_string_lossy().as_ref())
                .fetch_one(&mut *tx)
                .await?;
        let claims = serde_json::from_value(manifest[entry.file_index]["claims"].clone())?;
        metadata::apply(&mut tx, acquisition.request_id, item, &claims, entry).await?;
        for (season, episode) in &entry.episodes {
            sqlx::query("INSERT INTO request_episode_items(request_id,season,episode,item_id) VALUES($1,$2,$3,$4) ON CONFLICT DO NOTHING").bind(acquisition.request_id).bind(*season as i32).bind(*episode as i32).bind(item).execute(&mut *tx).await?;
        }
    }
    for item in items {
        sqlx::query(
            "INSERT INTO request_items(request_id,item_id) VALUES($1,$2) ON CONFLICT DO NOTHING",
        )
        .bind(acquisition.request_id)
        .bind(item)
        .execute(&mut *tx)
        .await?;
    }
    sqlx::query("UPDATE acquisitions SET status='imported' WHERE id=$1")
        .bind(id)
        .execute(&mut *tx)
        .await?;
    crate::webhooks::queue(
        &mut tx,
        crate::webhooks::MEDIA_ADDED,
        acquisition.request_id,
    )
    .await?;
    let missing:bool=sqlx::query_scalar("SELECT EXISTS(SELECT 1 FROM request_episodes e WHERE e.request_id=$1 AND NOT EXISTS(SELECT 1 FROM request_episode_items linked JOIN media_files f ON f.item_id=linked.item_id JOIN items i ON i.id=f.item_id JOIN libraries l ON l.id=i.library_id WHERE linked.request_id=e.request_id AND linked.season=e.season AND linked.episode=e.episode AND f.available AND l.available))").bind(acquisition.request_id).fetch_one(&mut *tx).await?;
    requests::record_change(
        &mut tx,
        acquisition.request_id,
        if missing { "monitoring" } else { "available" },
        Some(if missing {
            "episodes_pending"
        } else {
            "import_completed"
        }),
    )
    .await?;
    let upgrade: bool = sqlx::query_scalar("SELECT upgrade FROM requests WHERE id=$1")
        .bind(acquisition.request_id)
        .fetch_one(&mut *tx)
        .await?;
    if upgrade {
        jobs::enqueue_in(
            &mut tx,
            "quality_replace",
            json!({"request_id":acquisition.request_id}),
            format!("quality_replace:{}", acquisition.request_id),
        )
        .await?;
    }
    if missing
        && crate::integrations::indexer::monitor::search_now(&mut tx, acquisition.request_id)
            .await?
    {
        jobs::enqueue_in(
            &mut tx,
            "release_search",
            json!({"request_id":acquisition.request_id}),
            format!("release_search:{}", acquisition.request_id),
        )
        .await?;
    }
    tx.commit().await?;
    Ok(())
}

async fn selected_release(
    state: &AppState,
    id: Uuid,
) -> Result<Option<destination::SelectedRelease>> {
    let row: Option<(Value, Value)> = sqlx::query_as(
        "SELECT c.release,c.assessment FROM acquisitions a JOIN release_candidates c ON c.id=a.release_id WHERE a.id=$1",
    )
    .bind(id)
    .fetch_optional(&state.db)
    .await?;
    Ok(row.map(|(release, assessment)| destination::SelectedRelease::read(&release, &assessment)))
}
