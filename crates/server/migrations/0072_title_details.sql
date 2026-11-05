CREATE TABLE title_details (
    provider text NOT NULL CHECK (provider = 'tmdb'),
    entity text NOT NULL CHECK (entity IN ('movie','tv')),
    provider_id text NOT NULL CHECK (provider_id ~ '^[1-9][0-9]{0,9}$'),
    details jsonb CHECK (details IS NULL OR jsonb_typeof(details) = 'object'),
    fetched_at timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (provider, entity, provider_id)
);

INSERT INTO jobs(id, kind, payload, idempotency_key)
SELECT gen_random_uuid(), 'title_details', jsonb_build_object('library_id', id), 'title-details:' || id
FROM libraries
WHERE NOT protected
ON CONFLICT (idempotency_key) DO NOTHING;
