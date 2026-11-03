ALTER TABLE acquisitions DROP CONSTRAINT acquisitions_fingerprint_key;
ALTER TABLE acquisitions DROP CONSTRAINT acquisitions_nzo_id_key;
CREATE UNIQUE INDEX acquisitions_active_release ON acquisitions(request_id,integration_id,fingerprint) WHERE status NOT IN ('cancelled','needs_attention','missing');
CREATE UNIQUE INDEX acquisitions_service_job ON acquisitions(integration_id,nzo_id) WHERE nzo_id IS NOT NULL;
ALTER TABLE acquisitions ADD COLUMN last_seen_at timestamptz NOT NULL DEFAULT now();
CREATE INDEX acquisitions_pending ON acquisitions(integration_id,submitted_at) WHERE status IN ('submitting','submission_unknown','submitted','queued','paused','downloading','post_processing','retry_unknown');
