CREATE TABLE movie_works (
    id uuid PRIMARY KEY,
    library_id uuid NOT NULL REFERENCES libraries(id) ON DELETE CASCADE,
    identity_key text NOT NULL,
    title text NOT NULL,
    sort_title text NOT NULL,
    year integer CHECK (year BETWEEN 1 AND 9999),
    external_ids jsonb NOT NULL DEFAULT '{}',
    UNIQUE(library_id, identity_key),
    UNIQUE(id, library_id)
);
CREATE INDEX movie_works_sort ON movie_works(sort_title, id);
CREATE INDEX movie_works_title ON movie_works USING gin(title gin_trgm_ops);

CREATE TABLE movie_identifiers (
    library_id uuid NOT NULL,
    movie_id uuid NOT NULL,
    namespace text NOT NULL,
    external_id text NOT NULL,
    PRIMARY KEY(library_id, namespace, external_id),
    FOREIGN KEY(movie_id, library_id) REFERENCES movie_works(id, library_id) ON DELETE CASCADE
);
CREATE INDEX movie_identifiers_movie ON movie_identifiers(movie_id);

CREATE TABLE movie_editions (
    id uuid PRIMARY KEY,
    movie_id uuid NOT NULL,
    library_id uuid NOT NULL,
    name text CHECK (name IS NULL OR length(name) BETWEEN 1 AND 120),
    identity_key text NOT NULL,
    UNIQUE(movie_id, identity_key),
    UNIQUE(id, movie_id, library_id),
    FOREIGN KEY(movie_id, library_id) REFERENCES movie_works(id, library_id) ON DELETE CASCADE
);

CREATE TABLE movie_items (
    item_id uuid PRIMARY KEY,
    library_id uuid NOT NULL,
    movie_id uuid NOT NULL,
    edition_id uuid,
    extra_type text CHECK (extra_type IN ('trailer','featurette','deleted_scene','interview','behind_the_scenes','scene','sample','short','other')),
    CHECK ((edition_id IS NOT NULL AND extra_type IS NULL) OR (edition_id IS NULL AND extra_type IS NOT NULL)),
    FOREIGN KEY(item_id, library_id) REFERENCES items(id, library_id) ON DELETE CASCADE,
    FOREIGN KEY(movie_id, library_id) REFERENCES movie_works(id, library_id) ON DELETE CASCADE,
    FOREIGN KEY(edition_id, movie_id, library_id) REFERENCES movie_editions(id, movie_id, library_id) ON DELETE CASCADE
);
CREATE INDEX movie_items_movie ON movie_items(movie_id, item_id);
CREATE INDEX movie_items_edition ON movie_items(edition_id, item_id) WHERE edition_id IS NOT NULL;

CREATE TABLE movie_match_reviews (
    item_id uuid PRIMARY KEY REFERENCES items(id) ON DELETE CASCADE,
    reason text NOT NULL CHECK (reason IN ('conflicting_identity','missing_movie','invalid_metadata','edition_limit'))
);

CREATE TABLE movie_preferences (
    profile_id uuid NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
    movie_id uuid NOT NULL,
    library_id uuid NOT NULL,
    edition_id uuid NOT NULL,
    PRIMARY KEY(profile_id, movie_id),
    FOREIGN KEY(edition_id, movie_id, library_id) REFERENCES movie_editions(id, movie_id, library_id) ON DELETE CASCADE
);
CREATE INDEX movie_preferences_edition ON movie_preferences(edition_id);

INSERT INTO jobs(id, kind, payload, idempotency_key)
SELECT gen_random_uuid(), 'scan', jsonb_build_object('library_id', id), 'scan:' || id FROM libraries WHERE kind='movie'
ON CONFLICT(idempotency_key) DO UPDATE SET
    state=CASE WHEN jobs.state IN ('done','failed') THEN 'queued' ELSE jobs.state END,
    attempts=CASE WHEN jobs.state IN ('done','failed') THEN 0 ELSE jobs.attempts END,
    available_at=now(), reschedule_requested=jobs.state='running';
