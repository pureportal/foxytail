WITH downloads AS (
    SELECT
        count(*) FILTER (WHERE a.status IN ('submitting','submitted','queued','submission_unknown','retry_unknown')) AS downloads_queued,
        count(*) FILTER (WHERE a.status='downloading') AS downloads_active,
        count(*) FILTER (WHERE a.status='paused') AS downloads_paused,
        count(*) FILTER (WHERE a.status='post_processing') AS downloads_processing,
        count(*) FILTER (WHERE a.status='needs_attention' AND a.details->>'status'='Failed') AS downloads_failed,
        count(*) FILTER (WHERE a.status='needs_attention') AS downloads_attention,
        count(*) FILTER (WHERE a.status='missing') AS downloads_missing,
        count(*) FILTER (WHERE a.status IN ('submitting','submitted','queued','downloading','post_processing','submission_unknown','retry_unknown') AND a.last_seen_at<now()-interval '5 minutes') AS downloads_stale,
        count(*) FILTER (WHERE a.status IN ('validating','importing')) AS imports_pending,
        count(*) FILTER (WHERE a.status='needs_attention' AND a.details->>'status'='Completed') AS imports_attention
    FROM acquisitions a JOIN requests r ON r.id=a.request_id
    WHERE r.status NOT IN ('available','cancelled','rejected') AND a.status NOT IN ('imported','available','cancelled')
), history AS (
    SELECT
        count(*) FILTER (WHERE reason='download_completed') AS download_completions_24h,
        count(*) FILTER (WHERE reason='download_failed') AS download_failures_24h
    FROM request_history
    WHERE created_at>=now()-interval '24 hours' AND reason IN ('download_completed','download_failed')
), work AS (
    SELECT
        count(*) FILTER (WHERE state='queued' AND available_at<=now()) AS jobs_queued,
        count(*) FILTER (WHERE state='running') AS jobs_running,
        count(*) FILTER (WHERE state='failed') AS jobs_failed,
        count(*) FILTER (WHERE (state='running' AND lease_until<now()-interval '1 minute') OR (state='queued' AND available_at<now()-interval '10 minutes')) AS jobs_stalled,
        count(*) FILTER (WHERE state IN ('queued','running') AND error_code IS NOT NULL) AS jobs_retrying,
        count(*) FILTER (WHERE state='failed' AND kind='scan') AS scans_failed,
        count(*) FILTER (WHERE state='failed' AND kind='transcode') AS transcodes_failed,
        count(*) FILTER (WHERE kind='reconcile' AND error_code IS NOT NULL AND state IN ('queued','running','failed') AND EXISTS (SELECT 1 FROM integrations i WHERE i.id::text=jobs.payload->>'integration_id' AND i.enabled)) AS downloader_sync_failures
    FROM jobs WHERE state IN ('queued','running','failed')
), folders AS (
    SELECT count(*) AS library_folders_unavailable FROM library_folders WHERE NOT available
)
SELECT downloads.*,history.*,work.*,folders.* FROM downloads,history,work,folders
