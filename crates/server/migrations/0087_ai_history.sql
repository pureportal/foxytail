CREATE TABLE ai_runs (
    id uuid PRIMARY KEY,
    task text NOT NULL CHECK (task IN ('import_identity','release_names','book_explain','book_translate','book_recap','book_chapter','book_question','connection_test')),
    title text NOT NULL CHECK (length(title) BETWEEN 1 AND 300),
    request_id uuid REFERENCES requests(id) ON DELETE SET NULL,
    book_id uuid REFERENCES items(id) ON DELETE SET NULL,
    subject_id uuid,
    evidence_hash text,
    state text NOT NULL DEFAULT 'running' CHECK (state IN ('running','answered','failed','waiting')),
    result text CHECK (result IN ('imported','rejected','review','names_found','nothing_found','answered','passed')),
    summary text CHECK (length(summary) <= 1000),
    provider text,
    model text,
    attempts jsonb NOT NULL DEFAULT '[]' CHECK (jsonb_typeof(attempts)='array'),
    sources jsonb NOT NULL DEFAULT '[]' CHECK (jsonb_typeof(sources)='array'),
    created_at timestamptz NOT NULL DEFAULT now(),
    finished_at timestamptz
);
CREATE INDEX ai_runs_recent ON ai_runs(created_at DESC, id DESC);
CREATE INDEX ai_runs_evidence ON ai_runs(task, subject_id, evidence_hash) WHERE state='answered';
CREATE INDEX ai_runs_request ON ai_runs(request_id, created_at DESC) WHERE request_id IS NOT NULL;

INSERT INTO ai_runs(id,task,title,request_id,subject_id,evidence_hash,state,result,summary,provider,model,attempts,created_at,finished_at)
SELECT id,'import_identity',title,request_id,subject_id,evidence_hash,'answered',outcome,reason,provider,model,jsonb_build_array(jsonb_build_object('provider',provider,'model',model,'status','answered','duration_ms',0)),created_at,created_at FROM ai_activity;
DROP TABLE ai_activity;

ALTER TABLE ai_connections DROP CONSTRAINT ai_connections_provider_check;
ALTER TABLE ai_connections DROP CONSTRAINT ai_connections_check;
ALTER TABLE ai_connections ADD CONSTRAINT ai_connections_provider_check CHECK (provider IN ('openai','anthropic','openrouter','codex','claude_code','copilot'));
ALTER TABLE ai_connections ADD CONSTRAINT ai_connections_secret_check CHECK (
    CASE provider
        WHEN 'openai' THEN encrypted_secret IS NOT NULL
        WHEN 'anthropic' THEN encrypted_secret IS NOT NULL
        WHEN 'openrouter' THEN state<>'ready' OR encrypted_secret IS NOT NULL
        ELSE encrypted_secret IS NULL
    END
);
ALTER TABLE ai_connections ADD COLUMN encrypted_verifier text;
ALTER TABLE ai_connections ADD COLUMN sign_in_state text;
CREATE UNIQUE INDEX ai_connections_sign_in_state ON ai_connections(sign_in_state) WHERE sign_in_state IS NOT NULL;

ALTER TABLE requests ADD COLUMN search_names text[] NOT NULL DEFAULT '{}' CHECK (cardinality(search_names) <= 8);
ALTER TABLE release_searches ADD COLUMN queries text[] NOT NULL DEFAULT '{}' CHECK (cardinality(queries) <= 12);

ALTER TABLE book_assistance DROP COLUMN answer;
ALTER TABLE book_assistance ADD COLUMN answer jsonb CHECK (answer IS NULL OR (jsonb_typeof(answer)='object' AND length(answer::text) <= 40000));
DELETE FROM book_assistance WHERE state='done';

ALTER TABLE jobs DROP COLUMN workload;
ALTER TABLE jobs ADD COLUMN workload text GENERATED ALWAYS AS (
    CASE
        WHEN kind='transcode' THEN 'playback'
        WHEN kind IN ('reconcile','download_submit') THEN 'control'
        WHEN kind='artwork_repair' OR (kind='provider_operation' AND payload->>'workload'='artwork') THEN 'artwork'
        WHEN kind IN ('provider_operation','release_search','automatic_acquire') THEN 'provider'
        WHEN kind IN ('artwork_maintenance','release_history_maintenance') THEN 'maintenance'
        WHEN kind IN ('ai_import_review','ai_release_names') THEN 'assistant'
        ELSE 'library'
    END
) STORED;
CREATE INDEX jobs_workload_ready ON jobs(workload,available_at,created_at,id) WHERE state IN ('queued','running');
CREATE INDEX jobs_workload_expired ON jobs(workload,lease_until,id) WHERE state='running';
