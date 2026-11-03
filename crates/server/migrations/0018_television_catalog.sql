CREATE TABLE tv_series (
    id uuid PRIMARY KEY,
    library_id uuid NOT NULL REFERENCES libraries(id) ON DELETE CASCADE,
    identity_key text NOT NULL,
    title text NOT NULL,
    sort_title text NOT NULL,
    kind text NOT NULL CHECK(kind IN ('series','anime')),
    external_ids jsonb NOT NULL DEFAULT '{}',
    UNIQUE(library_id,identity_key),
    UNIQUE(id,library_id)
);
CREATE INDEX tv_series_sort ON tv_series(sort_title,id);
CREATE TABLE tv_identifiers (
    library_id uuid NOT NULL,
    series_id uuid NOT NULL,
    namespace text NOT NULL,
    external_id text NOT NULL,
    PRIMARY KEY(library_id,namespace,external_id),
    FOREIGN KEY(series_id,library_id) REFERENCES tv_series(id,library_id) ON DELETE CASCADE
);
CREATE TABLE tv_seasons (
    id uuid PRIMARY KEY,
    library_id uuid NOT NULL,
    series_id uuid NOT NULL,
    number integer NOT NULL CHECK(number BETWEEN 0 AND 10000),
    UNIQUE(series_id,number),
    UNIQUE(id,series_id,library_id),
    FOREIGN KEY(series_id,library_id) REFERENCES tv_series(id,library_id) ON DELETE CASCADE
);
CREATE TABLE tv_episodes (
    id uuid PRIMARY KEY,
    library_id uuid NOT NULL,
    series_id uuid NOT NULL,
    season_id uuid,
    number integer CHECK(number BETWEEN 1 AND 10000),
    absolute_number integer CHECK(absolute_number BETWEEN 1 AND 10000),
    CHECK((season_id IS NOT NULL AND number IS NOT NULL) OR (season_id IS NULL AND number IS NULL AND absolute_number IS NOT NULL)),
    UNIQUE(season_id,number),
    UNIQUE(series_id,absolute_number),
    UNIQUE(id,library_id),
    FOREIGN KEY(series_id,library_id) REFERENCES tv_series(id,library_id) ON DELETE CASCADE,
    FOREIGN KEY(season_id,series_id,library_id) REFERENCES tv_seasons(id,series_id,library_id) ON DELETE CASCADE
);
CREATE TABLE tv_episode_items (
    episode_id uuid NOT NULL,
    item_id uuid NOT NULL,
    library_id uuid NOT NULL,
    PRIMARY KEY(episode_id,item_id),
    FOREIGN KEY(episode_id,library_id) REFERENCES tv_episodes(id,library_id) ON DELETE CASCADE,
    FOREIGN KEY(item_id,library_id) REFERENCES items(id,library_id) ON DELETE CASCADE
);
CREATE INDEX tv_episode_items_item ON tv_episode_items(item_id);
CREATE TABLE tv_match_reviews (
    item_id uuid PRIMARY KEY REFERENCES items(id) ON DELETE CASCADE,
    reason text NOT NULL CHECK(reason IN ('missing_series','missing_numbering','conflicting_identity','conflicting_numbering','invalid_metadata'))
);
INSERT INTO jobs(id,kind,payload,idempotency_key)
SELECT gen_random_uuid(),'scan',jsonb_build_object('library_id',id),'scan:' || id FROM libraries WHERE kind IN ('series','anime')
ON CONFLICT(idempotency_key) DO NOTHING;
