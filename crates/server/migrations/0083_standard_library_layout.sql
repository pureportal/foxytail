ALTER TABLE libraries ADD COLUMN parent_id uuid REFERENCES libraries(id) ON DELETE CASCADE;
ALTER TABLE libraries ADD CONSTRAINT libraries_private_parent CHECK (parent_id IS NULL OR protected);
CREATE UNIQUE INDEX libraries_private_section ON libraries(parent_id) WHERE parent_id IS NOT NULL;

ALTER TABLE library_folders ADD COLUMN root text;
ALTER TABLE library_folders ADD COLUMN section text CHECK (section IN (
    'movies/tv','movies/anime','movies/adult','movies/hentai',
    'series/tv','series/anime','series/adult','series/hentai',
    'books','music'
));
ALTER TABLE library_folders ADD CONSTRAINT library_folders_section_root CHECK ((section IS NULL) = (root IS NULL));
CREATE UNIQUE INDEX library_folders_root_section ON library_folders(root, section) WHERE section IS NOT NULL;

CREATE TABLE uploads (
    id uuid PRIMARY KEY,
    profile_id uuid NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
    name text NOT NULL CHECK (length(name) BETWEEN 1 AND 255),
    size bigint NOT NULL CHECK (size > 0),
    received bigint NOT NULL DEFAULT 0 CHECK (received >= 0 AND received <= size),
    target jsonb NOT NULL,
    protected boolean NOT NULL,
    state text NOT NULL DEFAULT 'receiving' CHECK (state IN ('receiving','queued','importing','imported','needs_attention','failed','cancelled')),
    error_code text,
    season integer CHECK (season BETWEEN 0 AND 10000),
    episode integer CHECK (episode BETWEEN 0 AND 100000),
    library_id uuid REFERENCES libraries(id) ON DELETE SET NULL,
    item_id uuid REFERENCES items(id) ON DELETE SET NULL,
    destination text,
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX uploads_profile ON uploads(profile_id, created_at DESC);

CREATE TABLE library_migrations (
    id uuid PRIMARY KEY,
    library_id uuid NOT NULL REFERENCES libraries(id) ON DELETE CASCADE,
    sources uuid[] NOT NULL CHECK (cardinality(sources) BETWEEN 1 AND 64),
    state text NOT NULL DEFAULT 'queued' CHECK (state IN ('queued','moving','cataloging','done','failed')),
    total integer NOT NULL DEFAULT 0 CHECK (total >= 0),
    moved integer NOT NULL DEFAULT 0 CHECK (moved >= 0),
    skipped integer NOT NULL DEFAULT 0 CHECK (skipped >= 0),
    error_code text,
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX library_migrations_active ON library_migrations((true)) WHERE state IN ('queued','moving','cataloging');

CREATE TABLE library_migration_files (
    migration_id uuid NOT NULL REFERENCES library_migrations(id) ON DELETE CASCADE,
    file_id uuid NOT NULL,
    item_id uuid NOT NULL,
    source text NOT NULL,
    destination text NOT NULL,
    library_id uuid NOT NULL,
    PRIMARY KEY(migration_id, file_id)
);
