CREATE INDEX music_release_groups_external ON music_release_groups(external_id,library_id) WHERE external_id IS NOT NULL;

INSERT INTO jobs(id,kind,payload,idempotency_key)
SELECT gen_random_uuid(),'request_coverage',jsonb_build_object('library_id',id),'request-coverage:'||id::text
FROM libraries WHERE kind='music' AND NOT protected
ON CONFLICT(idempotency_key) DO UPDATE SET
  state=CASE WHEN jobs.state IN ('done','failed') THEN 'queued' ELSE jobs.state END,
  attempts=CASE WHEN jobs.state IN ('done','failed') THEN 0 ELSE jobs.attempts END,
  reschedule_requested=jobs.state='running',
  available_at=now();
