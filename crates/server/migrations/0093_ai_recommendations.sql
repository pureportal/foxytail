CREATE TABLE ai_recommendations (
    id uuid PRIMARY KEY,
    profile_id uuid NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
    cache_key text NOT NULL,
    input jsonb NOT NULL CHECK (jsonb_typeof(input)='object'),
    state text NOT NULL DEFAULT 'running' CHECK (state IN ('running','done','failed')),
    answer jsonb CHECK (answer IS NULL OR (jsonb_typeof(answer)='object' AND length(answer::text) <= 200000)),
    error_code text,
    created_at timestamptz NOT NULL DEFAULT now(),
    finished_at timestamptz
);
CREATE INDEX ai_recommendations_profile ON ai_recommendations(profile_id, created_at DESC);
CREATE INDEX ai_recommendations_cache ON ai_recommendations(profile_id, cache_key, created_at DESC);

ALTER TABLE ai_runs DROP CONSTRAINT ai_runs_task_check;
ALTER TABLE ai_runs ADD CONSTRAINT ai_runs_task_check CHECK (task IN ('import_identity','release_names','book_explain','book_translate','book_recap','book_chapter','book_question','recommendations','connection_test'));
