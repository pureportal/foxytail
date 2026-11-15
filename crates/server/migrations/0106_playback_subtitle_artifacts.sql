ALTER TABLE playback_artifacts ADD COLUMN kind text NOT NULL DEFAULT 'media' CHECK (kind IN ('media','subtitles'));
ALTER TABLE playback_artifacts ALTER COLUMN kind DROP DEFAULT;
ALTER TABLE playback_sessions ADD COLUMN subtitle_artifact_id uuid REFERENCES playback_artifacts(id) ON DELETE SET NULL;
CREATE INDEX playback_subtitle_artifact_consumers ON playback_sessions(subtitle_artifact_id,expires_at) WHERE NOT cancelled;

CREATE TEMPORARY TABLE captioned_playback_artifacts ON COMMIT DROP AS
SELECT DISTINCT artifact_id AS id FROM playback_sessions
WHERE artifact_id IS NOT NULL
  AND (subtitle_file_id IS NOT NULL OR (plan->>'subtitle_track' IS NOT NULL AND plan->>'subtitle_burn_in' IS DISTINCT FROM 'true'));
UPDATE playback_sessions SET cancelled=true WHERE artifact_id IN (SELECT id FROM captioned_playback_artifacts);
DELETE FROM jobs WHERE kind='transcode' AND payload->>'artifact_id' IN (SELECT id::text FROM captioned_playback_artifacts);
DELETE FROM playback_artifacts WHERE id IN (SELECT id FROM captioned_playback_artifacts);

ALTER TABLE jobs DROP COLUMN workload;
ALTER TABLE jobs ADD COLUMN workload text GENERATED ALWAYS AS (
    CASE
        WHEN kind='transcode' AND payload->>'workload'='subtitles' THEN 'subtitles'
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
