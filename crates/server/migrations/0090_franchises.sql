ALTER TABLE title_details
    ADD COLUMN collection_id text CHECK (collection_id IS NULL OR collection_id ~ '^[1-9][0-9]{0,9}$');

CREATE INDEX title_details_collection ON title_details (collection_id) WHERE collection_id IS NOT NULL;

UPDATE title_details SET fetched_at = '-infinity' WHERE entity = 'movie' AND details->>'collection' IS NOT NULL;

CREATE TABLE tmdb_collections (
    provider_id text PRIMARY KEY CHECK (provider_id ~ '^[1-9][0-9]{0,9}$'),
    name text,
    overview text,
    poster text,
    backdrop text,
    parts text[] NOT NULL DEFAULT '{}',
    fetched_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE tmdb_titles (
    entity text NOT NULL CHECK (entity IN ('movie','tv')),
    provider_id text NOT NULL CHECK (provider_id ~ '^[1-9][0-9]{0,9}$'),
    title text,
    release_date date,
    overview text,
    poster text,
    backdrop text,
    fetched_at timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (entity, provider_id)
);
