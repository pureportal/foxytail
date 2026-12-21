use crate::{
    AppState, auth,
    error::{ApiError, ApiResult},
    jobs,
};
use anyhow::{Result, ensure};
use axum::{
    Json,
    extract::{Path as AxumPath, Query, State},
    http::{HeaderMap, StatusCode},
};
use pureportal_api::cursor::Page;
use serde::Deserialize;
use serde_json::{Value, json};
use std::path::Path;
use tokio::io::{AsyncReadExt, AsyncWriteExt};
use uuid::Uuid;

mod assets;

const COPY_BUFFER_BYTES: usize = 8 * 1024 * 1024;
const IMPORT: &str = "jsonb_build_object('id',j.id,'library_id',j.library_id,'state',j.state,'error_code',j.error_code)";

pub(crate) fn matches_kind(probe: &Value, kind: &str) -> bool {
    let Some(streams) = probe["streams"].as_array() else {
        return false;
    };
    let duration = probe["format"]["duration"]
        .as_str()
        .and_then(|duration| duration.parse::<f64>().ok())
        .is_some_and(|duration| duration.is_finite() && duration > 0.0);
    if !duration {
        return false;
    }
    let video = streams.iter().any(|s| {
        s["codec_type"] == "video"
            && s["disposition"]["attached_pic"] != 1
            && s["width"].as_u64().is_some_and(|width| width > 0)
            && s["height"].as_u64().is_some_and(|height| height > 0)
            && s["codec_name"]
                .as_str()
                .is_some_and(|codec| codec != "unknown")
    });
    if kind == "music" {
        !video
            && streams.iter().any(|s| {
                s["codec_type"] == "audio"
                    && s["sample_rate"]
                        .as_str()
                        .and_then(|rate| rate.parse::<u32>().ok())
                        .is_some_and(|rate| rate > 0)
                    && s["channels"].as_u64().is_some_and(|channels| channels > 0)
                    && s["codec_name"]
                        .as_str()
                        .is_some_and(|codec| codec != "unknown")
            })
    } else {
        video
    }
}

pub(crate) async fn prepare_parent(root: &Path, directory: &Path) -> Result<()> {
    let root = jobs::safe_path(root, root).await?;
    let relative = directory.strip_prefix(&root)?;
    let mut current = root.clone();
    for component in relative.components() {
        ensure!(
            matches!(component, std::path::Component::Normal(_)),
            "Invalid import directory"
        );
        current.push(component);
        if !tokio::fs::try_exists(&current).await? {
            tokio::fs::create_dir(&current).await?;
        }
        let checked = jobs::safe_path(&root, &current).await?;
        ensure!(checked.is_dir(), "Import parent is not a directory");
    }
    Ok(())
}

#[utoipa::path(
    get,
    path = "/imports",
    operation_id = "list_imports",
    tag = "imports",
    summary = "List imports",
    description = "Lists imports of files into libraries with their state and errors, newest first. Administrators only.",
    params(crate::api::Pagination),
    responses((status = 200, description = "OK", body = Page<crate::api::models::Import>)),
    extensions(("x-pureportal" = json!({"mcp": "catalog", "area": "downloads", "synonyms": ["moving files", "import history"]})))
)]
pub async fn list(
    State(state): State<AppState>,
    headers: HeaderMap,
    Query(page): Query<crate::api::Pagination>,
) -> ApiResult<Json<Page<crate::api::models::Import>>> {
    let identity = auth::authenticate(&state, &headers).await?;
    identity.require_admin()?;
    let query = format!(
        "SELECT {IMPORT} FROM import_journal j JOIN libraries l ON l.id=j.library_id WHERE {} ORDER BY j.updated_at DESC LIMIT 100",
        crate::catalog::ACCESS
    );
    let Json(items) = crate::api::response(json!(
        sqlx::query_scalar::<_, Value>(sqlx::AssertSqlSafe(query))
            .bind(identity.age_limit)
            .bind(identity.profile_id)
            .bind(identity.unlocked)
            .fetch_all(&state.db)
            .await?
    ))?;
    Ok(Json(
        page.apply(items, |import: &crate::api::models::Import| import.id)?,
    ))
}
#[derive(Deserialize, utoipa::ToSchema)]
#[schema(rename_all = "camelCase")]
pub struct ImportInput {
    library_id: Uuid,
    folder_id: Option<Uuid>,
    #[schema(max_length = 4096)]
    source: String,
}
#[utoipa::path(
    post,
    path = "/imports",
    operation_id = "create_import",
    tag = "imports",
    summary = "Import files into a library",
    description = "Moves or copies files from a folder on the server into a library. Administrators with approved settings access only.",
    request_body = ImportInput,
    responses((status = 201, description = "Created", body = crate::api::models::Id)),
    extensions(("x-pureportal" = json!({"mcp": "catalog", "area": "downloads", "synonyms": ["add files", "move into library"]})))
)]
pub async fn create(
    State(state): State<AppState>,
    headers: HeaderMap,
    Json(input): Json<ImportInput>,
) -> ApiResult<axum::response::Response> {
    let identity = auth::authenticate(&state, &headers).await?;
    identity.require_admin()?;
    let protected: bool = sqlx::query_scalar("SELECT protected FROM libraries WHERE id=$1")
        .bind(input.library_id)
        .fetch_one(&state.db)
        .await?;
    if protected && !identity.unlocked {
        return Err(ApiError(StatusCode::NOT_FOUND, "unavailable"));
    }
    let source = jobs::safe_path(&state.config.data_root, Path::new(&input.source))
        .await
        .map_err(|_| ApiError(StatusCode::BAD_REQUEST, "invalid_import_path"))?;
    if !source.is_file() {
        return Err(ApiError(StatusCode::BAD_REQUEST, "media_file_required"));
    }
    let staging = jobs::safe_path(
        &state.config.data_root,
        &state.config.data_root.join("incoming"),
    )
    .await
    .map_err(|_| ApiError(StatusCode::BAD_REQUEST, "invalid_import_path"))?;
    if !source.starts_with(&staging) {
        return Err(ApiError(StatusCode::BAD_REQUEST, "invalid_import_path"));
    }
    let mut tx = state.db.begin().await?;
    crate::catalog::roots::lock(&state, &mut tx).await?;
    let folders = crate::catalog::folders::of_library(&mut tx, input.library_id).await?;
    let root = match input.folder_id {
        Some(folder) => folders.iter().find(|entry| entry.id == folder),
        None if folders.len() == 1 => folders.first(),
        None => None,
    }
    .filter(|folder| folder.available)
    .ok_or(ApiError(StatusCode::BAD_REQUEST, "library_folder_required"))?
    .path
    .clone();
    let roots: Vec<String> = sqlx::query_scalar("SELECT path FROM library_folders")
        .fetch_all(&mut *tx)
        .await?;
    if source.starts_with(state.config.downloads_directory())
        || roots.iter().any(|root| source.starts_with(root))
    {
        return Err(ApiError(StatusCode::BAD_REQUEST, "invalid_import_path"));
    }
    let filename = source
        .file_name()
        .ok_or(ApiError(StatusCode::BAD_REQUEST, "invalid_import_path"))?;
    let destination = Path::new(&root).join(filename);
    if source == destination {
        return Err(ApiError(StatusCode::BAD_REQUEST, "source_is_destination"));
    }
    let id:Uuid=sqlx::query_scalar("INSERT INTO import_journal(id,library_id,source,destination,state) VALUES($1,$2,$3,$4,'approved') ON CONFLICT(destination) DO UPDATE SET updated_at=now() WHERE import_journal.source=EXCLUDED.source AND import_journal.library_id=EXCLUDED.library_id RETURNING id").bind(Uuid::new_v4()).bind(input.library_id).bind(source.to_string_lossy().as_ref()).bind(destination.to_string_lossy().as_ref()).fetch_optional(&mut *tx).await?.ok_or(ApiError(StatusCode::CONFLICT,"destination_collision"))?;
    jobs::enqueue_in(
        &mut tx,
        "import",
        json!({"import_id":id}),
        format!("import:{id}"),
    )
    .await?;
    tx.commit().await?;
    Ok(crate::api::created(
        format!("/api/v1/imports/{id}"),
        crate::api::models::Id { id },
    ))
}
#[utoipa::path(
    post,
    path = "/imports/{id}/retry",
    operation_id = "retry_import",
    tag = "imports",
    summary = "Retry an import",
    description = "Runs a failed import again. Administrators only.",
    params(("id" = Uuid, Path)),
    responses((status = 200, description = "OK", body = crate::api::models::Import)),
    extensions(("x-pureportal" = json!({"mcp": "catalog", "area": "downloads", "synonyms": ["try again"]})))
)]
pub async fn retry(
    State(state): State<AppState>,
    headers: HeaderMap,
    AxumPath(id): AxumPath<Uuid>,
) -> ApiResult<Json<crate::api::models::Import>> {
    let identity = auth::authenticate(&state, &headers).await?;
    identity.require_admin()?;
    let query = format!(
        "SELECT j.acquisition_id FROM import_journal j JOIN libraries l ON l.id=j.library_id WHERE {} AND j.id=$4",
        crate::catalog::ACCESS
    );
    let acquisition: Option<Uuid> = sqlx::query_scalar(sqlx::AssertSqlSafe(query))
        .bind(identity.age_limit)
        .bind(identity.profile_id)
        .bind(identity.unlocked)
        .bind(id)
        .fetch_one(&state.db)
        .await?;
    if let Some(acquisition) = acquisition {
        let download: String = sqlx::query_scalar("SELECT a.download_id FROM acquisitions a JOIN requests r ON r.id=a.request_id WHERE a.id=$1 AND (NOT r.protected OR ($2 AND r.profile_id=$3))")
            .bind(acquisition).bind(identity.unlocked).bind(identity.profile_id).fetch_one(&state.db).await?;
        let download = Uuid::parse_str(&download)
            .map_err(|_| ApiError(StatusCode::CONFLICT, "download_not_ready"))?;
        crate::acquisition_import::schedule(&state, &identity, download, None).await?;
        return import(&state, id).await;
    }
    jobs::enqueue(
        &state,
        "import",
        json!({"import_id":id}),
        format!("import:{id}"),
    )
    .await?;
    import(&state, id).await
}

async fn import(state: &AppState, id: Uuid) -> ApiResult<Json<crate::api::models::Import>> {
    let query = format!("SELECT {IMPORT} FROM import_journal j WHERE j.id=$1");
    crate::api::response(
        sqlx::query_scalar::<_, Value>(sqlx::AssertSqlSafe(query))
            .bind(id)
            .fetch_one(&state.db)
            .await?,
    )
}
pub async fn run(state: &AppState, id: Uuid) -> Result<()> {
    let outcome = publish(state, id).await;
    if outcome.is_err() {
        sqlx::query("UPDATE import_journal SET state='failed',error_code='import_failed',updated_at=now() WHERE id=$1 AND state<>'published'")
            .bind(id).execute(&state.db).await?;
    }
    outcome
}

async fn publish(state: &AppState, id: Uuid) -> Result<()> {
    let library = copy_file(state, id).await?;
    publish_library(state, library).await?;
    let published: bool =
        sqlx::query_scalar("SELECT state='published' FROM import_journal WHERE id=$1")
            .bind(id)
            .fetch_one(&state.db)
            .await?;
    ensure!(published, "Import not cataloged");
    Ok(())
}

pub(crate) async fn copy_file(state: &AppState, id: Uuid) -> Result<Uuid> {
    let (source, destination, library, expected, asset_kind, media_import): (String, String, Uuid, Option<String>, String, Option<Uuid>) =
        sqlx::query_as(
            "SELECT source,destination,library_id,fingerprint,asset_kind,media_import_id FROM import_journal WHERE id=$1",
        )
        .bind(id)
        .fetch_one(&state.db)
        .await?;
    let folders = {
        let mut connection = state.db.acquire().await?;
        crate::catalog::folders::of_library(&mut connection, library).await?
    };
    let folder = crate::catalog::folders::containing(&folders, Path::new(&destination))
        .ok_or_else(|| anyhow::anyhow!("Destination outside library folders"))?;
    let (root, kind) = (folder.path.clone(), folder.kind.clone());
    let source = crate::catalog::roots::resolve_download(&state.config, Path::new(&source)).await?;
    let destination = Path::new(&destination);
    let root = jobs::safe_path(Path::new(&root), Path::new(&root)).await?;
    let parent = jobs::safe_path(
        &root,
        destination
            .parent()
            .ok_or_else(|| anyhow::anyhow!("Invalid destination"))?,
    )
    .await?;
    let asset = if asset_kind == "subtitle" {
        assets::caption_parent(state, id, media_import, &source, destination).await?;
        assets::Asset::Subtitle(
            crate::media::subtitles::codec(&source)
                .ok_or_else(|| anyhow::anyhow!("Unsupported subtitle"))?,
        )
    } else if asset_kind == "metadata" {
        assets::metadata_parent(state, id, media_import, &source, destination).await?;
        assets::Asset::Metadata
    } else {
        ensure!(asset_kind == "media", "Unsupported import asset");
        if crate::books::is_book_kind(&kind) {
            assets::Asset::Book(
                crate::books::format(&source)
                    .ok_or_else(|| anyhow::anyhow!("Unsupported book file"))?,
            )
        } else {
            ensure!(
                crate::media::supported_file(&source),
                "Unsupported media file"
            );
            assets::Asset::Media
        }
    };
    assets::validate(state, &source, &kind, asset).await?;
    let fingerprint = jobs::fingerprint(&source).await?;
    ensure!(
        expected
            .as_ref()
            .is_none_or(|expected| expected == &fingerprint),
        "Approved source changed"
    );
    sqlx::query(
        "UPDATE import_journal SET state='copying',fingerprint=$1,error_code=NULL,updated_at=now() WHERE id=$2",
    )
    .bind(&fingerprint)
    .bind(id)
    .execute(&state.db)
    .await?;
    if tokio::fs::try_exists(destination).await? {
        jobs::safe_path(&root, destination).await?;
        ensure!(
            jobs::fingerprint(destination).await? == fingerprint,
            "Destination collision"
        );
        assets::validate(state, destination, &kind, asset).await?;
    } else {
        let temp = parent.join(format!(".foxytail-{id}.partial"));
        if tokio::fs::try_exists(&temp).await? {
            tokio::fs::remove_file(&temp).await?;
        }
        let copied = async {
            let source_size = tokio::fs::metadata(&source).await?.len();
            let mut reader = tokio::io::BufReader::with_capacity(
                COPY_BUFFER_BYTES,
                tokio::fs::File::open(&source).await?.take(
                    source_size
                        .checked_add(1)
                        .ok_or_else(|| anyhow::anyhow!("Import size exceeds limit"))?,
                ),
            );
            let mut writer = tokio::fs::OpenOptions::new()
                .write(true)
                .create_new(true)
                .open(&temp)
                .await?;
            writer.set_max_buf_size(COPY_BUFFER_BYTES);
            let copied = tokio::io::copy_buf(&mut reader, &mut writer).await?;
            ensure!(copied == source_size, "Source changed during import");
            writer.flush().await?;
            writer.sync_all().await?;
            drop(writer);
            ensure!(
                jobs::fingerprint(&temp).await? == fingerprint
                    && jobs::fingerprint(&source).await? == fingerprint,
                "Source changed during import"
            );
            assets::validate(state, &temp, &kind, asset).await?;
            tokio::fs::hard_link(&temp, destination).await?;
            Ok::<_, anyhow::Error>(())
        }
        .await;
        let removed = tokio::fs::remove_file(&temp).await;
        copied?;
        if let Err(error) = removed
            && error.kind() != std::io::ErrorKind::NotFound
        {
            return Err(error.into());
        }
    }
    sqlx::query("UPDATE import_journal SET state='copied',updated_at=now() WHERE id=$1")
        .bind(id)
        .execute(&state.db)
        .await?;
    Ok(library)
}

pub(crate) async fn publish_library(state: &AppState, library: Uuid) -> Result<()> {
    jobs::scan_library(state, library).await?;
    sqlx::query("UPDATE import_journal j SET state='published',updated_at=now() WHERE j.library_id=$1 AND j.state='copied' AND j.asset_kind='media' AND EXISTS(SELECT 1 FROM media_files f JOIN items i ON i.id=f.item_id WHERE f.path=j.destination AND f.available AND f.fingerprint=j.fingerprint AND i.library_id=$1)").bind(library).execute(&state.db).await?;
    sqlx::query("UPDATE import_journal j SET state='published',updated_at=now() FROM import_journal parent WHERE j.library_id=$1 AND j.state='copied' AND j.asset_kind='subtitle' AND parent.id=j.media_import_id AND parent.state='published' AND EXISTS(SELECT 1 FROM media_subtitles s JOIN media_files f ON f.id=s.file_id WHERE f.path=parent.destination AND f.available AND s.path=j.destination AND s.available AND s.fingerprint=j.fingerprint AND s.metadata->>'selectable'='true')").bind(library).execute(&state.db).await?;
    let metadata:Vec<(Uuid,String,String)>=sqlx::query_as("SELECT j.id,j.destination,j.fingerprint FROM import_journal j JOIN import_journal parent ON parent.id=j.media_import_id AND parent.library_id=j.library_id WHERE j.library_id=$1 AND j.asset_kind='metadata' AND j.state='copied' AND parent.state='published'")
        .bind(library).fetch_all(&state.db).await?;
    let folders = {
        let mut connection = state.db.acquire().await?;
        crate::catalog::folders::of_library(&mut connection, library).await?
    };
    for (id, path, fingerprint) in metadata {
        let path = Path::new(&path);
        let kind = &crate::catalog::folders::containing(&folders, path)
            .ok_or_else(|| anyhow::anyhow!("Metadata outside library folders"))?
            .kind;
        assets::validate(state, path, kind, assets::Asset::Metadata).await?;
        ensure!(
            jobs::fingerprint(path).await? == fingerprint,
            "Approved metadata changed"
        );
        sqlx::query("UPDATE import_journal SET state='published',updated_at=now() WHERE id=$1 AND state='copied'").bind(id).execute(&state.db).await?;
    }
    Ok(())
}
