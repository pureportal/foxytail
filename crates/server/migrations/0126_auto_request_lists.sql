ALTER TABLE auto_request_rules
    DROP CONSTRAINT auto_request_rules_kind_check,
    DROP CONSTRAINT auto_request_rules_list_check,
    ADD CONSTRAINT auto_request_rules_kind_check CHECK (kind IN ('movie', 'anime_movie', 'series', 'anime')),
    ADD CONSTRAINT auto_request_rules_list_check CHECK (list IN ('trending', 'popular', 'new', 'upcoming', 'top_rated')),
    ADD COLUMN minimum_rating real CHECK (minimum_rating > 0 AND minimum_rating <= 10);

ALTER TABLE auto_requested_titles
    DROP CONSTRAINT auto_requested_titles_entity_check,
    ADD CONSTRAINT auto_requested_titles_entity_check CHECK (entity IN ('movie', 'tv'));

CREATE TABLE auto_request_franchises (
    franchise_id text PRIMARY KEY CHECK (franchise_id ~ '^(collection|universe)-[a-z0-9-]{1,100}$'),
    profile_id uuid NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
    requested integer NOT NULL DEFAULT 0 CHECK (requested >= 0),
    last_run_at timestamptz,
    last_error text,
    created_at timestamptz NOT NULL DEFAULT now()
);
