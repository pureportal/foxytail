use sqlx::PgConnection;
use uuid::Uuid;

const CONSECUTIVE_RETRIES: i64 = 3;

pub(crate) async fn after_download_failure(
    connection: &mut PgConnection,
    request: Uuid,
    acquisition: Uuid,
) -> Result<bool, sqlx::Error> {
    let eligible: bool = sqlx::query_scalar("SELECT EXISTS(SELECT 1 FROM automatic_acquisitions WHERE request_id=$1 AND acquisition_id=$2 AND state='dispatched') AND EXISTS(SELECT 1 FROM request_search_monitors m JOIN requests r ON r.id=m.request_id WHERE m.request_id=$1 AND m.enabled AND m.automatic_downloader_id IS NOT NULL AND (NOT r.protected OR r.profile_id=m.profile_id)) AND (SELECT count(*) FROM request_history h WHERE h.request_id=$1 AND h.reason='download_retry' AND h.id>coalesce((SELECT max(reset.id) FROM request_history reset WHERE reset.request_id=$1 AND (reset.status='needs_attention' OR reset.reason IN ('import_completed','episodes_pending','languages_pending'))),0))<$3")
        .bind(request)
        .bind(acquisition)
        .bind(CONSECUTIVE_RETRIES)
        .fetch_one(&mut *connection)
        .await?;
    if !eligible {
        return Ok(false);
    }
    crate::integrations::indexer::monitor::search_now(connection, request).await?;
    crate::requests::record_change(connection, request, "monitoring", Some("download_retry"))
        .await?;
    Ok(true)
}
