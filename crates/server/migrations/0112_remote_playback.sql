CREATE TABLE remote_receivers (
    session_id uuid PRIMARY KEY REFERENCES sessions(id) ON DELETE CASCADE,
    name text NOT NULL CHECK (length(name) BETWEEN 1 AND 80),
    address text,
    last_seen timestamptz NOT NULL DEFAULT clock_timestamp()
);
CREATE INDEX remote_receivers_last_seen ON remote_receivers(last_seen);

CREATE TABLE remote_commands (
    id bigserial PRIMARY KEY,
    receiver_id uuid NOT NULL REFERENCES remote_receivers(session_id) ON DELETE CASCADE,
    sender_session_id uuid REFERENCES sessions(id) ON DELETE SET NULL,
    command jsonb NOT NULL,
    created_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
CREATE INDEX remote_commands_receiver ON remote_commands(receiver_id, id);
