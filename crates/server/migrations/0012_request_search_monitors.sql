CREATE TABLE request_search_monitors (
    request_id uuid PRIMARY KEY REFERENCES requests(id) ON DELETE CASCADE,
    generation uuid NOT NULL,
    profile_id uuid NOT NULL REFERENCES profiles(id),
    indexer_id uuid NOT NULL REFERENCES integrations(id),
    policy jsonb NOT NULL,
    enabled boolean NOT NULL,
    interval_seconds integer NOT NULL CHECK (interval_seconds BETWEEN 300 AND 86400),
    next_search_at timestamptz NOT NULL,
    last_search_at timestamptz,
    last_error text,
    updated_at timestamptz NOT NULL DEFAULT now()
);
