ALTER TABLE ai_settings ADD COLUMN selections jsonb NOT NULL DEFAULT '{}' CHECK (jsonb_typeof(selections)='object');

CREATE TABLE ai_credentials (
    provider text PRIMARY KEY CHECK (provider IN ('openai','anthropic','openrouter')),
    encrypted_api_key text,
    base_url text CHECK (length(base_url) BETWEEN 1 AND 2048),
    CHECK (encrypted_api_key IS NOT NULL OR base_url IS NOT NULL)
);

INSERT INTO ai_credentials(provider,encrypted_api_key)
SELECT provider,encrypted_secret FROM ai_connections
WHERE provider IN ('openai','anthropic','openrouter') AND state='ready' AND encrypted_secret IS NOT NULL;

WITH active AS (
    SELECT CASE provider WHEN 'claude_code' THEN 'claude' ELSE provider END AS provider,
        coalesce(model, CASE provider
            WHEN 'openai' THEN 'gpt-6.1-terra'
            WHEN 'anthropic' THEN 'claude-opus-5-5'
            WHEN 'openrouter' THEN 'openai/gpt-6.1-terra'
            WHEN 'claude_code' THEN 'sonnet'
            WHEN 'codex' THEN models[1]
        END) AS model
    FROM ai_connections
    WHERE state='ready'
    ORDER BY priority,created_at
    LIMIT 1
)
UPDATE ai_settings SET selections=jsonb_build_object('assistant',jsonb_build_object('provider',active.provider,'model',active.model,'effort','low','voice',NULL))
FROM active WHERE ai_settings.id AND active.model IS NOT NULL;

UPDATE ai_runs SET provider='claude' WHERE provider='claude_code';
UPDATE ai_runs SET attempts=(
    SELECT jsonb_agg(CASE WHEN attempt->>'provider'='claude_code' THEN jsonb_set(attempt,'{provider}','"claude"') ELSE attempt END ORDER BY position)
    FROM jsonb_array_elements(ai_runs.attempts) WITH ORDINALITY AS entries(attempt,position)
)
WHERE attempts @> '[{"provider":"claude_code"}]';
DELETE FROM ai_runs WHERE task='connection_test';
ALTER TABLE ai_runs DROP CONSTRAINT ai_runs_task_check;
ALTER TABLE ai_runs ADD CONSTRAINT ai_runs_task_check CHECK (task IN ('import_identity','release_names','release_identity','release_pick','book_explain','book_translate','book_recap','book_chapter','book_question','recommendations','request_recovery'));

DROP TABLE ai_connections;
