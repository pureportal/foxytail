use serde::Serialize;
use sqlx::PgPool;

#[derive(Serialize, sqlx::FromRow)]
#[serde(rename_all = "camelCase")]
pub(super) struct Operations {
    downloads_queued: i64,
    downloads_active: i64,
    downloads_paused: i64,
    downloads_processing: i64,
    downloads_failed: i64,
    downloads_attention: i64,
    downloads_missing: i64,
    downloads_stale: i64,
    imports_pending: i64,
    imports_attention: i64,
    download_completions_24h: i64,
    download_failures_24h: i64,
    jobs_queued: i64,
    jobs_running: i64,
    jobs_failed: i64,
    jobs_stalled: i64,
    jobs_retrying: i64,
    scans_failed: i64,
    transcodes_failed: i64,
    downloader_sync_failures: i64,
    library_folders_unavailable: i64,
}

impl Operations {
    pub(super) async fn collect(db: &PgPool) -> Result<Self, sqlx::Error> {
        sqlx::query_as(include_str!("operations.sql"))
            .fetch_one(db)
            .await
    }
}
