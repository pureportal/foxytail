CREATE TABLE media_segments (
    file_id uuid PRIMARY KEY REFERENCES media_files(id) ON DELETE CASCADE,
    fingerprint text NOT NULL,
    intro_start double precision,
    intro_end double precision,
    credits_start double precision,
    credits_end double precision,
    retry_at timestamptz,
    CHECK (num_nulls(intro_start,intro_end)<>1 AND (intro_start IS NULL OR (intro_start>=0 AND intro_end>intro_start))),
    CHECK (num_nulls(credits_start,credits_end)<>1 AND (credits_start IS NULL OR (credits_start>=0 AND credits_end>credits_start)))
);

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
        WHEN kind='segment_detection' THEN 'analysis'
        ELSE 'library'
    END
) STORED;
CREATE INDEX jobs_workload_ready ON jobs(workload,available_at,created_at,id) WHERE state IN ('queued','running');
CREATE INDEX jobs_workload_expired ON jobs(workload,lease_until,id) WHERE state='running';

INSERT INTO jobs(id,kind,payload,idempotency_key)
SELECT gen_random_uuid(),'segment_detection','{}','segment_detection'
WHERE EXISTS (SELECT 1 FROM tv_episode_items)
ON CONFLICT(idempotency_key) DO NOTHING;
