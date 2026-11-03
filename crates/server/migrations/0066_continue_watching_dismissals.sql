CREATE TABLE continue_watching_dismissed_items (
    profile_id uuid NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
    item_id uuid NOT NULL REFERENCES items(id) ON DELETE CASCADE,
    dismissed_at timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (profile_id, item_id)
);
CREATE TABLE continue_watching_dismissed_series (
    profile_id uuid NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
    series_id uuid NOT NULL REFERENCES tv_series(id) ON DELETE CASCADE,
    dismissed_at timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (profile_id, series_id)
);
