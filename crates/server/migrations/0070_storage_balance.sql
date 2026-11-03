CREATE TABLE storage_balance (
    id boolean PRIMARY KEY DEFAULT true CHECK (id),
    enabled boolean NOT NULL DEFAULT false,
    strategy text NOT NULL DEFAULT 'percentage' CHECK (strategy IN ('percentage','free_space')),
    tolerance_percent smallint NOT NULL DEFAULT 5 CHECK (tolerance_percent BETWEEN 1 AND 50),
    tolerance_gib integer NOT NULL DEFAULT 100 CHECK (tolerance_gib BETWEEN 1 AND 100000),
    days smallint[] NOT NULL DEFAULT '{1,2,3,4,5,6,7}' CHECK (cardinality(days) BETWEEN 1 AND 7 AND days <@ '{1,2,3,4,5,6,7}'::smallint[]),
    start_minute smallint NOT NULL DEFAULT 120 CHECK (start_minute BETWEEN 0 AND 1439),
    duration_minutes smallint NOT NULL DEFAULT 240 CHECK (duration_minutes BETWEEN 15 AND 1440),
    timezone text NOT NULL DEFAULT 'UTC' CHECK (length(timezone) BETWEEN 1 AND 64),
    run_limit_gib integer CHECK (run_limit_gib BETWEEN 1 AND 1000000),
    next_run_at timestamptz,
    run_started_at timestamptz,
    run_until timestamptz,
    run_finished_at timestamptz,
    run_outcome text CHECK (run_outcome IN ('balanced','window_ended','limit_reached','stopped','failed')),
    run_moved_bytes bigint NOT NULL DEFAULT 0 CHECK (run_moved_bytes >= 0),
    run_moves integer NOT NULL DEFAULT 0 CHECK (run_moves >= 0),
    revision bigint NOT NULL DEFAULT 0,
    CHECK ((run_finished_at IS NULL) = (run_outcome IS NULL)),
    CHECK (run_finished_at IS NULL OR run_started_at IS NOT NULL)
);
INSERT INTO storage_balance(id) VALUES (true);

ALTER TABLE libraries ADD COLUMN balanced boolean NOT NULL DEFAULT true;

CREATE TABLE storage_moves (
    id uuid PRIMARY KEY,
    library_id uuid NOT NULL REFERENCES libraries(id) ON DELETE CASCADE,
    source text NOT NULL,
    destination text NOT NULL,
    name text NOT NULL,
    bytes bigint NOT NULL CHECK (bytes >= 0),
    processed_bytes bigint NOT NULL DEFAULT 0 CHECK (processed_bytes >= 0),
    state text NOT NULL CHECK (state IN ('copying','publishing','cleanup','done','failed','cancelled')),
    error_code text,
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX storage_moves_recent ON storage_moves(created_at DESC, id);
CREATE INDEX storage_moves_unfinished ON storage_moves(created_at, id) WHERE state IN ('copying','publishing','cleanup');

CREATE FUNCTION storage_balance_window(after timestamptz, zone text, days smallint[], start_minute integer, duration_minutes integer)
RETURNS timestamptz LANGUAGE sql STABLE SET search_path FROM CURRENT AS $$
    SELECT min(candidate.start)
    FROM (
        SELECT ((((after AT TIME ZONE zone)::date + offset_days) + make_interval(mins => start_minute)) AT TIME ZONE zone) AS start
        FROM generate_series(-1, 8) AS offset_days
    ) candidate
    WHERE candidate.start + make_interval(mins => duration_minutes) > after
      AND extract(isodow FROM candidate.start AT TIME ZONE zone)::smallint = ANY(days)
$$;
