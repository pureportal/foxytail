ALTER TABLE tv_episodes ADD UNIQUE(id,series_id,library_id);
CREATE TABLE tv_expected_catalogs (
    series_id uuid NOT NULL,
    library_id uuid NOT NULL,
    source_key text NOT NULL,
    payload jsonb NOT NULL,
    fingerprint text NOT NULL,
    revision bigint NOT NULL DEFAULT 1,
    PRIMARY KEY(series_id,source_key),
    FOREIGN KEY(series_id,library_id) REFERENCES tv_series(id,library_id) ON DELETE CASCADE,
    UNIQUE(series_id,source_key,library_id)
);
CREATE TABLE tv_episode_expectations (
    series_id uuid NOT NULL,
    library_id uuid NOT NULL,
    source_key text NOT NULL,
    episode_id uuid NOT NULL,
    title text,
    air_date date,
    PRIMARY KEY(episode_id,source_key),
    FOREIGN KEY(series_id,source_key,library_id) REFERENCES tv_expected_catalogs(series_id,source_key,library_id) ON DELETE CASCADE,
    FOREIGN KEY(episode_id,series_id,library_id) REFERENCES tv_episodes(id,series_id,library_id) ON DELETE CASCADE
);
CREATE TABLE tv_catalog_history (
    id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    series_id uuid NOT NULL REFERENCES tv_series(id) ON DELETE CASCADE,
    previous jsonb NOT NULL,
    changed_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE tv_orders (
    id uuid PRIMARY KEY,
    library_id uuid NOT NULL,
    series_id uuid NOT NULL,
    name text NOT NULL,
    revision bigint NOT NULL DEFAULT 1,
    FOREIGN KEY(series_id,library_id) REFERENCES tv_series(id,library_id) ON DELETE CASCADE,
    UNIQUE(id,series_id,library_id)
);
CREATE INDEX tv_orders_series ON tv_orders(series_id,id);
CREATE TABLE tv_order_entries (
    id uuid PRIMARY KEY,
    library_id uuid NOT NULL,
    series_id uuid NOT NULL,
    order_id uuid NOT NULL,
    position integer NOT NULL CHECK(position BETWEEN 0 AND 9999),
    season integer CHECK(season BETWEEN 0 AND 10000),
    number integer NOT NULL CHECK(number BETWEEN 1 AND 10000),
    title text,
    special boolean NOT NULL,
    FOREIGN KEY(order_id,series_id,library_id) REFERENCES tv_orders(id,series_id,library_id) ON DELETE CASCADE,
    UNIQUE(order_id,position),
    UNIQUE(id,series_id,library_id),
    UNIQUE(id,order_id)
);
CREATE TABLE tv_order_members (
    id uuid PRIMARY KEY,
    library_id uuid NOT NULL,
    series_id uuid NOT NULL,
    entry_id uuid NOT NULL,
    episode_id uuid NOT NULL,
    position integer NOT NULL CHECK(position BETWEEN 0 AND 99),
    FOREIGN KEY(entry_id,series_id,library_id) REFERENCES tv_order_entries(id,series_id,library_id) ON DELETE CASCADE,
    FOREIGN KEY(episode_id,series_id,library_id) REFERENCES tv_episodes(id,series_id,library_id) ON DELETE CASCADE,
    UNIQUE(entry_id,episode_id),
    UNIQUE(entry_id,position)
);
CREATE INDEX tv_order_members_episode ON tv_order_members(episode_id);
CREATE TABLE tv_order_history (
    id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    order_id uuid NOT NULL REFERENCES tv_orders(id) ON DELETE CASCADE,
    previous jsonb NOT NULL,
    changed_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE tv_order_preferences (
    profile_id uuid NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
    library_id uuid NOT NULL,
    series_id uuid NOT NULL,
    basis text CHECK(basis IN ('aired','absolute')),
    order_id uuid,
    CHECK((basis IS NOT NULL AND order_id IS NULL) OR (basis IS NULL AND order_id IS NOT NULL)),
    PRIMARY KEY(profile_id,series_id),
    FOREIGN KEY(series_id,library_id) REFERENCES tv_series(id,library_id) ON DELETE CASCADE,
    FOREIGN KEY(order_id,series_id,library_id) REFERENCES tv_orders(id,series_id,library_id)
);
