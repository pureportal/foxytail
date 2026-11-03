ALTER TABLE sessions ADD COLUMN access_expires_at timestamptz;
UPDATE sessions SET revoked=true,unlocked_until=NULL,access_expires_at=clock_timestamp() WHERE device;
UPDATE playback_sessions p SET cancelled=true FROM sessions s WHERE p.session_id=s.id AND s.device;
ALTER TABLE sessions ADD CONSTRAINT device_access_expiry CHECK (NOT device OR access_expires_at IS NOT NULL);

CREATE TABLE device_refresh_credentials (
    token_hash text PRIMARY KEY CHECK (token_hash ~ '^[0-9a-f]{64}$'),
    session_id uuid NOT NULL REFERENCES sessions(id) ON DELETE CASCADE,
    expires_at timestamptz NOT NULL,
    used_at timestamptz,
    request_id uuid,
    retry_until timestamptz,
    response text,
    CHECK ((used_at IS NULL AND request_id IS NULL AND retry_until IS NULL AND response IS NULL)
        OR (used_at IS NOT NULL AND request_id IS NOT NULL AND retry_until IS NOT NULL))
);
CREATE INDEX device_refresh_session ON device_refresh_credentials(session_id);
CREATE UNIQUE INDEX device_refresh_current ON device_refresh_credentials(session_id) WHERE used_at IS NULL;
