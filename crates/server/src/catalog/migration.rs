mod carry;

use super::{
    folders::{self, Folder},
    sections::Section,
};
use crate::{
    AppState,
    auth::{self, Identity},
    error::{ApiError, ApiResult},
    jobs,
};
use anyhow::{Context, Result};
use axum::{
    Json,
    extract::{Path as AxumPath, State},
    http::{HeaderMap, StatusCode},
};
use chrono::{DateTime, Utc};
use serde::{Deserialize, Serialize};
use serde_json::json;
use std::{
    collections::{BTreeMap, HashMap},
    path::{Path, PathBuf},
};
use uuid::Uuid;

const PREVIEW_STEPS: usize = 500;

#[derive(Deserialize, utoipa::ToSchema)]
#[serde(deny_unknown_fields)]
pub struct MigrationInput {
    sources: Vec<Uuid>,
}

#[derive(Serialize, utoipa::ToSchema)]
pub struct MigrationStep {
    pub name: String,
    pub source: String,
    pub destination: Option<String>,
    pub section: Option<Section>,
    pub merge: bool,
    pub skipped: Option<String>,
}

#[derive(Serialize, utoipa::ToSchema)]
pub struct MigrationPreview {
    pub total: usize,
    pub moving: usize,
    pub merging: usize,
    pub skipped: usize,
    pub steps: Vec<MigrationStep>,
}

#[derive(Serialize, utoipa::ToSchema, sqlx::FromRow)]
pub struct MigrationStatus {
    pub id: Uuid,
    pub state: String,
    pub total: i32,
    pub moved: i32,
    pub skipped: i32,
    pub error_code: Option<String>,
    pub updated_at: DateTime<Utc>,
}

struct Target {
    folder: Folder,
    volume: String,
}

struct Targets {
    public: Uuid,
    private: Option<Uuid>,
    folders: Vec<Target>,
}

struct Source {
    id: Uuid,
    protected: bool,
}

type CatalogFile = (Uuid, Uuid, String);

struct Unit {
    source_library: Uuid,
    source: PathBuf,
    name: String,
    section: Option<Section>,
    target: Option<(Uuid, PathBuf)>,
    merge: bool,
    skipped: Option<&'static str>,
    files: Vec<CatalogFile>,
}

async fn targets(connection: &mut sqlx::PgConnection, library: Uuid) -> ApiResult<Targets> {
    let standard: bool = sqlx::query_scalar("SELECT EXISTS(SELECT 1 FROM library_folders f WHERE f.library_id=l.id AND f.section IS NOT NULL) FROM libraries l WHERE l.id=$1 AND l.parent_id IS NULL AND NOT l.protected")
        .bind(library)
        .fetch_optional(&mut *connection)
        .await?
        .ok_or(ApiError(StatusCode::NOT_FOUND, "unavailable"))?;
    if !standard {
        return Err(ApiError(StatusCode::CONFLICT, "standard_library_required"));
    }
    let private: Option<Uuid> = sqlx::query_scalar("SELECT id FROM libraries WHERE parent_id=$1")
        .bind(library)
        .fetch_optional(&mut *connection)
        .await?;
    let mut folders = Vec::new();
    for owner in [Some(library), private].into_iter().flatten() {
        for folder in folders::of_library(connection, owner).await? {
            if folder.section().is_none() || !folder.available {
                continue;
            }
            if let Ok(volume) = crate::media::disk::volume(Path::new(&folder.path)).await {
                folders.push(Target {
                    folder,
                    volume: volume.id,
                });
            }
        }
    }
    Ok(Targets {
        public: library,
        private,
        folders,
    })
}

async fn sources(
    connection: &mut sqlx::PgConnection,
    identity: &Identity,
    targets: &Targets,
    requested: &[Uuid],
) -> ApiResult<Vec<Source>> {
    if requested.is_empty() || requested.len() > 64 {
        return Err(ApiError(StatusCode::BAD_REQUEST, "invalid_migration"));
    }
    let mut found = Vec::with_capacity(requested.len());
    for id in requested {
        if *id == targets.public
            || Some(*id) == targets.private
            || found.iter().any(|source: &Source| source.id == *id)
        {
            return Err(ApiError(StatusCode::BAD_REQUEST, "invalid_migration"));
        }
        let (protected, standard, granted): (bool, bool, bool) = sqlx::query_as("SELECT l.protected,EXISTS(SELECT 1 FROM library_folders f WHERE f.library_id=l.id AND f.section IS NOT NULL),EXISTS(SELECT 1 FROM library_grants g WHERE g.library_id=l.id AND g.profile_id=$2) FROM libraries l WHERE l.id=$1")
            .bind(id)
            .bind(identity.profile_id)
            .fetch_optional(&mut *connection)
            .await?
            .ok_or(ApiError(StatusCode::NOT_FOUND, "unavailable"))?;
        if protected && (!identity.unlocked || !granted) {
            return Err(ApiError(StatusCode::NOT_FOUND, "unavailable"));
        }
        if standard || (protected && targets.private.is_none()) {
            return Err(ApiError(StatusCode::BAD_REQUEST, "invalid_migration"));
        }
        found.push(Source { id: *id, protected });
    }
    Ok(found)
}

fn unit_path(folder: &Folder, file: &Path) -> PathBuf {
    let depth = Path::new(&folder.path).components().count();
    let components: Vec<_> = file.components().collect();
    if components.len() > depth + 1 {
        components[..=depth].iter().collect()
    } else {
        file.to_path_buf()
    }
}

fn relocated(source: &Path, destination: &Path, file: &Path) -> PathBuf {
    file.components()
        .skip(source.components().count())
        .fold(destination.to_path_buf(), |path, part| path.join(part))
}

async fn plan(state: &AppState, targets: &Targets, sources: &[Source]) -> Result<Vec<Unit>> {
    let mut connection = state.db.acquire().await?;
    let mut units = Vec::new();
    let mut planned = std::collections::HashSet::new();
    for source in sources {
        let all = folders::of_library(&mut connection, source.id).await?;
        let files: Vec<CatalogFile> = sqlx::query_as("SELECT f.id,f.item_id,f.path FROM media_files f JOIN items i ON i.id=f.item_id WHERE i.library_id=$1 AND f.available ORDER BY f.path")
            .bind(source.id)
            .fetch_all(&mut *connection)
            .await?;
        let anime: HashMap<Uuid, bool> = sqlx::query_as::<_, (Uuid, bool)>("SELECT m.item_id,EXISTS(SELECT 1 FROM title_details d WHERE d.provider='tmdb' AND d.entity='movie' AND d.provider_id=w.external_ids->'tmdb:movie'->>'id' AND d.details->'genres' ? 'Animation' AND d.details->>'original_language'='ja') FROM movie_items m JOIN movie_works w ON w.id=m.movie_id WHERE m.library_id=$1")
            .bind(source.id)
            .fetch_all(&mut *connection)
            .await?
            .into_iter()
            .collect();
        let mut grouped: BTreeMap<PathBuf, (Folder, Vec<CatalogFile>)> = BTreeMap::new();
        for (file, item, path) in files {
            let Some(folder) = folders::containing(&all, Path::new(&path)) else {
                continue;
            };
            grouped
                .entry(unit_path(folder, Path::new(&path)))
                .or_insert_with(|| (folder.clone(), Vec::new()))
                .1
                .push((file, item, path));
        }
        for (path, (folder, files)) in grouped {
            let kind = if folder.kind == "adult" {
                "movie"
            } else {
                folder.kind.as_str()
            };
            let animated = kind == "movie"
                && files
                    .iter()
                    .any(|(_, item, _)| anime.get(item) == Some(&true));
            let section = Section::for_title(kind, source.protected, animated);
            let name = path
                .file_name()
                .and_then(|name| name.to_str())
                .context("Unsupported library path")?
                .to_owned();
            let volume = crate::media::disk::volume(&path)
                .await
                .ok()
                .map(|volume| volume.id);
            let target = targets.folders.iter().find(|target| {
                target.folder.section() == section && Some(&target.volume) == volume.as_ref()
            });
            let destination = target.map(|target| Path::new(&target.folder.path).join(&name));
            let merge = match &destination {
                Some(destination) => {
                    path.is_dir()
                        && (planned.contains(destination)
                            || tokio::fs::try_exists(destination).await?)
                }
                None => false,
            };
            if let Some(destination) = &destination {
                planned.insert(destination.clone());
            }
            let skipped = match (&destination, section) {
                (_, None) => Some("unsupported_kind"),
                (None, _) => Some("no_folder_on_disk"),
                (Some(destination), _)
                    if merge && destination.exists() && !destination.is_dir() =>
                {
                    Some("destination_exists")
                }
                _ => None,
            };
            units.push(Unit {
                source_library: source.id,
                source: path,
                name,
                section,
                target: target
                    .zip(destination)
                    .map(|(target, destination)| (target.folder.library_id, destination)),
                merge,
                skipped,
                files,
            });
        }
    }
    Ok(units)
}

async fn authorize(
    state: &AppState,
    headers: &HeaderMap,
    library: Uuid,
    requested: &[Uuid],
) -> ApiResult<(Identity, Targets, Vec<Source>)> {
    let identity = auth::authenticate(state, headers).await?;
    identity.require_settings()?;
    let mut connection = state.db.acquire().await?;
    let targets = targets(&mut connection, library).await?;
    let sources = sources(&mut connection, &identity, &targets, requested).await?;
    Ok((identity, targets, sources))
}

#[utoipa::path(post, path = "/api/v1/libraries/{id}/migration/preview", operation_id = "catalog_migration_preview", tag = "catalog", params(("id" = Uuid, Path)), request_body = MigrationInput, responses((status = 200, body = MigrationPreview), (status = "default", body = crate::api::models::Error)), security(("bearer" = []), ("cookie" = [], "csrf" = [])))]
pub async fn preview(
    State(state): State<AppState>,
    headers: HeaderMap,
    AxumPath(id): AxumPath<Uuid>,
    Json(input): Json<MigrationInput>,
) -> ApiResult<Json<MigrationPreview>> {
    let (_, targets, sources) = authorize(&state, &headers, id, &input.sources).await?;
    let units = plan(&state, &targets, &sources)
        .await
        .map_err(|_| ApiError(StatusCode::INTERNAL_SERVER_ERROR, "migration_plan_failed"))?;
    let skipped = units.iter().filter(|unit| unit.skipped.is_some()).count();
    let merging = units
        .iter()
        .filter(|unit| unit.skipped.is_none() && unit.merge)
        .count();
    Ok(Json(MigrationPreview {
        total: units.len(),
        moving: units.len() - skipped - merging,
        merging,
        skipped,
        steps: units
            .iter()
            .take(PREVIEW_STEPS)
            .map(|unit| MigrationStep {
                name: unit.name.clone(),
                source: unit.source.to_string_lossy().into_owned(),
                destination: unit
                    .target
                    .as_ref()
                    .map(|(_, destination)| destination.to_string_lossy().into_owned()),
                section: unit.section,
                merge: unit.merge,
                skipped: unit.skipped.map(str::to_owned),
            })
            .collect(),
    }))
}

#[utoipa::path(post, path = "/api/v1/libraries/{id}/migration", operation_id = "catalog_migration_start", tag = "catalog", params(("id" = Uuid, Path)), request_body = MigrationInput, responses((status = 200, body = MigrationStatus), (status = "default", body = crate::api::models::Error)), security(("bearer" = []), ("cookie" = [], "csrf" = [])))]
pub async fn start(
    State(state): State<AppState>,
    headers: HeaderMap,
    AxumPath(id): AxumPath<Uuid>,
    Json(input): Json<MigrationInput>,
) -> ApiResult<Json<MigrationStatus>> {
    let (_, _, sources) = authorize(&state, &headers, id, &input.sources).await?;
    let migration = Uuid::new_v4();
    let mut tx = state.db.begin().await?;
    sqlx::query("INSERT INTO library_migrations(id,library_id,sources) VALUES($1,$2,$3)")
        .bind(migration)
        .bind(id)
        .bind(sources.iter().map(|source| source.id).collect::<Vec<_>>())
        .execute(&mut *tx)
        .await
        .map_err(|error| match &error {
            sqlx::Error::Database(database) if database.is_unique_violation() => {
                ApiError(StatusCode::CONFLICT, "migration_running")
            }
            _ => ApiError::from(error),
        })?;
    jobs::enqueue_in(
        &mut tx,
        "library_migration",
        json!({"migration_id":migration}),
        format!("library_migration:{migration}"),
    )
    .await?;
    tx.commit().await?;
    Ok(Json(status(&state, migration).await?))
}

#[utoipa::path(get, path = "/api/v1/libraries/{id}/migration", operation_id = "catalog_migration_status", tag = "catalog", params(("id" = Uuid, Path)), responses((status = 200, body = Option<MigrationStatus>), (status = "default", body = crate::api::models::Error)), security(("bearer" = []), ("cookie" = [])))]
pub async fn inspect(
    State(state): State<AppState>,
    headers: HeaderMap,
    AxumPath(id): AxumPath<Uuid>,
) -> ApiResult<Json<Option<MigrationStatus>>> {
    auth::authenticate(&state, &headers)
        .await?
        .require_settings()?;
    Ok(Json(sqlx::query_as("SELECT id,state,total,moved,skipped,error_code,updated_at FROM library_migrations WHERE library_id=$1 ORDER BY created_at DESC LIMIT 1")
        .bind(id)
        .fetch_optional(&state.db)
        .await?))
}

async fn status(state: &AppState, id: Uuid) -> ApiResult<MigrationStatus> {
    Ok(sqlx::query_as("SELECT id,state,total,moved,skipped,error_code,updated_at FROM library_migrations WHERE id=$1")
        .bind(id)
        .fetch_one(&state.db)
        .await?)
}

async fn free_name(path: PathBuf) -> Result<PathBuf> {
    if !tokio::fs::try_exists(&path).await? {
        return Ok(path);
    }
    let stem = path
        .file_stem()
        .and_then(|stem| stem.to_str())
        .context("Unsupported name")?
        .to_owned();
    let extension = path
        .extension()
        .and_then(|extension| extension.to_str())
        .map(str::to_owned);
    for copy in 2..=50 {
        let name = match &extension {
            Some(extension) => format!("{stem} ({copy}).{extension}"),
            None => format!("{stem} ({copy})"),
        };
        let candidate = path.with_file_name(name);
        if !tokio::fs::try_exists(&candidate).await? {
            return Ok(candidate);
        }
    }
    anyhow::bail!("Too many copies of {}", path.display())
}

async fn merge(source: &Path, destination: &Path) -> Result<HashMap<PathBuf, PathBuf>> {
    let root = source.to_owned();
    let entries: Vec<PathBuf> = tokio::task::spawn_blocking(move || {
        walkdir::WalkDir::new(&root)
            .follow_links(false)
            .into_iter()
            .filter_map(|entry| entry.ok())
            .filter(|entry| entry.file_type().is_file())
            .map(|entry| entry.into_path())
            .collect()
    })
    .await?;
    let mut moved = HashMap::new();
    for file in entries {
        let target = free_name(relocated(source, destination, &file)).await?;
        if let Some(parent) = target.parent() {
            tokio::fs::create_dir_all(parent).await?;
        }
        tokio::fs::rename(&file, &target).await?;
        moved.insert(file, target);
    }
    let root = source.to_owned();
    let mut directories: Vec<PathBuf> = tokio::task::spawn_blocking(move || {
        walkdir::WalkDir::new(&root)
            .into_iter()
            .filter_map(|entry| entry.ok())
            .filter(|entry| entry.file_type().is_dir())
            .map(|entry| entry.into_path())
            .collect()
    })
    .await?;
    directories.sort_by_key(|directory| std::cmp::Reverse(directory.components().count()));
    for directory in directories {
        tokio::fs::remove_dir(&directory).await?;
    }
    Ok(moved)
}

async fn move_unit(unit: &Unit) -> Result<Vec<(Uuid, Uuid, String, String)>> {
    let (_, destination) = unit.target.as_ref().context("Migration target missing")?;
    let present = tokio::fs::try_exists(&unit.source).await?;
    let occupied = tokio::fs::try_exists(destination).await?;
    let moved = if !present {
        HashMap::new()
    } else if occupied && unit.source.is_dir() {
        merge(&unit.source, destination).await?
    } else if occupied {
        let target = free_name(destination.clone()).await?;
        tokio::fs::rename(&unit.source, &target).await?;
        HashMap::from([(unit.source.clone(), target)])
    } else {
        tokio::fs::rename(&unit.source, destination).await?;
        HashMap::new()
    };
    unit.files
        .iter()
        .map(|(file, item, path)| {
            let path = PathBuf::from(path);
            let target = moved
                .get(&path)
                .cloned()
                .unwrap_or_else(|| relocated(&unit.source, destination, &path));
            Ok((
                *file,
                *item,
                path.to_str().context("Unsupported path")?.to_owned(),
                target.to_str().context("Unsupported path")?.to_owned(),
            ))
        })
        .collect()
}

pub(crate) async fn run(state: &AppState, id: Uuid) -> Result<()> {
    let outcome = perform(state, id).await;
    if let Err(error) = &outcome {
        tracing::warn!(error_code = "library_migration_failed", cause = %error, "Library migration stopped");
        sqlx::query("UPDATE library_migrations SET state='failed',error_code='library_migration_failed',updated_at=now() WHERE id=$1")
            .bind(id)
            .execute(&state.db)
            .await?;
    }
    Ok(())
}

async fn perform(state: &AppState, id: Uuid) -> Result<()> {
    let (library, requested, current): (Uuid, Vec<Uuid>, String) =
        sqlx::query_as("SELECT library_id,sources,state FROM library_migrations WHERE id=$1")
            .bind(id)
            .fetch_one(&state.db)
            .await?;
    if matches!(current.as_str(), "done" | "failed") {
        return Ok(());
    }
    let mut connection = state.db.acquire().await?;
    let targets = targets(&mut connection, library)
        .await
        .map_err(|error| anyhow::anyhow!(error.1))?;
    let mut sources = Vec::with_capacity(requested.len());
    for source in &requested {
        let protected: bool = sqlx::query_scalar("SELECT protected FROM libraries WHERE id=$1")
            .bind(source)
            .fetch_one(&mut *connection)
            .await?;
        sources.push(Source {
            id: *source,
            protected,
        });
    }
    drop(connection);
    let units = plan(state, &targets, &sources).await?;
    let skipped = units.iter().filter(|unit| unit.skipped.is_some()).count() as i32;
    sqlx::query("UPDATE library_migrations SET state='moving',total=GREATEST(total,$2),skipped=$3,updated_at=now() WHERE id=$1")
        .bind(id)
        .bind(units.len() as i32)
        .bind(skipped)
        .execute(&state.db)
        .await?;
    for unit in units.iter().filter(|unit| unit.skipped.is_none()) {
        let files = match move_unit(unit).await {
            Ok(files) => files,
            Err(error)
                if error
                    .downcast_ref::<std::io::Error>()
                    .is_some_and(|error| error.kind() == std::io::ErrorKind::CrossesDevices) =>
            {
                tracing::warn!(migration_id=%id, error_code = "different_mount", "Title left in place because its folders are on different mounts");
                sqlx::query(
                    "UPDATE library_migrations SET skipped=skipped+1,updated_at=now() WHERE id=$1",
                )
                .bind(id)
                .execute(&state.db)
                .await?;
                continue;
            }
            Err(error) => return Err(error),
        };
        let (library_id, _) = unit.target.as_ref().context("Migration target missing")?;
        let mut tx = state.db.begin().await?;
        for (file, item, source, destination) in &files {
            sqlx::query("INSERT INTO library_migration_files(migration_id,file_id,item_id,source,destination,library_id) VALUES($1,$2,$3,$4,$5,$6) ON CONFLICT DO NOTHING")
                .bind(id)
                .bind(file)
                .bind(item)
                .bind(source)
                .bind(destination)
                .bind(library_id)
                .execute(&mut *tx)
                .await?;
        }
        sqlx::query(
            "UPDATE playback_sessions SET cancelled=true WHERE file_id=ANY($1) AND NOT cancelled",
        )
        .bind(files.iter().map(|(file, ..)| *file).collect::<Vec<_>>())
        .execute(&mut *tx)
        .await?;
        sqlx::query("UPDATE library_migrations SET moved=moved+1,updated_at=now() WHERE id=$1")
            .bind(id)
            .execute(&mut *tx)
            .await?;
        tx.commit().await?;
        tracing::info!(migration_id=%id, source_library=%unit.source_library, "Title moved into standard folders");
    }
    sqlx::query("UPDATE library_migrations SET state='cataloging',updated_at=now() WHERE id=$1")
        .bind(id)
        .execute(&state.db)
        .await?;
    for target in [Some(targets.public), targets.private]
        .into_iter()
        .flatten()
    {
        jobs::scan_library(state, target).await?;
    }
    carry::user_data(state, id, &sources, &targets).await?;
    carry::retire_sources(state, id, &sources, &targets).await?;
    sqlx::query("UPDATE library_migrations SET state='done',updated_at=now() WHERE id=$1")
        .bind(id)
        .execute(&state.db)
        .await?;
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    fn folder(path: &str) -> Folder {
        Folder {
            id: Uuid::nil(),
            library_id: Uuid::nil(),
            kind: "movie".into(),
            path: path.into(),
            available: true,
            section: None,
            root: None,
        }
    }

    #[test]
    fn titles_move_as_whole_folders_and_loose_files_alone() {
        let movies = folder("/old/Movies 4K");
        assert_eq!(
            unit_path(&movies, Path::new("/old/Movies 4K/Alien (1979)/Alien.mkv")),
            PathBuf::from("/old/Movies 4K/Alien (1979)")
        );
        assert_eq!(
            unit_path(
                &movies,
                Path::new("/old/Movies 4K/Alien (1979)/Extras/x.mkv")
            ),
            PathBuf::from("/old/Movies 4K/Alien (1979)")
        );
        assert_eq!(
            unit_path(&movies, Path::new("/old/Movies 4K/loose.mkv")),
            PathBuf::from("/old/Movies 4K/loose.mkv")
        );
        assert_eq!(
            relocated(
                Path::new("/old/Movies 4K/Alien (1979)"),
                Path::new("/new/Movies/TV/Alien (1979)"),
                Path::new("/old/Movies 4K/Alien (1979)/Extras/x.mkv")
            ),
            PathBuf::from("/new/Movies/TV/Alien (1979)/Extras/x.mkv")
        );
    }
}
