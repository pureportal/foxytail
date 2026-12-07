CREATE TABLE release_identity_checks (
    request_id uuid NOT NULL REFERENCES requests(id) ON DELETE CASCADE,
    title text NOT NULL CHECK (length(title) BETWEEN 1 AND 1000),
    verdict text NOT NULL CHECK (verdict IN ('same','different','unsure')),
    checked_at timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (request_id, title)
);

ALTER TABLE ai_runs DROP CONSTRAINT ai_runs_task_check;
ALTER TABLE ai_runs ADD CONSTRAINT ai_runs_task_check CHECK (task IN ('import_identity','release_names','release_identity','release_pick','book_explain','book_translate','book_recap','book_chapter','book_question','recommendations','request_recovery','connection_test'));

ALTER TABLE jobs DROP COLUMN workload;
ALTER TABLE jobs ADD COLUMN workload text GENERATED ALWAYS AS (
    CASE
        WHEN kind='transcode' AND payload->>'workload'='subtitles' THEN 'subtitles'
        WHEN kind='transcode' THEN 'playback'
        WHEN kind IN ('reconcile','download_submit','download_control') THEN 'control'
        WHEN kind='artwork_repair' OR (kind='provider_operation' AND payload->>'workload'='artwork') THEN 'artwork'
        WHEN kind IN ('provider_operation','release_search','automatic_acquire') THEN 'provider'
        WHEN kind IN ('artwork_maintenance','release_history_maintenance','request_recovery','download_cleanup') THEN 'maintenance'
        WHEN kind IN ('ai_import_review','ai_release_names','ai_release_identity','ai_request_recovery') THEN 'assistant'
        ELSE 'library'
    END
) STORED;
CREATE INDEX jobs_workload_ready ON jobs(workload,available_at,created_at,id) WHERE state IN ('queued','running');
CREATE INDEX jobs_workload_expired ON jobs(workload,lease_until,id) WHERE state='running';
