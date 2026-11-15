CREATE TABLE auto_request_rules (
    kind text NOT NULL CHECK (kind IN ('movie', 'anime_movie')),
    list text NOT NULL CHECK (list IN ('trending', 'popular')),
    enabled boolean NOT NULL,
    top integer NOT NULL CHECK (top BETWEEN 1 AND 20),
    profile_id uuid NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
    requested integer NOT NULL DEFAULT 0 CHECK (requested >= 0),
    last_run_at timestamptz,
    last_error text,
    updated_at timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (kind, list)
);

CREATE TABLE auto_requested_titles (
    entity text NOT NULL CHECK (entity = 'movie'),
    tmdb_id text NOT NULL,
    request_id uuid REFERENCES requests(id) ON DELETE SET NULL,
    created_at timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (entity, tmdb_id)
);
