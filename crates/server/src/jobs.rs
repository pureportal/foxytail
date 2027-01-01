use crate::{AppState, auth, error::ApiResult};
use anyhow::{Context, Result, ensure};
use axum::{
    Json,
    extract::{Query, State},
    http::HeaderMap,
};
use futures_util::{StreamExt, TryStreamExt, stream};
use pureportal_api::cursor::Page;
use serde_json::{Value, json};
use sha2::{Digest, Sha256};
use std::{
    path::{Path, PathBuf},
    time::Duration,
};
use tokio::io::AsyncReadExt;
use uuid::Uuid;

pub async fn safe_path(root: &Path, path: &Path) -> Result<PathBuf> {
    reject_symlinks(
        path.ancestors()
            .filter(|ancestor| !ancestor.as_os_str().is_empty())
            .map(Path::to_owned)
            .collect(),
    )
    .await?;
    let (root, candidate) =
        tokio::try_join!(tokio::fs::canonicalize(root), tokio::fs::canonicalize(path))?;
    ensure!(
        candidate.starts_with(&root),
        "Path outside configured storage"
    );
    let mut cursor = root.clone();
    let mut descendants = Vec::new();
    for part in candidate.strip_prefix(&root)?.components() {
        cursor.push(part);
        descendants.push(cursor.clone());
    }
    reject_symlinks(descendants).await?;
    ensure!(
        !tokio::fs::symlink_metadata(path)
            .await?
            .file_type()
            .is_symlink(),
        "Symbolic links are forbidden"
    );
    Ok(candidate)
}

async fn reject_symlinks(paths: Vec<PathBuf>) -> Result<()> {
    stream::iter(paths)
        .map(|path| async move {
            ensure!(
                !tokio::fs::symlink_metadata(path)
                    .await?
                    .file_type()
                    .is_symlink(),
                "Symbolic links are forbidden"
            );
            Ok::<_, anyhow::Error>(())
        })
        .buffer_unordered(8)
        .try_collect::<Vec<_>>()
        .await?;
    Ok(())
}
pub async fn fingerprint(path: &Path) -> Result<String> {
    let (mut file, snapshot) = crate::media::file_revision::open(path).await?;
    let mut hash = Sha256::new();
    let mut buffer = vec![0u8; 128 * 1024];
    loop {
        let n = file.read(&mut buffer).await?;
        if n == 0 {
            break;
        }
        hash.update(&buffer[..n]);
    }
    ensure!(
        crate::media::file_revision::from_file(&file).await? == snapshot,
        "File changed while hashing"
    );
    Ok(hex::encode(hash.finalize()))
}
pub async fn enqueue(state: &AppState, kind: &str, payload: Value, key: String) -> ApiResult<Uuid> {
    let mut connection = state.db.acquire().await?;
    Ok(enqueue_in(&mut connection, kind, payload, key).await?)
}
pub(crate) async fn enqueue_in(
    connection: &mut sqlx::PgConnection,
    kind: &str,
    payload: Value,
    key: String,
) -> Result<Uuid, sqlx::Error> {
    sqlx::query_scalar("INSERT INTO jobs(id,kind,payload,idempotency_key) VALUES($1,$2,$3,$4) ON CONFLICT(idempotency_key) DO UPDATE SET state=CASE WHEN jobs.state IN ('done','failed') THEN 'queued' ELSE jobs.state END,attempts=CASE WHEN jobs.state IN ('done','failed') THEN 0 ELSE jobs.attempts END,available_at=now(),payload=EXCLUDED.payload,reschedule_requested=jobs.state='running' RETURNING id").bind(Uuid::new_v4()).bind(kind).bind(payload).bind(key).fetch_one(connection).await
}
#[utoipa::path(
    get,
    path = "/worker-jobs",
    operation_id = "list_worker_jobs",
    tag = "worker-jobs",
    summary = "List background work",
    description = "Lists the server's recent background work, such as scans, imports and transcodes, with their state.",
    params(crate::api::Pagination),
    responses((status = 200, description = "OK", body = Page<crate::api::models::WorkerJob>)),
    extensions(("x-pureportal" = json!({"mcp": "catalog", "area": "server", "synonyms": ["tasks", "queue", "activity"]})))
)]
pub async fn list(
    State(state): State<AppState>,
    headers: HeaderMap,
    Query(page): Query<crate::api::Pagination>,
) -> ApiResult<Json<Page<crate::api::models::WorkerJob>>> {
    let identity = auth::authenticate(&state, &headers).await?;
    identity.require_admin()?;
    let sql = format!(
        "SELECT jsonb_build_object('id',j.id,'kind',j.kind,'state',j.state,'attempts',j.attempts,'error_code',j.error_code) FROM jobs j LEFT JOIN import_journal ij ON ij.id::text=j.payload->>'import_id' LEFT JOIN playback_sessions ps ON ps.id::text=j.payload->>'session_id' LEFT JOIN media_files f ON f.id=ps.file_id LEFT JOIN items i ON i.id=f.item_id LEFT JOIN libraries l ON l.id::text=COALESCE(j.payload->>'library_id',ij.library_id::text,i.library_id::text) WHERE (l.id IS NOT NULL AND {}) OR (j.kind='provider_operation' AND EXISTS(SELECT 1 FROM provider_operations o WHERE o.id::text=j.payload->>'operation_id' AND o.profile_id=$2 AND o.session_id=$4 AND (o.item_id IS NULL OR EXISTS(SELECT 1 FROM items oi JOIN libraries ol ON ol.id=oi.library_id WHERE oi.id=o.item_id AND (NOT ol.protected OR $3))) AND (o.request_id IS NULL OR EXISTS(SELECT 1 FROM requests r WHERE r.id=o.request_id AND (NOT r.protected OR ($3 AND r.profile_id=$2)))) AND (o.artwork_id IS NULL OR EXISTS(SELECT 1 FROM artwork_selections art JOIN libraries al ON al.id=art.library_id WHERE art.target_kind=o.artwork_kind AND art.target_id=o.artwork_id AND (NOT al.protected OR $3))))) OR (j.kind='download_submit' AND EXISTS(SELECT 1 FROM acquisitions a JOIN requests r ON r.id=a.request_id WHERE a.id::text=j.payload->>'acquisition_id' AND (NOT r.protected OR ($3 AND r.profile_id=$2)))) OR (j.kind='release_search' AND EXISTS(SELECT 1 FROM requests r WHERE r.id::text=j.payload->>'request_id' AND (NOT r.protected OR ($3 AND r.profile_id=$2)))) OR (j.kind='reconcile' AND $1) ORDER BY j.created_at DESC LIMIT 100",
        crate::catalog::ACCESS
    );
    let Json(items) = crate::api::response(json!(
        sqlx::query_scalar::<_, Value>(sqlx::AssertSqlSafe(sql.as_str()))
            .bind(identity.admin)
            .bind(identity.profile_id)
            .bind(identity.unlocked)
            .bind(identity.session_id)
            .fetch_all(&state.db)
            .await?
    ))?;
    Ok(Json(
        page.apply(items, |job: &crate::api::models::WorkerJob| job.id)?,
    ))
}
#[derive(Debug)]
pub(crate) struct InvalidMedia;
impl std::fmt::Display for InvalidMedia {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.write_str("Media rejected by probe")
    }
}
impl std::error::Error for InvalidMedia {}

pub async fn probe(state: &AppState, path: &Path) -> Result<Value> {
    let mut command = tokio::process::Command::new(&state.config.ffprobe);
    command
        .kill_on_drop(true)
        .args([
            "-v",
            "error",
            "-show_format",
            "-show_streams",
            "-show_chapters",
            "-of",
            "json",
        ])
        .args(crate::media::input::ARGUMENTS)
        .arg(path);
    let mut child = command
        .stdout(std::process::Stdio::piped())
        .stderr(std::process::Stdio::null())
        .spawn()?;
    let stdout = child.stdout.take().context("Probe output unavailable")?;
    let output = tokio::time::timeout(Duration::from_secs(120), async {
        let mut bytes = Vec::new();
        stdout
            .take(2 * 1024 * 1024 + 1)
            .read_to_end(&mut bytes)
            .await?;
        if bytes.len() > 2 * 1024 * 1024 {
            child.kill().await?;
            return Err(InvalidMedia.into());
        }
        let status = child.wait().await?;
        if status.code() == Some(1) {
            return Err(InvalidMedia.into());
        }
        ensure!(status.success(), "Media probing failed");
        Ok::<_, anyhow::Error>(bytes)
    })
    .await??;
    Ok(serde_json::from_slice(&output).map_err(|_| InvalidMedia)?)
}
mod scan;
pub use scan::scan_library;
mod worker;
use worker::run_workload;
pub use worker::{Workload, run_one};

pub async fn run(state: AppState) -> Result<()> {
    crate::integrations::indexer::maintenance::schedule(&state).await?;
    crate::requests::recovery::schedule(&state).await?;
    crate::integrations::schedule_reconcile(&state).await?;
    crate::integrations::download_cleanup::schedule(&state).await?;
    crate::catalog::removal::schedule(&state).await?;
    let monitors: Vec<Uuid> = sqlx::query_scalar("SELECT m.request_id FROM request_search_monitors m JOIN requests r ON r.id=m.request_id WHERE m.enabled AND r.status='monitoring'").fetch_all(&state.db).await?;
    for id in monitors {
        enqueue(
            &state,
            "release_search",
            json!({"request_id":id}),
            format!("release_search:{id}"),
        )
        .await
        .map_err(|_| anyhow::anyhow!("Search scheduling failed"))?;
    }
    tokio::try_join!(
        run_workload(&state, Workload::Playback),
        run_workload(&state, Workload::Subtitles),
        run_workload(&state, Workload::Control),
        run_workload(&state, Workload::Provider),
        run_workload(&state, Workload::Artwork),
        run_workload(&state, Workload::Library),
        run_workload(&state, Workload::Maintenance),
        run_workload(&state, Workload::Assistant),
        run_workload(&state, Workload::Analysis),
        run_workload(&state, Workload::Recovery),
        crate::catalog::schedule::run(&state),
        crate::balance::schedule(&state),
        crate::catalog::watch::run(&state),
        crate::playback::cache::run(&state),
        crate::artwork::maintenance::run(&state),
        crate::pairing::history::run(&state),
        crate::ai::history::run(&state),
        crate::ai::sign_in::run(&state),
        crate::books::assistant::run(&state),
        crate::acquisition_import::autopilot::schedule(&state),
        crate::downloader::run(&state),
        crate::webhooks::run(&state),
        crate::notifications::push::run(&state)
    )?;
    Ok(())
}
