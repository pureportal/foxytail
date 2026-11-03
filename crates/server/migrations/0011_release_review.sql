CREATE TABLE indexer_capabilities (
    integration_id uuid PRIMARY KEY REFERENCES integrations(id) ON DELETE CASCADE,
    capabilities jsonb NOT NULL,
    fetched_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE release_searches (
    id uuid PRIMARY KEY,
    request_id uuid NOT NULL REFERENCES requests(id) ON DELETE CASCADE,
    indexer_id uuid NOT NULL REFERENCES integrations(id),
    profile_id uuid NOT NULL REFERENCES profiles(id),
    policy jsonb NOT NULL,
    total bigint NOT NULL CHECK (total >= 0),
    created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX release_searches_request ON release_searches(request_id, created_at DESC);

CREATE TABLE release_candidates (
    id uuid PRIMARY KEY,
    search_id uuid NOT NULL REFERENCES release_searches(id) ON DELETE CASCADE,
    guid text NOT NULL,
    release jsonb NOT NULL,
    assessment jsonb NOT NULL,
    UNIQUE(search_id, guid)
);
ALTER TABLE acquisitions ADD COLUMN release_id uuid REFERENCES release_candidates(id);
CREATE UNIQUE INDEX acquisitions_active_candidate ON acquisitions(release_id) WHERE release_id IS NOT NULL AND status NOT IN ('cancelled','needs_attention','missing');
