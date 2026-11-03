ALTER TABLE item_artwork RENAME TO artwork_links;
ALTER TABLE artwork_links DROP CONSTRAINT item_artwork_pkey;
ALTER TABLE artwork_links ALTER COLUMN item_id DROP NOT NULL;
ALTER TABLE artwork_links RENAME CONSTRAINT item_artwork_item_id_fkey TO artwork_links_item_id_fkey;
ALTER TABLE artwork_links RENAME CONSTRAINT item_artwork_library_id_fingerprint_fkey TO artwork_links_blob_fkey;
ALTER INDEX item_artwork_source RENAME TO artwork_links_source;
ALTER INDEX item_artwork_blob RENAME TO artwork_links_blob;

ALTER TABLE artwork_links
    ADD COLUMN movie_id uuid REFERENCES movie_works(id) ON DELETE CASCADE,
    ADD COLUMN series_id uuid REFERENCES tv_series(id) ON DELETE CASCADE,
    ADD COLUMN release_id uuid REFERENCES music_releases(id) ON DELETE CASCADE,
    ADD COLUMN artist_id uuid REFERENCES music_artists(id) ON DELETE CASCADE,
    ADD CONSTRAINT artwork_links_target CHECK (num_nonnulls(item_id, movie_id, series_id, release_id, artist_id) = 1),
    ADD COLUMN target_kind text GENERATED ALWAYS AS (
        CASE WHEN item_id IS NOT NULL THEN 'item'
             WHEN movie_id IS NOT NULL THEN 'movie'
             WHEN series_id IS NOT NULL THEN 'series'
             WHEN release_id IS NOT NULL THEN 'release'
             ELSE 'artist' END
    ) STORED,
    ADD COLUMN target_id uuid GENERATED ALWAYS AS (coalesce(item_id, movie_id, series_id, release_id, artist_id)) STORED,
    ADD PRIMARY KEY (target_kind, target_id);

CREATE UNIQUE INDEX artwork_links_item ON artwork_links(item_id) WHERE item_id IS NOT NULL;
CREATE UNIQUE INDEX artwork_links_movie ON artwork_links(movie_id) WHERE movie_id IS NOT NULL;
CREATE UNIQUE INDEX artwork_links_series ON artwork_links(series_id) WHERE series_id IS NOT NULL;
CREATE UNIQUE INDEX artwork_links_release ON artwork_links(release_id) WHERE release_id IS NOT NULL;
CREATE UNIQUE INDEX artwork_links_artist ON artwork_links(artist_id) WHERE artist_id IS NOT NULL;
