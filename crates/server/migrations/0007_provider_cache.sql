CREATE TABLE provider_cache (
    integration_id uuid NOT NULL REFERENCES integrations(id) ON DELETE CASCADE,
    entity text NOT NULL,
    external_id text NOT NULL,
    locale text NOT NULL,
    patch jsonb NOT NULL,
    expires_at timestamptz NOT NULL,
    PRIMARY KEY (integration_id, entity, external_id, locale)
);

CREATE INDEX provider_cache_expiry ON provider_cache(expires_at);
