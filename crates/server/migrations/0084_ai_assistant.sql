CREATE TABLE ai_connections (
    id uuid PRIMARY KEY,
    provider text NOT NULL UNIQUE CHECK (provider IN ('openai','anthropic','codex','claude_code','copilot')),
    priority integer NOT NULL,
    state text NOT NULL CHECK (state IN ('signing_in','ready','failed')),
    encrypted_secret text,
    sign_in jsonb,
    encrypted_sign_in_code text,
    sign_in_owner uuid,
    sign_in_lease_until timestamptz,
    error_code text,
    paused_until timestamptz,
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now(),
    CHECK ((provider IN ('openai','anthropic')) = (encrypted_secret IS NOT NULL))
);
CREATE INDEX ai_connections_sign_in ON ai_connections(sign_in_lease_until) WHERE state='signing_in';

CREATE TABLE ai_settings (
    id boolean PRIMARY KEY DEFAULT true CHECK (id),
    autopilot boolean NOT NULL DEFAULT true
);
INSERT INTO ai_settings(id) VALUES (true);

CREATE TABLE ai_activity (
    id uuid PRIMARY KEY,
    task text NOT NULL CHECK (task IN ('import_identity')),
    subject_id uuid NOT NULL,
    evidence_hash text NOT NULL,
    request_id uuid REFERENCES requests(id) ON DELETE CASCADE,
    title text NOT NULL,
    outcome text NOT NULL CHECK (outcome IN ('imported','rejected','review')),
    provider text NOT NULL,
    model text,
    reason text NOT NULL CHECK (length(reason) <= 600),
    created_at timestamptz NOT NULL DEFAULT now(),
    UNIQUE (task, subject_id, evidence_hash)
);
CREATE INDEX ai_activity_recent ON ai_activity(created_at DESC, id);

ALTER TABLE jobs DROP COLUMN workload;
ALTER TABLE jobs ADD COLUMN workload text GENERATED ALWAYS AS (
    CASE
        WHEN kind='transcode' THEN 'playback'
        WHEN kind IN ('reconcile','download_submit') THEN 'control'
        WHEN kind='artwork_repair' OR (kind='provider_operation' AND payload->>'workload'='artwork') THEN 'artwork'
        WHEN kind IN ('provider_operation','release_search','automatic_acquire') THEN 'provider'
        WHEN kind IN ('artwork_maintenance','release_history_maintenance') THEN 'maintenance'
        WHEN kind='ai_import_review' THEN 'assistant'
        ELSE 'library'
    END
) STORED;
CREATE INDEX jobs_workload_ready ON jobs(workload,available_at,created_at,id) WHERE state IN ('queued','running');
CREATE INDEX jobs_workload_expired ON jobs(workload,lease_until,id) WHERE state='running';
