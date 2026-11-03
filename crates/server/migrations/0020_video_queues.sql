CREATE TABLE tv_playback_queues (
    profile_id uuid PRIMARY KEY REFERENCES profiles(id) ON DELETE CASCADE,
    id uuid NOT NULL UNIQUE,
    library_id uuid NOT NULL,
    series_id uuid NOT NULL,
    basis text NOT NULL CHECK(basis IN ('aired','absolute')),
    order_id uuid REFERENCES tv_orders(id),
    order_revision bigint,
    revision bigint NOT NULL DEFAULT 1,
    position integer NOT NULL DEFAULT 0 CHECK(position>=0),
    completed boolean NOT NULL DEFAULT false,
    lease_id uuid,
    owner_session uuid REFERENCES sessions(id) ON DELETE SET NULL,
    playback_session uuid REFERENCES playback_sessions(id) ON DELETE SET NULL,
    item_id uuid REFERENCES items(id) ON DELETE SET NULL,
    fingerprint text,
    FOREIGN KEY(series_id,library_id) REFERENCES tv_series(id,library_id) ON DELETE CASCADE,
    UNIQUE(id,series_id,library_id),
    CHECK((order_id IS NULL AND order_revision IS NULL) OR (order_id IS NOT NULL AND order_revision>0))
);
ALTER TABLE playback_sessions ADD COLUMN progress_revision bigint;
CREATE TABLE tv_playback_queue_entries (
    queue_id uuid NOT NULL,
    library_id uuid NOT NULL,
    series_id uuid NOT NULL,
    position integer NOT NULL CHECK(position BETWEEN 0 AND 9999),
    episode_id uuid NOT NULL,
    occurrence_id uuid NOT NULL,
    PRIMARY KEY(queue_id,position),
    FOREIGN KEY(queue_id,series_id,library_id) REFERENCES tv_playback_queues(id,series_id,library_id) ON DELETE CASCADE,
    FOREIGN KEY(episode_id,series_id,library_id) REFERENCES tv_episodes(id,series_id,library_id) ON DELETE CASCADE
);
