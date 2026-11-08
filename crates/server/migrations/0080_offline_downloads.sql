CREATE TABLE offline_downloads (
    id uuid PRIMARY KEY,
    session_id uuid NOT NULL REFERENCES sessions(id) ON DELETE CASCADE,
    profile_id uuid NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
    item_id uuid NOT NULL REFERENCES items(id) ON DELETE CASCADE,
    file_id uuid NOT NULL REFERENCES media_files(id) ON DELETE CASCADE,
    source_fingerprint text NOT NULL CHECK (source_fingerprint ~ '^[a-f0-9]{64}$'),
    delivery text NOT NULL CHECK (delivery IN ('original', 'converted')),
    playback_session_id uuid REFERENCES playback_sessions(id) ON DELETE SET NULL,
    ticket_hash text NOT NULL,
    expires_at timestamptz NOT NULL,
    created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
    completed_at timestamptz,
    UNIQUE (session_id, item_id)
);
CREATE INDEX offline_downloads_profile ON offline_downloads(profile_id, item_id);
CREATE INDEX offline_downloads_playback ON offline_downloads(playback_session_id)
    WHERE playback_session_id IS NOT NULL;
