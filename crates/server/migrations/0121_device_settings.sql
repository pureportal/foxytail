CREATE TABLE device_settings (
    session_id uuid PRIMARY KEY REFERENCES sessions(id) ON DELETE CASCADE,
    platform text NOT NULL CHECK (platform IN ('android', 'android_tv', 'windows')),
    settings jsonb NOT NULL,
    revision bigint NOT NULL DEFAULT 1,
    buffer_limited_at timestamptz,
    updated_at timestamptz NOT NULL DEFAULT now()
);
