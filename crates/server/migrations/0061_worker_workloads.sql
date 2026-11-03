UPDATE jobs j SET payload=j.payload || jsonb_build_object('workload',CASE WHEN o.operation='artwork' THEN 'artwork' ELSE 'provider' END)
FROM provider_operations o WHERE j.kind='provider_operation' AND j.payload->>'operation_id'=o.id::text AND jsonb_typeof(j.payload)='object';

ALTER TABLE jobs ADD COLUMN workload text GENERATED ALWAYS AS (
    CASE
        WHEN kind='transcode' THEN 'playback'
        WHEN kind IN ('reconcile','download_submit') THEN 'control'
        WHEN kind='artwork_repair' OR (kind='provider_operation' AND payload->>'workload'='artwork') THEN 'artwork'
        WHEN kind IN ('provider_operation','release_search','automatic_acquire') THEN 'provider'
        WHEN kind IN ('artwork_maintenance','release_history_maintenance') THEN 'maintenance'
        ELSE 'library'
    END
) STORED;

CREATE INDEX jobs_workload_ready ON jobs(workload,available_at,created_at,id) WHERE state IN ('queued','running');
CREATE INDEX jobs_workload_expired ON jobs(workload,lease_until,id) WHERE state='running';
