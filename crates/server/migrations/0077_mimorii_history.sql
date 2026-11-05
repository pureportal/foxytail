CREATE INDEX request_history_download_outcomes ON request_history(created_at)
WHERE reason IN ('download_completed','download_failed');
