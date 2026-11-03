ALTER TABLE items ADD CONSTRAINT item_library_identity UNIQUE(id,library_id);
CREATE TABLE collections (
    id uuid PRIMARY KEY,
    profile_id uuid NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
    library_id uuid NOT NULL REFERENCES libraries(id) ON DELETE CASCADE,
    name text NOT NULL CHECK(char_length(name) BETWEEN 1 AND 120),
    revision bigint NOT NULL DEFAULT 1 CHECK(revision>0),
    UNIQUE(id,library_id)
);
CREATE INDEX collections_profile_sort ON collections(profile_id,lower(name),id);
CREATE INDEX collections_library ON collections(library_id);
CREATE TABLE collection_entries (
    id uuid PRIMARY KEY,
    collection_id uuid NOT NULL,
    library_id uuid NOT NULL,
    position integer NOT NULL CHECK(position>=0),
    item_id uuid,
    series_id uuid,
    release_id uuid,
    FOREIGN KEY(collection_id,library_id) REFERENCES collections(id,library_id) ON DELETE CASCADE,
    FOREIGN KEY(item_id,library_id) REFERENCES items(id,library_id) ON DELETE CASCADE,
    FOREIGN KEY(series_id,library_id) REFERENCES tv_series(id,library_id) ON DELETE CASCADE,
    FOREIGN KEY(release_id,library_id) REFERENCES music_releases(id,library_id) ON DELETE CASCADE,
    CHECK(num_nonnulls(item_id,series_id,release_id)=1),
    UNIQUE(collection_id,position) DEFERRABLE INITIALLY DEFERRED
);
CREATE UNIQUE INDEX collection_entry_item ON collection_entries(collection_id,item_id) WHERE item_id IS NOT NULL;
CREATE UNIQUE INDEX collection_entry_series ON collection_entries(collection_id,series_id) WHERE series_id IS NOT NULL;
CREATE UNIQUE INDEX collection_entry_release ON collection_entries(collection_id,release_id) WHERE release_id IS NOT NULL;
CREATE INDEX collection_entry_item_reference ON collection_entries(item_id) WHERE item_id IS NOT NULL;
CREATE INDEX collection_entry_series_reference ON collection_entries(series_id) WHERE series_id IS NOT NULL;
CREATE INDEX collection_entry_release_reference ON collection_entries(release_id) WHERE release_id IS NOT NULL;
CREATE TABLE watchlist (
    id uuid PRIMARY KEY,
    profile_id uuid NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
    library_id uuid NOT NULL REFERENCES libraries(id) ON DELETE CASCADE,
    item_id uuid,
    series_id uuid,
    created_at timestamptz NOT NULL DEFAULT now(),
    FOREIGN KEY(item_id,library_id) REFERENCES items(id,library_id) ON DELETE CASCADE,
    FOREIGN KEY(series_id,library_id) REFERENCES tv_series(id,library_id) ON DELETE CASCADE,
    CHECK(num_nonnulls(item_id,series_id)=1)
);
CREATE INDEX watchlist_profile_sort ON watchlist(profile_id,created_at DESC,id DESC);
CREATE INDEX watchlist_library ON watchlist(library_id);
CREATE UNIQUE INDEX watchlist_profile_item ON watchlist(profile_id,item_id) WHERE item_id IS NOT NULL;
CREATE UNIQUE INDEX watchlist_profile_series ON watchlist(profile_id,series_id) WHERE series_id IS NOT NULL;
CREATE INDEX watchlist_item_reference ON watchlist(item_id) WHERE item_id IS NOT NULL;
CREATE INDEX watchlist_series_reference ON watchlist(series_id) WHERE series_id IS NOT NULL;
