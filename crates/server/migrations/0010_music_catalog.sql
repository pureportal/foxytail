ALTER TABLE items ADD UNIQUE(id, library_id);
CREATE TABLE music_artists (
    id uuid PRIMARY KEY,
    library_id uuid NOT NULL REFERENCES libraries(id) ON DELETE CASCADE,
    identity_key text NOT NULL,
    name text NOT NULL,
    sort_name text NOT NULL,
    external_id uuid,
    identity_review boolean NOT NULL,
    UNIQUE(library_id, identity_key),
    UNIQUE(id, library_id)
);
CREATE INDEX music_artists_names ON music_artists(sort_name, id);
CREATE INDEX music_artists_search ON music_artists USING gin(name gin_trgm_ops);
CREATE TABLE music_release_groups (
    id uuid PRIMARY KEY,
    library_id uuid NOT NULL REFERENCES libraries(id) ON DELETE CASCADE,
    identity_key text NOT NULL,
    title text NOT NULL,
    external_id uuid,
    UNIQUE(library_id, identity_key),
    UNIQUE(id, library_id)
);
CREATE TABLE music_releases (
    id uuid PRIMARY KEY,
    library_id uuid NOT NULL REFERENCES libraries(id) ON DELETE CASCADE,
    group_id uuid NOT NULL,
    identity_key text NOT NULL,
    title text NOT NULL,
    sort_title text NOT NULL,
    edition text,
    catalog_number text,
    label text,
    year integer CHECK(year BETWEEN 1 AND 9999),
    external_id uuid,
    FOREIGN KEY(group_id, library_id) REFERENCES music_release_groups(id, library_id),
    UNIQUE(library_id, identity_key),
    UNIQUE(id, library_id)
);
CREATE INDEX music_releases_titles ON music_releases(sort_title, id);
CREATE INDEX music_releases_search ON music_releases USING gin(title gin_trgm_ops);
CREATE TABLE music_discs (
    id uuid PRIMARY KEY,
    library_id uuid NOT NULL REFERENCES libraries(id) ON DELETE CASCADE,
    release_id uuid NOT NULL,
    number integer CHECK(number BETWEEN 1 AND 9999),
    FOREIGN KEY(release_id, library_id) REFERENCES music_releases(id, library_id),
    UNIQUE NULLS NOT DISTINCT(release_id, number),
    UNIQUE(id, release_id, library_id)
);
CREATE TABLE music_recordings (
    id uuid PRIMARY KEY,
    library_id uuid NOT NULL REFERENCES libraries(id) ON DELETE CASCADE,
    identity_key text NOT NULL,
    title text NOT NULL,
    external_id uuid,
    identity_review boolean NOT NULL,
    UNIQUE(library_id, identity_key),
    UNIQUE(id, library_id)
);
CREATE TABLE music_tracks (
    item_id uuid PRIMARY KEY REFERENCES items(id) ON DELETE CASCADE,
    library_id uuid NOT NULL REFERENCES libraries(id) ON DELETE CASCADE,
    recording_id uuid NOT NULL,
    release_id uuid,
    disc_id uuid,
    number integer CHECK(number BETWEEN 1 AND 9999),
    position_label text,
    sort_position text NOT NULL,
    FOREIGN KEY(item_id, library_id) REFERENCES items(id, library_id),
    FOREIGN KEY(recording_id, library_id) REFERENCES music_recordings(id, library_id),
    FOREIGN KEY(release_id, library_id) REFERENCES music_releases(id, library_id),
    FOREIGN KEY(disc_id, release_id, library_id) REFERENCES music_discs(id, release_id, library_id),
    CHECK((release_id IS NULL) = (disc_id IS NULL)),
    UNIQUE(item_id, library_id)
);
CREATE INDEX music_tracks_release ON music_tracks(release_id, number, item_id);
CREATE INDEX music_tracks_recording ON music_tracks(recording_id);
CREATE TABLE music_credits (
    item_id uuid NOT NULL REFERENCES music_tracks(item_id) ON DELETE CASCADE,
    library_id uuid NOT NULL REFERENCES libraries(id) ON DELETE CASCADE,
    artist_id uuid NOT NULL,
    role text NOT NULL CHECK(role IN ('artist','album_artist','composer','performer','conductor','producer')),
    position integer NOT NULL CHECK(position>=0),
    credited_name text NOT NULL,
    joinphrase text NOT NULL,
    FOREIGN KEY(item_id, library_id) REFERENCES music_tracks(item_id, library_id) ON DELETE CASCADE,
    FOREIGN KEY(artist_id, library_id) REFERENCES music_artists(id, library_id),
    PRIMARY KEY(item_id, role, position)
);
CREATE INDEX music_credits_artist ON music_credits(artist_id, item_id);
INSERT INTO jobs(id,kind,payload,idempotency_key)
SELECT gen_random_uuid(),'music_index',jsonb_build_object('library_id',id),'music-index:' || id::text
FROM libraries WHERE kind='music' AND NOT protected
ON CONFLICT(idempotency_key) DO NOTHING;
