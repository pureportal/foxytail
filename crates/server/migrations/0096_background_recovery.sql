ALTER TABLE request_search_monitors ADD COLUMN miss_streak integer NOT NULL DEFAULT 0 CHECK (miss_streak >= 0);

CREATE TABLE request_recoveries (
    request_id uuid PRIMARY KEY REFERENCES requests(id) ON DELETE CASCADE,
    attempts integer NOT NULL DEFAULT 0 CHECK (attempts >= 0),
    next_attempt_at timestamptz NOT NULL,
    updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX request_recoveries_due ON request_recoveries(next_attempt_at);

ALTER TABLE ai_runs DROP CONSTRAINT ai_runs_task_check;
ALTER TABLE ai_runs ADD CONSTRAINT ai_runs_task_check CHECK (task IN ('import_identity','release_names','book_explain','book_translate','book_recap','book_chapter','book_question','recommendations','request_recovery','connection_test'));
ALTER TABLE ai_runs DROP CONSTRAINT ai_runs_result_check;
ALTER TABLE ai_runs ADD CONSTRAINT ai_runs_result_check CHECK (result IN ('imported','rejected','review','names_found','nothing_found','answered','passed','retried','waiting'));

ALTER TABLE jobs DROP COLUMN workload;
ALTER TABLE jobs ADD COLUMN workload text GENERATED ALWAYS AS (
    CASE
        WHEN kind='transcode' THEN 'playback'
        WHEN kind IN ('reconcile','download_submit','download_control') THEN 'control'
        WHEN kind='artwork_repair' OR (kind='provider_operation' AND payload->>'workload'='artwork') THEN 'artwork'
        WHEN kind IN ('provider_operation','release_search','automatic_acquire') THEN 'provider'
        WHEN kind IN ('artwork_maintenance','release_history_maintenance','request_recovery') THEN 'maintenance'
        WHEN kind IN ('ai_import_review','ai_release_names','ai_request_recovery') THEN 'assistant'
        ELSE 'library'
    END
) STORED;
CREATE INDEX jobs_workload_ready ON jobs(workload,available_at,created_at,id) WHERE state IN ('queued','running');
CREATE INDEX jobs_workload_expired ON jobs(workload,lease_until,id) WHERE state='running';

UPDATE jobs SET state='queued',attempts=5,available_at=now(),error_code=NULL
WHERE state='failed'
  AND kind NOT IN ('provider_operation','download_submit','automatic_acquire','transcode','reconcile')
  AND created_at>now()-interval '30 days';
