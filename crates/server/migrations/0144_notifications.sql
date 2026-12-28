CREATE TABLE notifications (
    id uuid PRIMARY KEY,
    profile_id uuid NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
    kind text NOT NULL CHECK (kind IN ('ready','new_episode','approval')),
    protected boolean NOT NULL DEFAULT false,
    request_id uuid REFERENCES requests(id) ON DELETE CASCADE,
    series_id uuid REFERENCES tv_series(id) ON DELETE CASCADE,
    episodes jsonb NOT NULL DEFAULT '[]',
    created_at timestamptz NOT NULL DEFAULT now(),
    read_at timestamptz,
    pushed boolean NOT NULL DEFAULT false,
    CHECK (CASE WHEN kind='new_episode' THEN series_id IS NOT NULL AND request_id IS NULL ELSE request_id IS NOT NULL AND series_id IS NULL END)
);
CREATE UNIQUE INDEX notifications_request ON notifications(profile_id,request_id,kind) WHERE request_id IS NOT NULL;
CREATE UNIQUE INDEX notifications_series ON notifications(profile_id,series_id) WHERE series_id IS NOT NULL AND read_at IS NULL;
CREATE INDEX notifications_inbox ON notifications(profile_id,created_at DESC,id);
CREATE INDEX notifications_unpushed ON notifications(created_at) WHERE NOT pushed;

CREATE TABLE muted_notifications (
    profile_id uuid NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
    kind text NOT NULL CHECK (kind IN ('ready','new_episode','approval')),
    PRIMARY KEY (profile_id,kind)
);

CREATE TABLE push_subscriptions (
    session_id uuid PRIMARY KEY REFERENCES sessions(id) ON DELETE CASCADE,
    service text NOT NULL CHECK (service IN ('web','google')),
    address text NOT NULL CHECK (char_length(address) BETWEEN 1 AND 4096),
    public_key bytea,
    auth_secret bytea,
    created_at timestamptz NOT NULL DEFAULT now(),
    CHECK ((service='web') = (public_key IS NOT NULL AND auth_secret IS NOT NULL))
);

CREATE TABLE web_push_settings (
    id boolean PRIMARY KEY DEFAULT true CHECK (id),
    encrypted_key text NOT NULL
);

CREATE TABLE google_push_settings (
    id boolean PRIMARY KEY DEFAULT true CHECK (id),
    app jsonb NOT NULL,
    encrypted_account text NOT NULL,
    updated_at timestamptz NOT NULL DEFAULT now()
);
