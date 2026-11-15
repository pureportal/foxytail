ALTER TABLE artwork_blobs DROP CONSTRAINT artwork_blobs_bytes_check;
ALTER TABLE artwork_blobs ADD CONSTRAINT artwork_blobs_bytes_check CHECK (bytes BETWEEN 1 AND 2097152);
ALTER TABLE artwork_blobs DROP CONSTRAINT artwork_blobs_width_check;
ALTER TABLE artwork_blobs ADD CONSTRAINT artwork_blobs_width_check CHECK (width BETWEEN 1 AND 1920);
ALTER TABLE artwork_blobs DROP CONSTRAINT artwork_blobs_height_check;
ALTER TABLE artwork_blobs ADD CONSTRAINT artwork_blobs_height_check CHECK (height BETWEEN 1 AND 1080);

UPDATE artwork_links a
SET refreshed_at = '-infinity', refresh_attempted_at = NULL
FROM artwork_selections s
WHERE s.target_kind = a.target_kind
    AND s.target_id = a.target_id
    AND s.mode = 'provider'
    AND a.backdrop_fingerprint IS NOT NULL;

INSERT INTO jobs(id, kind, payload, idempotency_key)
VALUES (gen_random_uuid(), 'artwork_refresh', '{}', 'artwork-refresh')
ON CONFLICT (idempotency_key) DO UPDATE SET
    state = CASE WHEN jobs.state IN ('done', 'failed') THEN 'queued' ELSE jobs.state END,
    attempts = CASE WHEN jobs.state IN ('done', 'failed') THEN 0 ELSE jobs.attempts END,
    available_at = now(),
    reschedule_requested = jobs.state = 'running';
