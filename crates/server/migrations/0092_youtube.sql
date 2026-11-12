CREATE TABLE youtube_settings (
    id boolean PRIMARY KEY DEFAULT true CHECK (id),
    client_id text NOT NULL CHECK (client_id ~ '^[0-9]{6,32}-[0-9a-z]{8,64}\.apps\.googleusercontent\.com$'),
    encrypted_client_secret text NOT NULL,
    updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE youtube_accounts (
    profile_id uuid PRIMARY KEY REFERENCES profiles(id) ON DELETE CASCADE,
    channel_id text,
    name text,
    avatar text,
    encrypted_refresh_token text NOT NULL,
    encrypted_access_token text NOT NULL,
    access_expires_at timestamptz NOT NULL,
    connected_at timestamptz NOT NULL DEFAULT now(),
    profile_refreshed_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE youtube_sign_ins (
    profile_id uuid PRIMARY KEY REFERENCES profiles(id) ON DELETE CASCADE,
    encrypted_device_code text NOT NULL,
    user_code text NOT NULL,
    verification_url text NOT NULL,
    poll_seconds integer NOT NULL CHECK (poll_seconds BETWEEN 1 AND 60),
    next_poll timestamptz NOT NULL,
    expires_at timestamptz NOT NULL
);

CREATE TABLE youtube_progress (
    profile_id uuid NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
    video_id text NOT NULL CHECK (video_id ~ '^[A-Za-z0-9_-]{11}$'),
    position_seconds double precision NOT NULL CHECK (position_seconds >= 0),
    duration_seconds double precision CHECK (duration_seconds > 0),
    watched boolean NOT NULL DEFAULT false,
    dismissed boolean NOT NULL DEFAULT false,
    updated_at timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (profile_id, video_id)
);

CREATE INDEX youtube_progress_recent ON youtube_progress (profile_id, updated_at DESC);
