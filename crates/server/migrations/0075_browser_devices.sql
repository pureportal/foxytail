ALTER TABLE sessions ADD COLUMN browser_key_hash text;
ALTER TABLE sessions ADD COLUMN user_agent text;
ALTER TABLE sessions ADD COLUMN created_at timestamptz;
ALTER TABLE sessions ALTER COLUMN created_at SET DEFAULT clock_timestamp();

CREATE UNIQUE INDEX sessions_active_browser ON sessions(account_id, browser_key_hash)
    WHERE NOT revoked AND NOT device AND browser_key_hash IS NOT NULL;
