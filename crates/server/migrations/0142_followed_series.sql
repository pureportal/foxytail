CREATE TABLE tracked_series (
    tmdb_id text PRIMARY KEY CHECK (tmdb_id ~ '^[1-9][0-9]{0,9}$'),
    kind text NOT NULL CHECK (kind IN ('series','anime')),
    title text NOT NULL CHECK (char_length(title) BETWEEN 1 AND 300),
    source jsonb NOT NULL,
    refreshed_at timestamptz
);
CREATE TABLE tracked_episodes (
    tmdb_id text NOT NULL REFERENCES tracked_series(tmdb_id) ON DELETE CASCADE,
    season integer NOT NULL CHECK (season>=0),
    episode integer NOT NULL CHECK (episode>0),
    provider_id text,
    title text,
    air_date date,
    PRIMARY KEY (tmdb_id,season,episode)
);
CREATE INDEX tracked_episodes_air_date ON tracked_episodes(air_date) WHERE air_date IS NOT NULL;
CREATE TABLE followed_series (
    profile_id uuid NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
    tmdb_id text NOT NULL REFERENCES tracked_series(tmdb_id) ON DELETE CASCADE,
    created_at timestamptz NOT NULL DEFAULT now(),
    notified_at timestamptz NOT NULL DEFAULT now(),
    error_code text,
    PRIMARY KEY (profile_id,tmdb_id)
);
CREATE INDEX followed_series_tmdb ON followed_series(tmdb_id);
