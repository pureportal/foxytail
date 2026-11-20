CREATE TABLE playback_history (
    id uuid PRIMARY KEY,
    playback_session_id uuid NOT NULL UNIQUE,
    session_id uuid REFERENCES sessions(id) ON DELETE SET NULL,
    device_name text NOT NULL,
    user_agent text,
    profile_id uuid NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
    viewers uuid[] NOT NULL DEFAULT '{}',
    item_id uuid REFERENCES items(id) ON DELETE SET NULL,
    title text NOT NULL,
    context text,
    kind text NOT NULL,
    mode text NOT NULL,
    started_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now(),
    ended_at timestamptz,
    start_position double precision NOT NULL DEFAULT 0,
    position double precision NOT NULL DEFAULT 0,
    duration double precision,
    completed boolean NOT NULL DEFAULT false,
    stalls integer NOT NULL DEFAULT 0,
    stall_seconds double precision NOT NULL DEFAULT 0,
    frames bigint NOT NULL DEFAULT 0,
    dropped_frames bigint NOT NULL DEFAULT 0,
    telemetry jsonb,
    telemetry_at timestamptz
);
CREATE INDEX playback_history_recent ON playback_history(started_at DESC, id DESC);
CREATE INDEX playback_history_continued ON playback_history(session_id, profile_id, item_id, updated_at);
CREATE INDEX playback_history_live ON playback_history(updated_at) WHERE ended_at IS NULL;

ALTER TABLE playback_artifacts
    ADD COLUMN encode_speed real,
    ADD COLUMN encode_fps real,
    ADD COLUMN encoded_seconds double precision,
    ADD COLUMN encode_progress_at timestamptz;
