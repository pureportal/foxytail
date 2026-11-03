ALTER TABLE requests ADD COLUMN scope jsonb NOT NULL DEFAULT '{"type":"title"}';
ALTER TABLE requests ADD COLUMN source_metadata jsonb;
DROP INDEX requests_identity;
CREATE UNIQUE INDEX requests_identity ON requests(profile_id,kind,provider,external_id,scope) WHERE external_id IS NOT NULL AND status NOT IN ('cancelled','rejected');

CREATE TABLE provider_operations (
    id uuid PRIMARY KEY,
    profile_id uuid NOT NULL REFERENCES profiles(id),
    session_id uuid NOT NULL REFERENCES sessions(id) ON DELETE CASCADE,
    integration_id uuid NOT NULL REFERENCES integrations(id),
    operation text NOT NULL CHECK(operation IN ('search','request')),
    payload jsonb NOT NULL,
    state text NOT NULL DEFAULT 'queued' CHECK(state IN ('queued','running','ready','failed','cancelled')),
    result jsonb,
    error_code text,
    created_at timestamptz NOT NULL DEFAULT now(),
    expires_at timestamptz NOT NULL DEFAULT now()+interval '30 minutes'
);
CREATE INDEX provider_operations_expiry ON provider_operations(expires_at);

CREATE TABLE provider_search_cache (
    integration_id uuid NOT NULL REFERENCES integrations(id) ON DELETE CASCADE,
    query_hash text NOT NULL,
    results jsonb NOT NULL,
    expires_at timestamptz NOT NULL,
    PRIMARY KEY(integration_id,query_hash)
);

CREATE TABLE request_episodes (
    request_id uuid NOT NULL REFERENCES requests(id) ON DELETE CASCADE,
    season integer NOT NULL CHECK(season >= 0),
    episode integer NOT NULL CHECK(episode > 0),
    provider_id text,
    title text,
    air_date date,
    item_id uuid REFERENCES items(id),
    PRIMARY KEY(request_id,season,episode)
);

CREATE TABLE provider_scope_cache (
    integration_id uuid NOT NULL REFERENCES integrations(id) ON DELETE CASCADE,
    entity text NOT NULL,
    external_id text NOT NULL,
    locale text NOT NULL,
    scope jsonb NOT NULL,
    expires_at timestamptz NOT NULL,
    PRIMARY KEY(integration_id,entity,external_id,locale)
);
