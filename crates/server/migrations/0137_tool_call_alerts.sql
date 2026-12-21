ALTER TABLE tool_call_audit ADD COLUMN alerts text[] NOT NULL DEFAULT '{}';
